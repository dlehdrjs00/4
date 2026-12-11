/**
 * 해시 라우팅과 화면 이동.
 *
 * 경로(해시)
 * - '#/' 또는 빈 해시: 목록. 알 수 없는 해시도 목록으로 본다.
 * - '#/song/<encodeURIComponent(곡 ID)>': 뷰어
 * - '#/new': 곡 추가 폼
 * - '#/edit/<encodeURIComponent(곡 ID)>': 곡 수정 폼
 *
 * history.state
 * - 앱이 만드는 항목은 { idx, fromList?, fromViewer? }다. idx는 세션 히스토리 안의 순번이다. 브라우저 이동이
 *   몇 칸이었는지(delta) 계산해, 막은 이동을 정확히 그만큼 되돌리는 데 쓴다.
 * - fromList: 목록에서 연 뷰어·신규 폼. 바로 앞 항목이 목록이라 '목록으로'·'취소'는 history.back()으로 돌아간다.
 * - fromViewer: 뷰어에서 연 수정 폼. 바로 앞 항목이 그 곡의 뷰어다.
 *
 * pushState·replaceState는 hashchange도 popstate도 발생시키지 않으므로, 앱 이동은 이 모듈이 구독자에게 직접 알린다.
 * 브라우저 뒤로가기·앞으로가기·주소 직접 수정은 popstate·hashchange로, bfcache 복원은 pageshow로 받는다.
 *
 * 화면이 보여 주는 경로는 location.hash가 아니라 이 모듈이 '확정한' 항목이다. 작성 중인 폼이 이탈을 막는 동안
 * 브라우저 이동이 오면 화면을 바꾸지 않고 주소를 원래 항목으로 되돌린 뒤 폼에 알린다(setNavigationBlocker).
 *
 * 항목은 해시와 순번으로 가린다. 같은 해시라도 순번이 다르면 다른 기록 항목이다(목록 → 곡 추가 → 주소 '#/' 열기 →
 * 곡 추가로 생긴 '#/new' 두 개 등). 화면은 경로를 useRoute로, 확정 항목의 순번을 useRouteEntryIdx로 구독하고,
 * 작성 중인 폼은 순번을 key에 넣어 다른 기록 항목에 도착하면 새로 시작한다(App.tsx).
 */
import { useMemo, useSyncExternalStore } from 'react'

/** 화면 경로 */
export type Route =
  | { name: 'list' }
  | { name: 'song'; songId: string }
  | { name: 'new' }
  | { name: 'edit'; songId: string }

/** 곡 등록·수정 폼 경로 */
export type FormRoute = Extract<Route, { name: 'new' | 'edit' }>

/** 목록 화면 해시 */
export const LIST_HASH = '#/'
/** 곡 추가 폼 해시 */
export const NEW_HASH = '#/new'
const SONG_HASH_PREFIX = '#/song/'
const EDIT_HASH_PREFIX = '#/edit/'

/** 곡 뷰어 해시. ID에 '/'·'#'·'%'·공백 등이 있어도 경로 한 조각이 되도록 인코딩한다 */
export function songHash(songId: string): string {
  return SONG_HASH_PREFIX + encodeURIComponent(songId)
}

/** 곡 수정 폼 해시(인코딩은 songHash와 같다) */
export function editHash(songId: string): string {
  return EDIT_HASH_PREFIX + encodeURIComponent(songId)
}

/** location.hash를 화면 경로로 바꾼다. 알 수 없는 해시는 목록으로 본다 */
export function parseHash(hash: string): Route {
  if (hash.startsWith(SONG_HASH_PREFIX)) {
    return { name: 'song', songId: decodeSegment(hash.slice(SONG_HASH_PREFIX.length)) }
  }
  if (hash.startsWith(EDIT_HASH_PREFIX)) {
    return { name: 'edit', songId: decodeSegment(hash.slice(EDIT_HASH_PREFIX.length)) }
  }
  if (hash === NEW_HASH) return { name: 'new' }
  return { name: 'list' }
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    // '%E0%A4%A'처럼 잘못 인코딩된 주소여도 멈추지 않고 원문을 ID로 쓴다(곡을 찾을 수 없음 안내로 이어진다)
    return segment
  }
}

