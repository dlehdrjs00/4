/** 저장 후 화면이 받는 곡 형태 */
export interface Song {
  id: string
  title: string
  artist: string
  tjNumber?: string
  kyNumber?: string
  lyrics: string
  isFavorite: boolean
  /** 밀리초 단위 시각 */
  createdAt: number
  /** 밀리초 단위 시각 */
  updatedAt: number
}

/** 저장 요청 입력. id가 없으면 신규, 있으면 해당 곡 수정 */
export interface SongInput {
  id?: string
  title: string
  artist?: string
  tjNumber?: string
  kyNumber?: string
  lyrics: string
  isFavorite?: boolean
}

export interface AppSettings {
  fontSize: number
  showOriginal: boolean
  autoStyleLyrics: boolean
  /** 이전 설정에 없으면 뷰어에서 기본으로 화면 유지를 요청한다. */
  keepScreenOn?: boolean
}

/** 쓰기 실패 사유 */
export type StorageErrorCode =
  | 'invalid-input' // 제목·가사가 공백뿐 등
  | 'not-found' // 없는 ID
  | 'unavailable' // localStorage 접근 불가
  | 'corrupted' // 저장된 곡 데이터가 손상돼 덮어쓰기를 거부
  | 'write-failed' // 용량 초과 등 setItem 실패

/** 쓰기 함수 반환 타입: 호출자가 성공/실패를 구분할 수 있다 */
export type StorageResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: StorageErrorCode; message: string }

/** 브라우저 저장 키와 독립적인 백업 파일 형식. 시각은 UTC ISO 8601이다. */
export interface ExportPayload {
  version: 1
  exportedAt: string
  songs: Song[]
  settings: AppSettings
}
