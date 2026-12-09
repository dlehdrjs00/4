/**
 * 간단한 해시 라우팅.
 * - '#/' 또는 빈 해시: 목록
 * - '#/song/<encodeURIComponent(곡 ID)>': 뷰어
 * 그 밖의 해시는 목록으로 본다.
 *
 * 목록에서 곡을 열 때는 history.pushState로 { fromList: true } 표시를 단 항목을 쌓는다.
 * pushState·replaceState는 hashchange도 popstate도 발생시키지 않으므로, 이 모듈이 구독자에게 직접 알린다.
 * 브라우저 뒤로가기·앞으로가기·주소 직접 수정은 popstate·hashchange로 받는다.
 */
import { useMemo, useSyncExternalStore } from 'react'

/** 화면 경로 */
export type Route = { name: 'list' } | { name: 'song'; songId: string }

/** 목록 화면 해시 */
export const LIST_HASH = '#/'
const SONG_HASH_PREFIX = '#/song/'

/** 목록에서 연 뷰어 항목에 다는 history.state */
interface FromListState {
  fromList: true
}

/** 곡 뷰어 해시. ID에 '/'·'#'·공백 등이 있어도 경로 한 조각이 되도록 인코딩한다 */
export function songHash(songId: string): string {
  return SONG_HASH_PREFIX + encodeURIComponent(songId)
}

/** location.hash를 화면 경로로 바꾼다. 알 수 없는 해시는 목록으로 본다 */
export function parseHash(hash: string): Route {
  if (!hash.startsWith(SONG_HASH_PREFIX)) return { name: 'list' }
  return { name: 'song', songId: decodeSegment(hash.slice(SONG_HASH_PREFIX.length)) }
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    // '%E0%A4%A'처럼 잘못 인코딩된 주소여도 멈추지 않고 원문을 ID로 쓴다(곡을 찾을 수 없음 안내로 이어진다)
    return segment
  }
}

function isFromListState(state: unknown): state is FromListState {
  return typeof state === 'object' && state !== null && 'fromList' in state && state.fromList === true
}

// ---------------------------------------------------------------------------
// 경로 구독
// ---------------------------------------------------------------------------

/** 경로가 바뀌었을 때 알릴 구독자 */
const listeners = new Set<() => void>()

/** 브라우저 이동을 알리는 window 이벤트(pageshow는 bfcache에서 복원될 때) */
const NAVIGATION_EVENTS = ['popstate', 'hashchange', 'pageshow'] as const

/**
 * history.back()을 불렀지만 아직 이동 이벤트가 오지 않았으면 그 시각(performance.now).
 * 그동안 다시 눌린 뒤로가기를 무시해, 연타로 history.back()이 두 번 실행돼 앱 밖(이전 사이트)으로
 * 나가는 일을 막는다.
 */
let pendingHistoryBackAt: number | null = null
/** 이동 이벤트가 끝내 오지 않는 예외 상황에서도 버튼이 계속 막히지 않도록 이 시간이 지나면 다시 허용한다(ms) */
const PENDING_BACK_TIMEOUT_MS = 1000

function notifyRouteChange(): void {
  for (const listener of listeners) listener()
}

/** 브라우저 뒤로가기·앞으로가기·주소 수정·bfcache 복원 */
function handleBrowserNavigation(): void {
  pendingHistoryBackAt = null
  notifyRouteChange()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (listeners.size === 1) {
    for (const type of NAVIGATION_EVENTS) window.addEventListener(type, handleBrowserNavigation)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      for (const type of NAVIGATION_EVENTS) window.removeEventListener(type, handleBrowserNavigation)
    }
  }
}

function getHashSnapshot(): string {
  return window.location.hash
}

/** 현재 화면 경로. 해시가 바뀌면 다시 렌더링한다 */
export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, getHashSnapshot)
  return useMemo(() => parseHash(hash), [hash])
}

// ---------------------------------------------------------------------------
// 이동
// ---------------------------------------------------------------------------

/** 목록에서 곡을 연다. 히스토리에 쌓으므로 브라우저 뒤로가기로 목록에 돌아온다 */
export function openSongFromList(songId: string): void {
  const state: FromListState = { fromList: true }
  window.history.pushState(state, '', songHash(songId))
  notifyRouteChange()
}

/**
 * 뷰어에서 목록으로 돌아간다. 어느 경우든 목록으로 간다.
 * - 목록에서 연 항목이면 history.back()으로 돌아가 히스토리를 더 쌓지 않는다(바로 앞 항목이 목록이다).
 * - 주소로 바로 들어온 경우 등 바로 앞 항목이 이 앱의 목록이 아니면, 현재 항목을 목록 주소로 바꾼다.
 */
export function goBackToList(): void {
  if (isFromListState(window.history.state)) {
    const now = performance.now()
    if (pendingHistoryBackAt !== null && now - pendingHistoryBackAt < PENDING_BACK_TIMEOUT_MS) return
    pendingHistoryBackAt = now
    window.history.back()
    return
  }
  window.history.replaceState(null, '', LIST_HASH)
  notifyRouteChange()
}