// ---------------------------------------------------------------------------
// history.state
// ---------------------------------------------------------------------------

/** 앱이 만드는 history.state */
export interface AppHistoryState {
  /** 세션 히스토리 안의 순번. 브라우저 이동 거리(delta) 계산용 */
  idx: number
  /** 목록에서 연 뷰어·신규 폼 */
  fromList?: true
  /** 뷰어에서 연 수정 폼 */
  fromViewer?: true
}

type EntryFlags = Pick<AppHistoryState, 'fromList' | 'fromViewer'>

/** 화면이 보여 주는(앱이 확정한) 히스토리 항목. 바뀔 때마다 새 객체로 바꾼다(오래된 proceed 판별에 쓴다) */
interface ConfirmedEntry {
  /** location.hash 형식(브라우저가 정규화한 값) */
  hash: string
  idx: number
  fromList: boolean
  fromViewer: boolean
}

/** 브라우저가 지금 가리키는 항목 */
interface BrowserEntry {
  hash: string
  /** 순번이 없으면 null(주소창에서 해시를 고쳐 새로 생긴 항목 등) */
  idx: number | null
  state: unknown
}

/** 순번이 붙은 브라우저 항목 */
interface StampedEntry extends BrowserEntry {
  idx: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readIdx(state: unknown): number | null {
  if (!isRecord(state)) return null
  const { idx } = state
  return typeof idx === 'number' && Number.isSafeInteger(idx) ? idx : null
}

function hasFlag(state: unknown, flag: keyof EntryFlags): boolean {
  return isRecord(state) && state[flag] === true
}

/** 기존 state 필드는 그대로 두고 순번만 붙인다 */
function withIdx(state: unknown, idx: number): Record<string, unknown> {
  return isRecord(state) ? { ...state, idx } : { idx }
}

function stateOf(entry: ConfirmedEntry): AppHistoryState {
  return {
    idx: entry.idx,
    ...(entry.fromList ? { fromList: true } : {}),
    ...(entry.fromViewer ? { fromViewer: true } : {}),
  }
}

function toEntry(hash: string, idx: number, state: unknown): ConfirmedEntry {
  return { hash, idx, fromList: hasFlag(state, 'fromList'), fromViewer: hasFlag(state, 'fromViewer') }
}

function readBrowserEntry(): BrowserEntry {
  const state: unknown = window.history.state
  return { hash: window.location.hash, idx: readIdx(state), state }
}

// ---------------------------------------------------------------------------
// 모듈 상태
// ---------------------------------------------------------------------------

/** 앱이 확정한 항목. 처음 쓸 때 현재 항목으로 정한다(getConfirmed) */
let confirmed: ConfirmedEntry | null = null

/** 경로가 바뀌었을 때 알릴 구독자 */
const listeners = new Set<() => void>()

/** 작성 중인 폼의 이탈 차단. 폼이 하나뿐이라 하나만 둔다 */
let blocker: NavigationBlocker | null = null

/**
 * 막은 브라우저 이동을 되돌리는 중이면 그 이동이 도착했던 항목.
 * history.go()는 비동기라 되돌리기가 끝날 때까지 오는 이동 이벤트(같은 이동의 hashchange 포함)를 무시한다.
 */
let restoring: { hash: string; idx: number } | null = null

/** 되돌리기가 끝난 뒤 실행할 앱 이동(그 사이 history.state는 확정 항목이 아니라서 바로 replaceState하면 안 된다) */
const afterRestore: (() => void)[] = []

/** proceed()로 다시 가는 중인 목적지. 도착하면 한 번만 차단을 건너뛴다 */
let proceedTarget: { hash: string; idx: number } | null = null

/**
 * 앱이 history.back()을 불렀지만 아직 이동 이벤트가 오지 않았으면 그 시각(performance.now)과 출발 항목 순번.
 * - 그동안 다시 눌린 뒤로가기를 무시해, 연타로 history.back()이 두 번 실행돼 앱 밖(이전 사이트)으로
 *   나가는 일을 막는다.
 * - 이 뒤로가기는 앱이 정한 이동(취소·저장 완료 등)이므로 도착했을 때 이탈 차단을 묻지 않는다.
 */
let pendingBack: { at: number; fromIdx: number } | null = null
/** 이동 이벤트가 끝내 오지 않는 예외 상황에서도 버튼이 계속 막히지 않도록 이 시간이 지나면 다시 허용한다(ms) */
const PENDING_BACK_TIMEOUT_MS = 1000

/**
 * 확정 항목. 처음 부를 때 현재 항목으로 정하고, 순번이 없으면(첫 로드) 기존 state 필드를 유지한 채 0을 붙인다.
 * 새로고침하면 브라우저가 state를 보존하므로 저장된 순번을 그대로 이어 쓴다.
 */
function getConfirmed(): ConfirmedEntry {
  if (confirmed === null) {
    const here = readBrowserEntry()
    let idx = here.idx
    let state = here.state
    if (idx === null) {
      idx = 0
      state = withIdx(here.state, idx)
      window.history.replaceState(state, '')
    }
    confirmed = toEntry(here.hash, idx, state)
  }
  return confirmed
}

function notifyRouteChange(): void {
  for (const listener of listeners) listener()
}

/** 확정 항목을 바꾸고 화면에 알린다 */
function confirmEntry(entry: ConfirmedEntry): void {
  confirmed = entry
  notifyRouteChange()
}

/** 앱 이동. 막은 이동을 되돌리는 중이면 끝난 뒤에 한다 */
function whenSettled(action: () => void): void {
  if (restoring === null) action()
  else afterRestore.push(action)
}

// ---------------------------------------------------------------------------
// 브라우저 이동 처리
// ---------------------------------------------------------------------------

/** 작성 중인 폼이 브라우저 이동을 막는 방법 */
export interface NavigationBlocker {
  /** true인 동안 브라우저 뒤로·앞으로·주소 직접 수정을 막는다 */
  shouldBlock(): boolean
  /**
   * 이동을 막았다(주소는 이미 원래 항목으로 되돌리는 중이고 화면은 그대로다).
   * proceed()를 부르면 한 번만 차단을 건너뛰고 원래 가려던 곳으로 간다. 두 번째 호출부터는 아무 일도 하지 않는다.
   */
  onBlocked(proceed: () => void): void
}

/** 브라우저 이동 차단을 건다(null이면 해제). 폼이 마운트되는 동안만 건다 */
export function setNavigationBlocker(next: NavigationBlocker | null): void {
  blocker = next
}

/**
 * 브라우저가 가리키는 항목을 확정 항목과 맞춘다(popstate·hashchange·pageshow, 구독 시작).
 * 한 번의 이동에 popstate와 hashchange가 둘 다 오므로, 이미 확정한 항목이면 아무것도 하지 않는다.
 */
function syncWithBrowser(): void {
  const here = readBrowserEntry()
  const current = getConfirmed()
  const atConfirmed = here.hash === current.hash && here.idx === current.idx

  if (restoring !== null) {
    if (atConfirmed) {
      // 되돌리기 끝. 그동안 미룬 앱 이동(proceed 포함)을 실행한다
      restoring = null
      for (const action of afterRestore.splice(0)) action()
      return
    }
    // 아직 막은 이동이 도착한 항목이다(같은 이동의 hashchange 등). 되돌리기 이벤트를 기다린다
    if (here.hash === restoring.hash && here.idx === restoring.idx) return
    // 예상과 다른 곳에 도착했다(순번이 어긋난 예외 상황). 다시 되돌리려다 두 항목을 계속 오가지 않도록
    // 차단을 포기하고 도착한 곳을 받아들인다
    restoring = null
    afterRestore.length = 0
    proceedTarget = null
    pendingBack = null
    acceptBrowserEntry(here)
    return
  }

  if (atConfirmed) return

  if (here.idx === null && here.hash === current.hash) {
    // 같은 주소를 주소창에서 다시 연 경우 등: 브라우저가 현재 항목을 state 없는 항목으로 바꿨다(새 항목 아님).
    // 화면은 그대로 두고 순번·표시만 다시 붙인다. 새 항목으로 보고 되돌리면 엉뚱한 항목으로 간다
    window.history.replaceState(stateOf(current), '')
    return
  }

  // 막더라도 앞으로가기 항목으로 남아 나중에 히스토리 목록 등으로 여러 칸을 건너 다시 올 수 있으므로,
  // 받아들이든 막든 지금 순번을 붙인다(그때 거리를 맞게 계산한다)
  const target = ensureIdx(here)
  const delta = target.idx - current.idx
  const isProceed =
    proceedTarget !== null && proceedTarget.hash === target.hash && proceedTarget.idx === target.idx
  // 앱이 부른 history.back()이 도착한 것(시간이 지난 대기는 사용자 이동과 구분할 수 없으므로 치지 않는다)
  const isAppBack =
    pendingBack !== null &&
    performance.now() - pendingBack.at < PENDING_BACK_TIMEOUT_MS &&
    pendingBack.fromIdx === current.idx &&
    delta === -1
  proceedTarget = null
  pendingBack = null

  if (!isProceed && !isAppBack && blocker !== null && blocker.shouldBlock()) {
    blockBrowserNavigation(target, delta, blocker)
    return
  }
  acceptBrowserEntry(target)
}

/**
 * 브라우저가 지금 가리키는 항목의 순번. 없으면 replaceState로 붙인다(기존 state 필드 유지).
 * 순번이 없는 항목은 주소창 수정 등으로 확정 항목 바로 뒤에 새로 쌓인 항목이므로 확정 항목 순번 + 1이다.
 */
function ensureIdx(here: BrowserEntry): StampedEntry {
  if (here.idx !== null) return { ...here, idx: here.idx }
  const idx = getConfirmed().idx + 1
  const state = withIdx(here.state, idx)
  window.history.replaceState(state, '')
  return { hash: here.hash, idx, state }
}

/** 브라우저 이동을 받아들인다. 순번이 없는 항목이면 붙인다 */
function acceptBrowserEntry(here: BrowserEntry): void {
  const entry = ensureIdx(here)
  confirmEntry(toEntry(entry.hash, entry.idx, entry.state))
}

/**
 * 막은 이동을 되돌리고 폼에 알린다. 구독자에게는 알리지 않으므로 화면(작성 중인 폼)은 그대로다.
 * pushState로 원래 주소를 다시 쌓지 않는다. Chrome은 사용자 조작 없이 쌓은 항목을 뒤로가기에서 건너뛰고,
 * 히스토리도 늘어난다. 같은 거리만큼 go()로 돌아가거나(새 항목이 생기지 않음) replaceState만 쓴다.
 */
function blockBrowserNavigation(here: StampedEntry, delta: number, active: NavigationBlocker): void {
  const origin = getConfirmed()
  if (delta === 0) {
    // 같은 항목에서 주소만 바뀌었다. go(0)은 새로고침이므로 replaceState로 주소를 되돌린다
    window.history.replaceState(stateOf(origin), '', origin.hash)
  } else {
    restoring = { hash: here.hash, idx: here.idx }
    window.history.go(-delta)
  }

  let used = false
  active.onBlocked(() => {
    if (used) return
    used = true
    whenSettled(() => {
      // 막은 뒤 다른 이동이 확정됐으면(저장 후 이동 등) 오래된 요청이므로 무시한다
      if (getConfirmed() !== origin) return
      if (delta === 0) {
        window.history.replaceState(here.state, '', here.hash)
        acceptBrowserEntry(readBrowserEntry())
        return
      }
      proceedTarget = { hash: here.hash, idx: here.idx }
      window.history.go(delta)
    })
  })
}

function handleHistoryEvent(): void {
  syncWithBrowser()
}

/** bfcache에서 복원되면 그 전에 남은 뒤로가기 대기를 풀고 주소를 다시 맞춘다 */
function handlePageShow(event: PageTransitionEvent): void {
  if (event.persisted) pendingBack = null
  syncWithBrowser()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (listeners.size === 1) {
    window.addEventListener('popstate', handleHistoryEvent)
    window.addEventListener('hashchange', handleHistoryEvent)
    window.addEventListener('pageshow', handlePageShow)
    // 첫 렌더링과 구독 사이에 주소가 바뀌었으면 지금 맞춘다
    syncWithBrowser()
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      window.removeEventListener('popstate', handleHistoryEvent)
      window.removeEventListener('hashchange', handleHistoryEvent)
      window.removeEventListener('pageshow', handlePageShow)
    }
  }
}

