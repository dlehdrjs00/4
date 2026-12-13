/**
 * 곡·설정 저장소. 브라우저 localStorage 접근은 이 모듈만 담당하고, 화면은 아래 export만 사용한다.
 *
 * 설계 원칙
 * - 캐시를 두지 않고 매 호출마다 localStorage를 다시 읽는다. 새로고침·다른 탭과 항상 일치하고,
 *   테스트에서도 localStorage.clear()만 하면 초기 상태가 된다.
 * - window.localStorage getter부터 getItem·JSON.parse·setItem까지 모든 예외를 이 모듈 안에서 처리한다.
 * - 저장된 곡 데이터를 읽을 수 없거나 손상됐으면 원본을 건드리지 않는다. 읽기 함수는 빈 결과를 돌려
 *   화면이 열리게 하고, 쓰기 함수는 덮어쓰지 않고 실패를 반환한다.
 *   깨진 JSON·잘못된 구조뿐 아니라 제목이나 가사가 빈 곡이 하나라도 있어도 손상이다. 빈 값 판정은
 *   저장 입력과 읽기가 같은 기준(isBlank)을 써서, 저장을 거부할 값은 읽을 때도 정상으로 받지 않는다.
 *   isBlank는 곡 폼의 필수값 검사도 함께 쓰는 공용 함수(src/lib/text.ts)라서 폼과 저장소의 판정이 갈라지지 않는다.
 * - 쓰기(setItem)가 실패하면(용량 부족 등) 실패한 setItem은 아무것도 바꾸지 않으므로 이전 저장값이 남는다.
 * - 돌려주는 객체는 매번 새로 만든 복사본이라 호출자가 바꿔도 저장값에 영향이 없다.
 */
import type {
  AppSettings,
  ExportPayload,
  Song,
  SongInput,
  StorageErrorCode,
  StorageResult,
} from '../types/song.ts'
import { createSampleSongs } from '../data/sampleSongs.ts'
// 빈 값 판정(공백·보이지 않는 문자뿐이면 빈 값)은 화면과 같은 함수를 쓴다. 여기에 따로 복사해 두면 기준이 갈라진다
import { isBlank } from '../lib/text.ts'
import { buildSong, DEFAULT_SETTINGS, isRecord, normalizeSettings, parseSongArray } from './songData.ts'
import { isBackupSong, parseBackupFile, parseBackupSettings } from './backupFormat.ts'

export { DEFAULT_SETTINGS, FONT_SIZE_MIN, FONT_SIZE_MAX } from './songData.ts'

/** 곡 목록 저장 키. 값 형태: { initialized: true, songs: Song[] } */
export const SONGS_STORAGE_KEY = 'karaoke.songs.v1'
/** 설정 저장 키. 값 형태: AppSettings */
export const SETTINGS_STORAGE_KEY = 'karaoke.settings.v1'

/**
 * 곡 데이터 읽기 상태. 화면이 안내 문구를 고를 때 쓴다.
 * - ok: 정상(첫 실행이라 아직 키가 없는 경우 포함)
 * - corrupted: 저장값이 깨진 JSON이거나 구조가 잘못됨(제목·가사가 빈 곡 포함). 원본을 보존하고 쓰기를 거부하는 중
 * - unavailable: localStorage에 접근하거나 읽을 수 없음
 */
export type SongLoadStatus = 'ok' | 'corrupted' | 'unavailable'

/**
 * 곡 키에 저장하는 값.
 * 읽을 때 알려진 필드만 골라 정규화하므로(공백뿐인 가수는 "", 빈 번호는 속성 제거), 알 수 없는 곡 필드나
 * 최상위 키는 다음 쓰기 때 목록 전체를 다시 쓰면서 사라진다. 저장 형식을 바꿀 때는 키 버전(v1)을 올리고
 * 이전 키의 값을 옮겨 온다.
 * 제목·가사는 필수값이라 정규화하지 않는다. 원문 그대로 읽되, 비어 있으면(isBlank) 목록 전체를 손상으로 본다.
 */
interface SongStore {
  initialized: true
  songs: Song[]
}

