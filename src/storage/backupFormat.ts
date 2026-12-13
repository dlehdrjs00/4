import type { AppSettings, ExportPayload, Song, StorageResult } from '../types/song.ts'
import { isBlank } from '../lib/text.ts'
import { FONT_SIZE_MAX, FONT_SIZE_MIN, isRecord, normalizeSettings, parseStoredSong } from './songData.ts'

// 보기 설정을 읽는 일반 경로와 달리 파일 오류를 기본값으로 숨기지 않는다.
// keepScreenOn을 선택하기 전의 세 필드 설정도 유효하다.
export function parseBackupSettings(value: unknown): AppSettings | null {
  if (!isRecord(value)) return null
  const { fontSize, showOriginal, autoStyleLyrics, keepScreenOn } = value
  if (
    typeof fontSize !== 'number' || !Number.isFinite(fontSize) || fontSize < FONT_SIZE_MIN || fontSize > FONT_SIZE_MAX ||
    typeof showOriginal !== 'boolean' || typeof autoStyleLyrics !== 'boolean' ||
    (keepScreenOn !== undefined && typeof keepScreenOn !== 'boolean')
  ) return null
  return normalizeSettings(value)
}

// 곡의 필수값·자료형은 저장소의 parseStoredSong과 같은 기준으로 검사한다.
// 백업에는 앱에서 생성한 밀리초 시각과 화면에서 쓸 수 있는 ID가 필요하다.
export function isBackupSong({ id, createdAt, updatedAt }: Song): boolean {
  return !isBlank(id) && Number.isSafeInteger(createdAt) && Number.isSafeInteger(updatedAt) &&
    createdAt >= 0 && createdAt <= updatedAt && updatedAt <= 8_640_000_000_000_000
}

function isExportDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString() === value.replace(/(\d\d:\d\d:\d\d)Z$/, '$1.000Z')
}

export function parseBackupFile(json: string): StorageResult<ExportPayload> {
  const invalid = (message: string) => ({ ok: false, error: 'invalid-input', message } as const)
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch {
    return invalid('JSON 파일을 읽지 못했어요. 파일이 잘렸거나 형식이 잘못됐는지 확인해 주세요.')
  }
  if (!isRecord(value) || !('version' in value)) return invalid('노래방 가사 백업 파일을 선택해 주세요.')
  if (value.version !== 1) return invalid('지원하지 않는 백업 버전이에요. 버전 1 파일을 선택해 주세요.')
  if (!isExportDate(value.exportedAt)) return invalid('백업 날짜가 올바르지 않아요.')
  if (!Array.isArray(value.songs)) return invalid('백업에 곡 목록(songs 배열)이 없거나 잘못됐어요.')
  const settings = parseBackupSettings(value.settings)
  if (!settings) return invalid('백업의 보기 설정이 올바르지 않아요.')
  const songs: Song[] = []
  const ids = new Set<string>()
  for (const [index, item] of value.songs.entries()) {
    const at = (index + 1) + '번째 곡의 '
    if (!isRecord(item)) return invalid(at + '정보가 올바르지 않아요.')
    if (typeof item.id !== 'string' || isBlank(item.id) || /[\uD800-\uDFFF]/u.test(item.id)) {
      return invalid(at + 'ID가 비어 있거나 올바르지 않아요.')
    }
    if (ids.has(item.id)) return invalid(at + 'ID가 앞선 곡과 중복돼요.')
    if (typeof item.title !== 'string' || isBlank(item.title)) return invalid(at + '제목이 비어 있거나 올바르지 않아요.')
    if (typeof item.lyrics !== 'string' || isBlank(item.lyrics)) return invalid(at + '가사가 비어 있거나 올바르지 않아요.')
    const song = parseStoredSong(item)
    if (!song) return invalid(at + '가수, 번호, 즐겨찾기 또는 날짜 형식을 확인해 주세요.')
    if (!isBackupSong(song)) return invalid(at + '등록·수정 시각이 올바르지 않아요.')
    ids.add(song.id)
    songs.push(song)
  }
  return { ok: true, value: { version: 1, exportedAt: value.exportedAt, songs, settings } }
}