function getHashSnapshot(): string {
  return getConfirmed().hash
}

/** 현재 화면 경로(앱이 확정한 항목). 확정 항목이 바뀌면 다시 렌더링한다 */
export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, getHashSnapshot)
  return useMemo(() => parseHash(hash), [hash])
}

function getEntryIdxSnapshot(): number {
  return getConfirmed().idx
}

/**
 * 화면이 보여 주는(앱이 확정한) 기록 항목의 순번. 확정 항목이 순번이 다른 항목으로 바뀌면 다시 렌더링한다.
 *
 * 왜 필요한가: useRoute는 해시만 비교하므로, 같은 해시의 다른 기록 항목(기록 목록에서 고른 앞선 '#/new' 등)으로
 * 확정이 바뀌어도 다시 렌더링하지 않는다. 그러면 경로만으로 key를 만든 폼이 그대로 쓰여, '나가기'로 떠나기로 한
 * 초안과 꺼진 이탈 확인이 도착한 항목에 남는다(그곳에서 쓴 새 초안이 뒤로가기 한 번에 확인 없이 사라진다).
 * 항목마다 새로 시작해야 하는 화면은 이 순번을 key에 넣는다(App.tsx의 폼).
 * - 막은 이동('머무르기')과 그 되돌리기는 확정 항목을 바꾸지 않으므로(구독자에게 알리지 않는다) 그대로다.
 * - 같은 해시의 state 없는 항목(같은 주소 다시 열기 등)은 확정 항목의 순번·표시를 다시 붙일 뿐이므로 그대로다
 *   (그런 항목이 새로 쌓인 경우는 docs/release-checklist.md 10절 R3-3의 알려진 예외).
 * - 앱 이동: 항목을 쌓으면(pushState) 1 늘고, 현재 항목의 주소만 바꾸면(replaceState) 그대로다.
 * useRoute의 계약(해시가 바뀔 때만 다시 렌더링)은 그대로 두고 따로 구독한다.
 */