type StorageFailure = Extract<StorageResult<never>, { ok: false }>

const FAILURE_MESSAGES: Record<StorageErrorCode, string> = {
  'invalid-input': '입력한 내용을 확인해 주세요.',
  'not-found': '곡을 찾을 수 없어요.',
  unavailable: '이 브라우저에서는 저장소를 사용할 수 없어요.',
  corrupted: '저장된 곡 데이터가 손상돼 변경 내용을 저장하지 않았어요.',
  'write-failed': '저장 공간이 부족하거나 저장하지 못했어요.',
}

function failure(
  error: StorageErrorCode,
  message: string = FAILURE_MESSAGES[error],
): StorageFailure {
  return { ok: false, error, message }
}

// ---------------------------------------------------------------------------
// localStorage 접근 (모든 예외를 여기서 삼킨다)
// ---------------------------------------------------------------------------

/** localStorage를 얻는다. 보안 설정·샌드박스 등에서는 getter 자체가 예외를 던질 수 있다 */
function getStorage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null
    return window.localStorage ?? null
  } catch {
    return null
  }
}

type RawRead = { ok: true; raw: string | null } | { ok: false }

/** getItem 결과. 읽기 중 예외가 나면 ok: false */
function readRaw(storage: Storage, key: string): RawRead {
  try {
    return { ok: true, raw: storage.getItem(key) }
  } catch {
    return { ok: false }
  }
}

/** 값을 JSON으로 저장하고 성공 여부만 돌려준다. 실패한 setItem은 기존 값을 바꾸지 않는다 */
function writeJson(storage: Storage, key: string, value: unknown): boolean {
  try {
    storage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// 값 검증·정규화
// ---------------------------------------------------------------------------

/** 곡 키 원문을 검증한다. 깨진 JSON, 잘못된 구조, 제목·가사가 빈 곡이 있으면 null(손상) */
function parseSongStore(raw: string): Song[] | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(parsed) || parsed.initialized !== true) return null
  return parseSongArray(parsed.songs)
}

/**
 * 저장 입력 검증. 제목·가사는 isBlank 기준으로 비면 거부하고, 선택 필드는 타입만 확인한다.
 * 저장값 읽기(parseStoredSong)도 같은 기준이라 여기서 받아들인 제목·가사는 다시 읽을 때 손상으로 보지 않는다.
 */
function validateSongInput(input: unknown): StorageFailure | null {
  if (!isRecord(input)) return failure('invalid-input', '저장할 곡 정보가 올바르지 않아요.')
  const { id, title, lyrics, artist, tjNumber, kyNumber, isFavorite } = input
  if (typeof title !== 'string' || isBlank(title)) {
    return failure('invalid-input', '제목을 입력해 주세요.')
  }
  if (typeof lyrics !== 'string' || isBlank(lyrics)) {
    return failure('invalid-input', '가사를 입력해 주세요.')
  }
  if (id !== undefined && typeof id !== 'string') {
    return failure('invalid-input', '곡 ID가 올바르지 않아요.')
  }
  if ([artist, tjNumber, kyNumber].some((value) => value !== undefined && typeof value !== 'string')) {
    return failure('invalid-input', '가수와 노래방 번호는 문자로 입력해 주세요.')
  }
  if (isFavorite !== undefined && typeof isFavorite !== 'boolean') {
    return failure('invalid-input', '즐겨찾기 값이 올바르지 않아요.')
  }
  return null
}

// ---------------------------------------------------------------------------
// 곡 ID 생성
// ---------------------------------------------------------------------------

/** 난수 ID 하나. randomUUID는 보안 컨텍스트(HTTPS·localhost)에서만 있으므로 대체 방식을 둔다 */
function createRandomId(): string {
  try {
    const cryptoApi: Crypto | undefined = globalThis.crypto
    if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
      return cryptoApi.randomUUID()
    }
    if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') {
      const bytes = cryptoApi.getRandomValues(new Uint8Array(16))
      return `song-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
    }
  } catch {
    // 아래 Math.random 방식으로 대체한다
  }
  return `song-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

/** 기존 ID와 겹치지 않는 ID. 겹치면 다시 만들고, 계속 겹치는 비정상 환경에서도 반드시 끝난다 */
function createUniqueId(taken: ReadonlySet<string>): string {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const id: unknown = createRandomId()
    // 비정상 폴리필이 문자열이 아닌 값을 돌려줘도 ID로 쓰지 않는다
    if (typeof id === 'string' && id !== '' && !taken.has(id)) return id
  }
  const base = `song-${Date.now().toString(36)}`
  let suffix = 1
  while (taken.has(`${base}-${suffix}`)) suffix += 1
  return `${base}-${suffix}`
}

