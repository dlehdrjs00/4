import type { AppSettings, Song } from '../types/song.ts'
import { isBlank } from '../lib/text.ts'

/** 가사 글자 크기(px) 허용 범위 */
export const FONT_SIZE_MIN = 16
export const FONT_SIZE_MAX = 36

/** 설정 기본값. 누락되거나 잘못된 필드에는 필드별로 이 값을 쓴다 */
export const DEFAULT_SETTINGS: Readonly<AppSettings> = Object.freeze({
  fontSize: 22,
  showOriginal: true,
  autoStyleLyrics: true,
})

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

// 빈 값 판정 isBlank(src/lib/text.ts): 공백과 보이지 않는 문자(제로폭 공백·한글 채움 문자 등)만 있으면 빈 값.
// 판정에만 쓰고 저장값은 원문 그대로 둔다. 제목·가사 필수값 판정은 저장 입력 검증(validateSongInput)과
// 저장값 읽기(parseStoredSong)가 모두 이 함수를 쓰고, 곡 폼(validateSongForm)도 같은 함수를 쓴다.

/** 선택 텍스트 필드에 값이 있는지 */
function hasText(value: string | undefined): value is string {
  return value !== undefined && !isBlank(value)
}

/**
 * 필드 순서를 고정한 새 Song 객체를 만든다.
 * 가수가 비었으면(공백·보이지 않는 문자뿐 포함) "", 번호가 비었으면 속성 자체를 뺀다.
 * 값이 있는 텍스트는 원문 그대로 둔다(가사의 들여쓰기·빈 줄, 번호 "00123" 등).
 * 제목·가사는 그대로 넣는다. 빈 값 검사는 호출하는 쪽(validateSongInput·parseStoredSong)이 먼저 한다.
 */
export function buildSong(fields: Song): Song {
  const { id, title, artist, tjNumber, kyNumber, lyrics, isFavorite, createdAt, updatedAt } =
    fields
  return {
    id,
    title,
    artist: isBlank(artist) ? '' : artist,
    ...(hasText(tjNumber) ? { tjNumber } : {}),
    ...(hasText(kyNumber) ? { kyNumber } : {}),
    lyrics,
    isFavorite,
    createdAt,
    updatedAt,
  }
}

/**
 * 저장된 곡 하나를 검증해 복사한다. 필드 타입이 하나라도 맞지 않거나 제목·가사가 비었으면 null(손상).
 * 제목·가사의 빈 값 판정은 저장 입력(validateSongInput)과 같은 isBlank로 해서, 저장할 수 없는 곡을
 * 읽기에서도 정상으로 받지 않는다. 판정에만 쓰고 제목·가사는 원문 그대로 둔다(트림하지 않음).
 */
export function parseStoredSong(value: unknown): Song | null {
  if (!isRecord(value)) return null
  const { id, title, artist, tjNumber, kyNumber, lyrics, isFavorite, createdAt, updatedAt } =
    value
  // 라우터가 encodeURIComponent로 주소를 만들 수 없는 단독 서로게이트도 거부한다.
  if (typeof id !== 'string' || id === '' || /[\uD800-\uDFFF]/u.test(id)) return null
  if (typeof title !== 'string' || typeof artist !== 'string' || typeof lyrics !== 'string') {
    return null
  }
  // 필수값: 공백·보이지 않는 문자뿐인 제목·가사는 저장 입력에서 거부하므로 저장값에 있으면 손상이다
  if (isBlank(title) || isBlank(lyrics)) return null
  if (typeof isFavorite !== 'boolean') return null
  if (!isFiniteNumber(createdAt) || !isFiniteNumber(updatedAt)) return null
  if (tjNumber !== undefined && typeof tjNumber !== 'string') return null
  if (kyNumber !== undefined && typeof kyNumber !== 'string') return null
  return buildSong({ id, title, artist, tjNumber, kyNumber, lyrics, isFavorite, createdAt, updatedAt })
}

export function parseSongArray(list: unknown): Song[] | null {
  if (!Array.isArray(list)) return null

  const songs: Song[] = []
  const ids = new Set<string>()
  for (const item of list) {
    const song = parseStoredSong(item)
    // 곡 하나라도 잘못됐거나(제목·가사가 빈 곡 포함) ID가 겹치면 전체를 손상으로 본다.
    // 일부만 살려 다시 저장하면 사용자가 복구할 수 있었던 원본이 사라지기 때문이다.
    if (song === null || ids.has(song.id)) return null
    ids.add(song.id)
    songs.push(song)
  }
  return songs
}

/**
 * 설정을 필드별로 정규화한다.
 * 글자 크기는 유한한 숫자만 16~36으로 제한하고, 불리언은 타입이 맞을 때만 쓴다(명시적 false 유지).
 * 누락되거나 잘못된 필드는 필드별 기본값을 쓴다.
 */
export function normalizeSettings(value: unknown): AppSettings {
  const source: Record<string, unknown> = isRecord(value) ? value : {}
  const { fontSize, showOriginal, autoStyleLyrics, keepScreenOn } = source
  return {
    fontSize: isFiniteNumber(fontSize)
      ? Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, fontSize))
      : DEFAULT_SETTINGS.fontSize,
    showOriginal:
      typeof showOriginal === 'boolean' ? showOriginal : DEFAULT_SETTINGS.showOriginal,
    autoStyleLyrics:
      typeof autoStyleLyrics === 'boolean' ? autoStyleLyrics : DEFAULT_SETTINGS.autoStyleLyrics,
    // 화면 유지 선택 전에는 기존 세 필드 형식을 그대로 유지한다. 명시적으로 끈 값도 보존한다.
    ...(typeof keepScreenOn === 'boolean' ? { keepScreenOn } : {}),
  }
}