export function useRouteEntryIdx(): number {
  return useSyncExternalStore(subscribe, getEntryIdxSnapshot)
}

// ---------------------------------------------------------------------------
// 앱 이동
// ---------------------------------------------------------------------------

/** 새 항목을 쌓는다. 이미 그 주소면 같은 항목을 또 쌓지 않는다(연타 대비) */
function pushEntry(hash: string, flags: EntryFlags): void {
  const from = getConfirmed()
  if (from.hash === hash) return
  const state: AppHistoryState = { idx: from.idx + 1, ...flags }
  window.history.pushState(state, '', hash)
  confirmEntry(toEntry(window.location.hash, state.idx, state))
}

/** 현재 항목의 주소를 바꾼다(순번 유지, 히스토리 길이 그대로) */
function replaceEntry(hash: string, flags: EntryFlags): void {
  const state: AppHistoryState = { idx: getConfirmed().idx, ...flags }
  window.history.replaceState(state, '', hash)
  confirmEntry(toEntry(window.location.hash, state.idx, state))
}

/** 바로 앞 항목으로 돌아간다. 이동 이벤트가 올 때까지(최대 1초) 다시 부르면 무시한다 */
function backOnce(): void {
  const now = performance.now()
  if (pendingBack !== null && now - pendingBack.at < PENDING_BACK_TIMEOUT_MS) return
  pendingBack = { at: now, fromIdx: getConfirmed().idx }
  window.history.back()
}