// ---------------------------------------------------------------------------
// 곡 읽기 상태
// ---------------------------------------------------------------------------

type SongState =
  | { status: 'ok'; storage: Storage; songs: Song[] }
  /** 읽기에 성공했고 키가 없음(getItem === null) — 샘플을 주입할 차례 */
  | { status: 'uninitialized'; storage: Storage }
  | { status: 'corrupted' }
  | { status: 'unavailable' }

/** 곡 키를 한 번 읽어 상태를 판정한다. 이 함수는 아무것도 쓰지 않는다 */
function readSongState(): SongState {
  const storage = getStorage()
  if (storage === null) return { status: 'unavailable' }
  const read = readRaw(storage, SONGS_STORAGE_KEY)
  if (!read.ok) return { status: 'unavailable' }
  if (read.raw === null) return { status: 'uninitialized', storage }
  const songs = parseSongStore(read.raw)
  return songs === null ? { status: 'corrupted' } : { status: 'ok', storage, songs }
}

/** 초기화 플래그와 곡 목록을 한 번의 setItem으로 기록한다 */
function writeSongs(storage: Storage, songs: Song[]): boolean {
  const store: SongStore = { initialized: true, songs }
  return writeJson(storage, SONGS_STORAGE_KEY, store)
}

type WritableSongs = { ok: true; storage: Storage; songs: Song[] } | StorageFailure

/**
 * 쓰기 함수가 기준으로 삼을 곡 목록.
 * 손상·접근 불가 상태면 실패를 돌려준다. 읽기 실패 때 받은 빈 배열을 그대로 저장해
 * 원본을 덮어쓰는 흐름을 여기서 막는다.
 */
function readSongsForWrite(): WritableSongs {
  const state = readSongState()
  switch (state.status) {
    case 'ok':
      return { ok: true, storage: state.storage, songs: state.songs }
    case 'uninitialized':
      // 샘플 주입 전에 쓰기가 먼저 오면 샘플을 기준 목록으로 삼아
      // 변경 결과와 초기화 플래그를 한 번의 setItem으로 함께 기록한다.
      return { ok: true, storage: state.storage, songs: createSampleSongs(Date.now()) }
    case 'corrupted':
      return failure('corrupted')
    case 'unavailable':
      return failure('unavailable')
  }
}

/**
 * 수정·즐겨찾기 변경 때 기록할 updatedAt.
 * 현재 시각을 쓰되, 직전 기록과 같은 밀리초이거나 기기 시계가 뒤로 갔어도 이전 updatedAt보다 반드시 크고
 * createdAt보다 작지 않게 한다. 그래서 변경이 항상 updatedAt 값에 드러나고 수정 순서도 유지된다.
 */
function nextUpdatedAt(prev: Song, now: number): number {
  return Math.max(now, prev.updatedAt + 1, prev.createdAt)
}

// ---------------------------------------------------------------------------
// 곡 API
// ---------------------------------------------------------------------------

/**
 * 저장된 곡 목록(저장 순서). 빈 목록도 정상값이다.
 * 첫 실행(키 없음)이면 고정 ID 샘플 두 곡을 기록하고 돌려준다.
 * 손상(깨진 JSON·잘못된 구조·제목이나 가사가 빈 곡)·접근 불가 상태면 예외 없이 빈 배열을 돌려준다.
 * 이때 원본은 그대로 두고 샘플도 넣지 않는다.
 */
export function getSongs(): Song[] {
  return loadSongList().songs
}

