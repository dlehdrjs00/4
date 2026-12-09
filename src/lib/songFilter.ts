import type { Song } from '../types/song.ts'
import { isBlank } from './text.ts'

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
 * 검색 대상 필드: 제목·가수·TJ 번호·금영 번호.
 * - 가사는 넣지 않는다. 가사에 흔한 낱말이 제목·가수로 찾으려는 결과를 덮기 때문이다.
 * - 번호는 문자열 그대로 비교해 '0012'처럼 앞자리 0이 있는 검색어도 '00123'에 일치한다(숫자로 바꾸면 0이 사라진다).
 * - 없는 번호는 ''로 둔다. String(undefined)의 'undefined'가 검색어에 걸리지 않게 한다.
 */
function searchableFields(song: Song): string[] {
  return [song.title, song.artist, song.tjNumber ?? '', song.kyNumber ?? '']
}

/** needle은 양끝 공백을 지우고 소문자로 바꾼 검색어(빈 문자열이 아님) */
function matchesQuery(song: Song, needle: string): boolean {
  return searchableFields(song).some((field) => field.toLowerCase().includes(needle))
}

/**
 * 표시 순서 비교: 즐겨찾기 먼저, 같은 그룹 안에서는 최근에 수정한 곡(updatedAt이 큰 곡) 먼저.
 * 동률이면 반드시 0을 돌려주고, 입력 순서로 가르는 일은 호출하는 쪽이 맡는다. 동률에 0이 아닌 값을 돌려주면
 * 엔진이 비교 함수에 두 곡을 넘기는 순서에 따라 결과가 달라진다(V8에서는 우연히 맞아도 다른 엔진에서 뒤집힐 수 있다).
 */
function compareForDisplay(a: Song, b: Song): number {
  if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1
  if (a.updatedAt === b.updatedAt) return 0
  return a.updatedAt > b.updatedAt ? -1 : 1
}

/**
 * 표시할 곡 목록(새 배열). 화면 표시용 계산이라 입력 배열과 곡 객체를 바꾸지 않고(곡은 복사 없이 그대로 담는다)
 * 저장소도 부르지 않는다.
 * - 검색: 검색어가 비었으면(공백·보이지 않는 문자뿐 포함, isBlank) 모든 곡에 일치한다. 아니면 양끝 공백을 지우고
 *   영문 대소문자를 무시해 제목·가수·TJ·금영 중 하나라도 검색어를 포함하면 일치한다. 입력창 값은 바꾸지 않는다.
 * - 즐겨찾기만 보기: 즐겨찾기인 곡만 남긴다(검색 조건과 함께 만족해야 한다).
 * - 정렬: 즐겨찾기 먼저, 각 그룹은 updatedAt 내림차순, 동률이면 입력(저장 배열) 순서를 유지한다.
 */
export function filterAndSortSongs(songs: readonly Song[], filter: SongFilter): Song[] {
  const needle = isBlank(filter.query) ? null : filter.query.trim().toLowerCase()
  const matched = songs
    .map((song, index) => ({ song, index }))
    .filter(
      ({ song }) =>
        (!filter.favoritesOnly || song.isFavorite) && (needle === null || matchesQuery(song, needle)),
    )
  // Array.prototype.sort는 ES2019부터 안정 정렬이지만, 동률일 때 저장 순서를 지키는 것이 요구 사항이므로
  // 엔진 구현에 기대지 않고 원래 위치로 직접 가른다. 정렬하는 배열은 map·filter로 새로 만든 것이라 입력은 그대로다.
  matched.sort((a, b) => compareForDisplay(a.song, b.song) || a.index - b.index)
  return matched.map(({ song }) => song)
}

/**
 * 검색어나 즐겨찾기만 보기 중 하나라도 걸려 있는지.
 * 검색어는 filterAndSortSongs와 같은 isBlank 기준이라, 공백·보이지 않는 문자뿐인 검색어는 조건으로 치지 않는다.
 */
export function isFilterActive(filter: SongFilter): boolean {
  return !isBlank(filter.query) || filter.favoritesOnly
}