/** 확정 항목이 이 폼 경로인지. 폼이 사라진 뒤 늦게 도착한 호출을 무시하는 데 쓴다 */
function isCurrentForm(route: FormRoute): boolean {
  const current = parseHash(getConfirmed().hash)
  if (route.name === 'new') return current.name === 'new'
  return current.name === 'edit' && current.songId === route.songId
}

/** 목록에서 곡을 연다. 히스토리에 쌓으므로 브라우저 뒤로가기로 목록에 돌아온다 */
export function openSongFromList(songId: string): void {
  whenSettled(() => pushEntry(songHash(songId), { fromList: true }))
}

/** 목록에서 곡 추가 폼을 연다('곡 추가'·'첫 번째 곡 등록하기') */
export function openNewSong(): void {
  whenSettled(() => pushEntry(NEW_HASH, { fromList: true }))
}

/** 뷰어에서 그 곡의 수정 폼을 연다 */
export function openEditFromViewer(songId: string): void {
  whenSettled(() => pushEntry(editHash(songId), { fromViewer: true }))
}

/**
 * 뷰어에서 목록으로 돌아간다. 어느 경우든 목록으로 간다.
 * - 목록에서 연 항목이면 history.back()으로 돌아가 히스토리를 더 쌓지 않는다(바로 앞 항목이 목록이다).
 * - 주소로 바로 들어온 경우 등 바로 앞 항목이 이 앱의 목록이 아니면, 현재 항목을 목록 주소로 바꾼다.
 */
