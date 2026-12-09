import type { Song } from '../types/song.ts'

/**
 * 목록 화면의 검색·필터 상태. 화면 표시용 계산에만 쓰고 저장하지 않는다(새로고침하면 초기화).
 * App이 보관해 목록 → 뷰어·폼 → 목록 왕복 동안 유지한다.
 */
export interface SongFilter {
  /** 입력창의 검색어 원문. 비교할 때만 양끝 공백을 제거하고 영문 대소문자를 무시한다 */
  query: string
  /** 즐겨찾기만 보기 */
  favoritesOnly: boolean
}

/** 아무 조건도 없는 초기 상태 */
export const EMPTY_FILTER: Readonly<SongFilter> = Object.freeze({ query: '', favoritesOnly: false })

/**
 * 표시할 곡 목록(새 배열). 입력 배열과 곡 객체는 바꾸지 않는다.
 * TODO(기반-로직 담당): 팀 설계 계약 A의 검색·정렬 규칙으로 구현하고 단위 테스트를 붙인다(지금은 계약 스텁).
 */
export function filterAndSortSongs(songs: readonly Song[], filter: SongFilter): Song[] {
  void filter
  return [...songs]
}

/**
 * 검색어나 즐겨찾기만 보기 중 하나라도 걸려 있는지.
 * TODO(기반-로직 담당): 검색어 빈 값 판정을 isBlank로 바꾼다(지금은 계약 스텁).
 */
export function isFilterActive(filter: SongFilter): boolean {
  return filter.query.trim() !== '' || filter.favoritesOnly
}