/** 목록·복구 버튼에 같은 읽기 결과를 사용한다. 한 번의 읽기 실패를 빈 목록으로 잘못 표시하지 않는다. */
export function loadSongList(): { songs: Song[]; loadStatus: SongLoadStatus } {
  const state = readSongState()
  switch (state.status) {
    case 'ok':
      return { songs: state.songs, loadStatus: 'ok' }
    case 'uninitialized': {
      const samples = createSampleSongs(Date.now())
      // 샘플 두 곡과 초기화 플래그를 한 번의 setItem으로 함께 기록한다. 다음 호출부터는 키가 있으므로
      // StrictMode 이중 실행 등으로 반복돼도 다시 주입하지 않는다(고정 ID라 두 곡만 남는다).
      // 기록에 실패해도(용량 부족 등) 이번 화면에는 샘플을 보여 주고 다음 읽기에서 다시 기록을 시도한다.
      writeSongs(state.storage, samples)
      return { songs: samples, loadStatus: 'ok' }
    }
    case 'corrupted':
    case 'unavailable':
      return { songs: [], loadStatus: state.status }
  }
}

/** 해당 ID의 곡. 없는 ID거나 목록이 손상·접근 불가면 undefined(손상 목록 안의 정상 곡도 돌려주지 않는다) */
export function getSongById(id: string): Song | undefined {
  return getSongs().find((song) => song.id === id)
}

/**
 * 수정 제출 직전에 곡과 실패 사유를 한 번의 읽기로 확인한다.
 * 폼을 연 뒤 키가 사라졌다면 샘플을 다시 만들지 않는다. 고정 ID가 같은 샘플도 수정하던 곡으로 볼 수 없다.
 */
export function readSongForEdit(id: string): StorageResult<Song> {
  const state = readSongState()
  if (state.status === 'uninitialized') return failure('not-found')
  if (state.status !== 'ok') return failure(state.status)

  const song = state.songs.find((item) => item.id === id)
  return song ? { ok: true, value: song } : failure('not-found')
}

/** 곡 데이터 읽기 상태. getSongs와 같은 기준으로 판정한다(제목·가사가 빈 곡이 있으면 corrupted). 아무것도 쓰지 않는다 */
export function getSongLoadStatus(): SongLoadStatus {
  const { status } = readSongState()
  return status === 'uninitialized' ? 'ok' : status
}

/**
 * 곡을 저장한다.
 * - id가 없으면 신규: 고유 ID를 만들고 같은 시각을 createdAt·updatedAt에 넣는다.
 *   가수 기본값은 "", 즐겨찾기 기본값은 false.
 * - id가 있으면 해당 곡만 수정: 없는 ID면 새로 만들지 않고 not-found.
 *   ID·생성 시각과 입력에서 생략한(undefined) 선택 필드는 보존하고 updatedAt을 갱신한다
 *   (같은 밀리초나 시계가 뒤로 간 경우에도 이전 값보다 커진다. nextUpdatedAt 참고).
 *   가수·번호에 ""를 명시하면 지운다(가수는 "", 번호는 속성 제거).
 * - 제목·가사가 공백뿐이면(보이지 않는 문자뿐인 경우 포함) invalid-input. 유효한 값은 원문 그대로 저장한다(트림하지 않음).
 *   읽기도 같은 기준이라 저장한 곡이 다시 읽을 때 손상으로 판정되지 않는다.
 * - 저장된 목록이 손상(제목·가사가 빈 곡 포함)·접근 불가면 덮어쓰지 않고 corrupted·unavailable.
 */