export function goBackToList(): void {
  whenSettled(() => {
    if (getConfirmed().fromList) {
      backOnce()
      return
    }
    replaceEntry(LIST_HASH, {})
  })
}

/**
 * 저장하지 않고 폼을 떠난다(취소·앱 뒤로가기, 이탈 확인 뒤). 이탈 확인은 호출하는 쪽(useLeaveGuard)이 먼저 한다.
 * - 신규: 목록으로. 목록에서 열었으면 history.back(), 아니면(주소로 바로 열기 등) 현재 항목을 목록 주소로 바꾼다.
 * - 수정: 원래 뷰어로. 뷰어에서 열었으면 history.back(), 아니면 현재 항목을 그 곡의 뷰어 주소로 바꾼다.
 */
export function leaveForm(route: FormRoute): void {
  whenSettled(() => {
    if (!isCurrentForm(route)) return
    const { fromList, fromViewer } = getConfirmed()
    if (route.name === 'new') {
      if (fromList) backOnce()
      else replaceEntry(LIST_HASH, {})
      return
    }
    if (fromViewer) backOnce()
    else replaceEntry(songHash(route.songId), {})
  })
}

/**
 * 신규 저장 성공 뒤 새 곡의 뷰어로 간다. 현재 폼 항목을 replaceState로 뷰어 주소로 바꾸므로(fromList 표시 유지)
 * 뷰어에서 뒤로가면 방금 제출한 폼이 아니라 폼 이전 화면(목록)으로 간다.
 */
export function finishNewSave(songId: string): void {
  whenSettled(() => {
    if (!isCurrentForm({ name: 'new' })) return
    replaceEntry(songHash(songId), getConfirmed().fromList ? { fromList: true } : {})
  })
}

/**
 * 수정 저장 성공 뒤 그 곡의 뷰어로 돌아간다.
 * - 뷰어에서 열었으면 history.back()으로 원래 뷰어 항목에 돌아간다(뒤로가기로 방금 제출한 폼에 다시 들어가지 않는다).
 * - 아니면(주소로 바로 열기 등) 현재 폼 항목을 뷰어 주소로 바꾼다.
 */
export function finishEditSave(songId: string): void {
  whenSettled(() => {
    if (!isCurrentForm({ name: 'edit', songId })) return
    if (getConfirmed().fromViewer) backOnce()
    else replaceEntry(songHash(songId), {})
  })
}