export function saveSong(input: SongInput): StorageResult<Song> {
  const invalid = validateSongInput(input)
  if (invalid !== null) return invalid

  const base = readSongsForWrite()
  if (!base.ok) return base
  const { storage, songs } = base
  const now = Date.now()

  let saved: Song
  let nextSongs: Song[]
  if (input.id === undefined) {
    saved = buildSong({
      id: createUniqueId(new Set(songs.map((song) => song.id))),
      title: input.title,
      artist: input.artist ?? '',
      tjNumber: input.tjNumber,
      kyNumber: input.kyNumber,
      lyrics: input.lyrics,
      isFavorite: input.isFavorite ?? false,
      createdAt: now,
      updatedAt: now,
    })
    nextSongs = [...songs, saved]
  } else {
    const index = songs.findIndex((song) => song.id === input.id)
    if (index === -1) return failure('not-found')
    const prev = songs[index]
    const updated = buildSong({
      id: prev.id,
      title: input.title,
      artist: input.artist ?? prev.artist,
      tjNumber: input.tjNumber ?? prev.tjNumber,
      kyNumber: input.kyNumber ?? prev.kyNumber,
      lyrics: input.lyrics,
      isFavorite: input.isFavorite ?? prev.isFavorite,
      createdAt: prev.createdAt,
      updatedAt: nextUpdatedAt(prev, now),
    })
    saved = updated
    nextSongs = songs.map((song, i) => (i === index ? updated : song))
  }

  if (!writeSongs(storage, nextSongs)) return failure('write-failed')
  return { ok: true, value: { ...saved } }
}

/** 다른 탭에서 같은 ID로 복원한 곡은 시각까지 같을 수 있어 사용자가 본 내용 전체를 비교한다. */
function checkDisplayedSong(current: Song, expected?: Song): StorageFailure | null {
  if (!expected) return null
  const same = current.id === expected.id && current.title === expected.title && current.artist === expected.artist &&
    current.tjNumber === expected.tjNumber && current.kyNumber === expected.kyNumber &&
    current.lyrics === expected.lyrics && current.isFavorite === expected.isFavorite &&
    current.createdAt === expected.createdAt && current.updatedAt === expected.updatedAt
  return same ? null : failure('invalid-input', '다른 곳에서 곡이 바뀌었어요. 새로고침 후 다시 확인해 주세요.')
}

/**
 * 해당 ID의 곡만 삭제한다. 없는 ID면 not-found(다른 곡은 그대로).
 * 마지막 곡을 지워도 { initialized: true, songs: [] }를 저장해 샘플이 다시 주입되지 않게 한다.
 */
export function deleteSong(id: string, expected?: Song): StorageResult<void> {
  const base = readSongsForWrite()
  if (!base.ok) return base
  const target = base.songs.find((song) => song.id === id)
  if (!target) return failure('not-found')
  const conflict = checkDisplayedSong(target, expected)
  if (conflict) return conflict
  const nextSongs = base.songs.filter((song) => song.id !== id)
  if (!writeSongs(base.storage, nextSongs)) return failure('write-failed')
  return { ok: true, value: undefined }
}

/** 해당 곡의 즐겨찾기를 반전하고 updatedAt을 갱신한다(nextUpdatedAt 규칙). 없는 ID면 not-found */
export function toggleFavorite(id: string, expected?: Song): StorageResult<Song> {
  const base = readSongsForWrite()
  if (!base.ok) return base
  const index = base.songs.findIndex((song) => song.id === id)
  if (index === -1) return failure('not-found')
  const prev = base.songs[index]
  const conflict = checkDisplayedSong(prev, expected)
  if (conflict) return conflict
  const toggled: Song = {
    ...prev,
    isFavorite: !prev.isFavorite,
    updatedAt: nextUpdatedAt(prev, Date.now()),
  }
  const nextSongs = base.songs.map((song, i) => (i === index ? toggled : song))
  if (!writeSongs(base.storage, nextSongs)) return failure('write-failed')
  return { ok: true, value: { ...toggled } }
}

// ---------------------------------------------------------------------------
// 설정 API
// ---------------------------------------------------------------------------

const SETTING_KEYS: readonly (keyof AppSettings)[] = ['fontSize', 'showOriginal', 'autoStyleLyrics', 'keepScreenOn']

/** 설정 원문을 정규화한다. 키가 없거나 JSON이 깨졌으면 기본값(곡 목록과는 별도 키라 영향 없음) */
function parseSettings(raw: string | null): AppSettings {
  if (raw === null) return { ...DEFAULT_SETTINGS }
  try {
    return normalizeSettings(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

type SettingsState = { ok: true; storage: Storage; settings: AppSettings } | { ok: false }

function readSettingsState(): SettingsState {
  const storage = getStorage()
  if (storage === null) return { ok: false }
  const read = readRaw(storage, SETTINGS_STORAGE_KEY)
  if (!read.ok) return { ok: false }
  return { ok: true, storage, settings: parseSettings(read.raw) }
}

/** 현재 설정. 저장값이 없거나 손상됐거나 읽을 수 없으면 (필드별) 기본값 */
export function getSettings(): AppSettings {
  const state = readSettingsState()
  return state.ok ? state.settings : { ...DEFAULT_SETTINGS }
}

/**
 * 설정 일부를 저장한다. 현재(정규화된) 설정에 patch를 병합해 읽기와 같은 규칙으로 정규화한 뒤 저장한다.
 * patch에서 생략했거나 undefined인 필드는 기존 값을 보존한다. 실패하면 이전 저장값이 그대로 남는다.
 */
export function saveSettings(patch: Partial<AppSettings>): StorageResult<AppSettings> {
  if (!isRecord(patch)) return failure('invalid-input', '설정 값이 올바르지 않아요.')
  const state = readSettingsState()
  // 읽지 못한 상태에서 기본값+patch로 덮어쓰면 다른 설정을 잃을 수 있으므로 저장하지 않는다
  if (!state.ok) return failure('unavailable')

  const merged: Record<string, unknown> = { ...state.settings }
  for (const key of SETTING_KEYS) {
    if (patch[key] !== undefined) merged[key] = patch[key]
  }
  const next = normalizeSettings(merged)
  if (!writeJson(state.storage, SETTINGS_STORAGE_KEY, next)) return failure('write-failed')
  return { ok: true, value: { ...next } }
}

// ---------------------------------------------------------------------------
// 백업·복원. 미리보기에서 보여 준 내용이 유효할 때만 적용한다.
// ---------------------------------------------------------------------------

interface BackupSnapshot {
  corrupted: boolean
  storage: Storage
  songs: Song[]
  settings: AppSettings
  songsRaw: string
  settingsRaw: string | null
}

/** getSongs/getSettings가 화면 표시용으로 반환하는 샘플·빈 배열·기본값을 백업으로 오인하지 않는다. */
function readBackupSnapshot(): StorageResult<BackupSnapshot> {
  const storage = getStorage()
  if (!storage) return failure('unavailable')
  const list = readRaw(storage, SONGS_STORAGE_KEY)
  const prefs = readRaw(storage, SETTINGS_STORAGE_KEY)
  if (!list.ok || !prefs.ok) return failure('unavailable')
  if (list.raw === null) return failure('unavailable', '저장된 목록을 찾지 못했어요. 새로고침 후 다시 시도해 주세요.')
  const songs = parseSongStore(list.raw)
  const corrupted = songs === null || !songs.every(isBackupSong)
  let settings: AppSettings | null = null
  try {
    settings = prefs.raw === null ? { ...DEFAULT_SETTINGS } : parseBackupSettings(JSON.parse(prefs.raw))
  } catch {
    // 손상된 설정도 가져오기 과정에서 덮어쓰지 않는다.
  }
  if (!corrupted && !settings) return failure('corrupted', '현재 보기 설정을 읽을 수 없어요. 저장된 곡과 설정은 그대로 두었어요.')
  // 손상 원문은 명시적인 전체 교체 전까지 비교용으로만 보관한다. 읽기 예외는 이 경로에 들어올 수 없다.
  return {
    ok: true,
    value: {
      storage,
      corrupted,
      songs: corrupted ? [] : songs,
      settings: settings ?? { ...DEFAULT_SETTINGS },
      songsRaw: list.raw,
      settingsRaw: prefs.raw,
    },
  }
}

export function createBackup(): StorageResult<ExportPayload> {
  const snapshot = readBackupSnapshot()
  if (!snapshot.ok) return snapshot
  if (snapshot.value.corrupted) return failure('corrupted')
  const { songs, settings } = snapshot.value
  return { ok: true, value: { version: 1, exportedAt: new Date().toISOString(), songs, settings } }
}

export type RestoreMode = 'merge' | 'replace'

export interface RestorePreview {
  readonly exportedAt: string
  readonly currentCount: number
  readonly incomingCount: number
  readonly newCount: number
  readonly updateCount: number
  readonly corrupted: boolean
  /** 적용할 때 파일과 로컬 데이터 모두 재검사한다. 화면 상태의 곡 배열을 저장하지 않는다. */
  readonly source: string
  readonly songsRaw: string
  readonly settingsRaw: string | null
}

export function previewBackup(source: string): StorageResult<RestorePreview> {
  const parsed = parseBackupFile(source)
  if (!parsed.ok) return parsed
  const snapshot = readBackupSnapshot()
  if (!snapshot.ok) return snapshot
  const { songs, songsRaw, settingsRaw } = snapshot.value
  const incoming = parsed.value.songs
  const ids = new Set(songs.map(({ id }) => id))
  const updateCount = incoming.filter(({ id }) => ids.has(id)).length
  return {
    ok: true,
    value: Object.freeze({
      exportedAt: parsed.value.exportedAt,
      currentCount: songs.length,
      incomingCount: incoming.length,
      newCount: incoming.length - updateCount,
      updateCount,
      corrupted: snapshot.value.corrupted,
      source, songsRaw, settingsRaw,
    }),
  }
}

/** 두 키를 한 번에 저장할 수 없으므로 곡 전체를 마지막에 한 번만 쓴다. 실패하면 설정 원문을 복구한다. */
function replaceAll(current: BackupSnapshot, data: ExportPayload): StorageResult<Song[]> {
  const { storage, settingsRaw } = current
  const nextSettings = JSON.stringify(data.settings)
  const changeSettings = settingsRaw !== nextSettings
  if (changeSettings && !writeJson(storage, SETTINGS_STORAGE_KEY, data.settings)) return failure('write-failed')
  if (writeSongs(storage, data.songs)) return { ok: true, value: data.songs }

  if (changeSettings) {
    try {
      // 다른 탭이 새로 저장한 값을 이전 설정으로 되돌리지 않는다.
      if (storage.getItem(SETTINGS_STORAGE_KEY) !== nextSettings) {
        return failure('write-failed', '곡은 바뀌지 않았어요. 다른 곳에서 변경한 보기 설정을 확인해 주세요.')
      }
      if (settingsRaw === null) storage.removeItem(SETTINGS_STORAGE_KEY)
      else storage.setItem(SETTINGS_STORAGE_KEY, settingsRaw)
    } catch {
      return failure('write-failed', '곡은 바뀌지 않았지만 보기 설정을 되돌리지 못했어요. 설정을 확인해 주세요.')
    }
  }
  return failure('write-failed')
}

export function restoreBackup(
  preview: RestorePreview,
  mode: RestoreMode,
  approvedRecovery = false,
): StorageResult<Song[]> {
  if (mode !== 'merge' && mode !== 'replace') return failure('invalid-input')
  const parsed = parseBackupFile(preview.source)
  if (!parsed.ok) return parsed
  const snapshot = readBackupSnapshot()
  if (!snapshot.ok) return snapshot
  const current = snapshot.value
  if (preview.songsRaw !== current.songsRaw || preview.settingsRaw !== current.settingsRaw) {
    return failure('invalid-input', '미리보기 후 곡이나 설정이 변경됐어요. 파일을 다시 선택해 주세요.')
  }
  if (current.corrupted && !(preview.corrupted && mode === 'replace' && approvedRecovery === true)) {
    return failure('corrupted', '손상된 목록은 확인 후 전체 교체로만 복구할 수 있어요.')
  }
  if (mode === 'replace') return replaceAll(current, parsed.value)
  if (!parsed.value.songs.length) return { ok: true, value: current.songs }

  // 기존 슬롯을 유지하면서 같은 ID는 백업본으로 갱신하고 새 곡만 파일 순서로 뒤에 붙인다.
  const byId = new Map(current.songs.map((song) => [song.id, song]))
  for (const song of parsed.value.songs) byId.set(song.id, song)
  const combined = [...byId.values()]
  if (!writeSongs(current.storage, combined)) return failure('write-failed')
  return { ok: true, value: combined }
}
