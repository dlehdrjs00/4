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
 * 지키는 규칙: 폼이 이동을 막는 동안(shouldBlock()이 참) 사용자의 브라우저 이동은 확정 항목을 바꾸지 않는다.
 * 확정 항목이 바뀌는 길은 넷이다.
 * ① 앱 이동(pushEntry·replaceEntry. 멈춤 중 폼을 떠나는 이동은 replaceHeldEntry)
 * ② 막지 않는 동안의 브라우저 이동
 * ③ 폼이 '나가기'를 고른 뒤 부른 proceed(). 막은 뒤 같은 주소 다시 열기가 있었으면 go()로 가지 않고 앱의 '취소'처럼
 *   폼을 떠난다(blockBrowserNavigation). proceed()의 go()가 확정 항목과 해시·순번이 같은 항목에 닿아도 그렇게 한다
 *   (syncWithBrowser). '나가기'는 proceed 전에 이탈 확인을 끄므로(useLeaveGuard) 폼이 남으면 그 뒤 입력이 묻지 않고
 *   사라진다
 * ④ 앱이 부른 history.back()(backOnce)의 도착. 출발 항목 바로 앞 순번(delta -1)에 1초 안에 닿으면 막는 중이어도
 *   받아들인다(isAppBack). 확정 항목과 해시·순번이 같은 항목에 닿으면 시간과 상관없이 그 항목을 목적지 주소로 바꾼다
 *   (앱 뒤로 보정. syncWithBrowser). 앱은 폼의 이탈 확인이 꺼져 있을 때(바뀐 것이 없을 때, '나가기'·저장 뒤)나 폼이
 *   없는 화면(뷰어, 폼 주소에서 폼을 열 수 없을 때의 안내)에서만 history.back()을 부른다(useLeaveGuard·SongFormPage·
 *   SongViewerPage).
 * 그래서 되돌리는 중에 또 다른 항목에 도착해도(주 스레드가 바쁜 동안 두 번 누른 뒤로가기, 순번이 겹친 기록에서
 * 되돌리기가 다른 항목에 닿은 경우) 그 항목을 다시 막고(다시 막기), 그래도 확정 항목에 돌아오지 못하는 예외 상황(같은
 * 순번·다른 주소의 항목에 도착, 다시 막기 한도 초과)에서는 기록을 더 움직이지 않고 화면·초안을 그대로 둔 채
 * 묻는다(멈춤). 멈춤 중에는 브라우저가 확정 항목(폼)이 아니라 멈춘 칸에 있으므로, 그때 폼을 떠나는 앱 이동(취소·나가기·
 * 저장 뒤)은 폼이 아니라 그 칸을 기준으로 한다(replaceHeldEntry). 앱은 멈춘 칸에 확정 항목의 순번을 쓰지 않는다.
 * 되돌리는 중 순번 없는 항목에 도착하면(주소창에 주소 입력) 막은 도착 칸 바로 뒤에 쌓인 항목으로 보고 순번을 붙이며,
 * 그 항목이 확정 항목 자리를 지웠으면(뒤로를 막은 뒤 쌓임) 되돌릴 곳이 없으므로 멈춘다. 되돌리는 중 문서를 떠나는
 * 이동이 시작되면(beforeunload) 이미 부른 history.go가 오지 않을 수 있으므로 그 자리에서 멈춘다
 * (handleUnloadWhileRestoring). 둘 다 되돌리기가 끝나지 않아 '나가기'·저장 뒤 이동이 계속 미뤄지는 일을 막는다.
 *
 * 도착과 짝 이벤트: 브라우저가 다른 기록 항목으로 옮길 때마다 popstate가 한 번 오고, 그 처리기에서 location·
 * history.state는 이미 도착한 항목이다. hashchange는 조각(해시)이 바뀐 이동에서만 그 popstate 뒤에 따로 온다(HTML 표준의
 * 기록 단계 적용 절차. jsdom도 이 순서로 보낸다. 헤드리스 Chromium에서 CDP 기록 이동·page.goBack·history.go로 확인했다.
 * Firefox·Safari는 미검증). 그래서 popstate는 언제나 새 도착으로 보고, 되돌리는 중·멈춤 중에 기억한 항목과 위치(해시·
 * 순번)가 같다고 같은 도착의 짝 이벤트로 무시하는 것은 hashchange뿐이다(pageshow·구독 시작 때 맞추기도 지금 위치를 다시
 * 확인할 뿐이라 같은 비교를 한다). 같은 해시·순번의 항목이 둘 이상 생긴 기록(같은 주소를 주소창에서 두 번 열어 state 없는
 * 항목이 쌓인 경우 등)에서는 되돌리기가 막은 항목과 해시·순번이 같은 다른 항목에 닿을 수 있다. 그 도착의 popstate까지
 * 짝 이벤트로 버리면 되돌리기가 끝나지 않아 주소와 화면이 어긋난 채 '나가기'·저장 뒤 이동이 미뤄진다.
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
 * 막은 브라우저 이동을 되돌리는 중이면 그 이동이 도착했던 항목(되돌리기의 출발점).
 * history.go()는 비동기라 되돌리기가 끝날 때까지 기다린다. 그동안 이 항목과 위치(해시·순번)가 같은 hashchange(막은
 * 이동의 짝 이벤트)는 무시한다. popstate는 위치가 같아도 새 도착으로 본다(순번이 겹친 기록에서 되돌리기가 이 항목과
 * 해시·순번이 같은 다른 항목에 닿은 경우. 모듈 머리말 '도착과 짝 이벤트').
 * 되돌리기가 확정 항목에 닿기 전에 또 다른 항목에 도착하면(되돌리기 전에 다시 누른 뒤로가기, 순번이 겹친 기록에서
 * 되돌리기가 다른 항목에 닿은 경우) 막는 중이면 그 항목을 다시 막거나 멈추고(reblockBrowserNavigation), 막지 않으면
 * 받아들인다(syncWithBrowser).
 * 이 값을 바꿀 때는 setRestoring을 쓴다(되돌리는 동안만 beforeunload를 듣는다. handleUnloadWhileRestoring).
 */
let restoring: { hash: string; idx: number } | null = null

/** 되돌리는 중의 beforeunload 리스너를 걸었는지(setRestoring·subscribe가 맞춘다) */
let listeningUnload = false

/**
 * 같은 주소 다시 열기(확정 항목과 해시가 같은 순번 없는 도착)를 처리한 횟수. 막은 이동의 proceed()가 그사이 다시 열기가
 * 있었는지 보려고 센다(blockBrowserNavigation)
 */
let sameAddressReopens = 0

/**
 * 되돌리기가 끝난 뒤 실행할 앱 이동(그 사이 history.state는 확정 항목이 아니라서 바로 replaceState하면 안 된다).
 * 다시 막을 때는 그대로 두었다가 확정 항목에 돌아오면 실행하고, 멈추거나(holdBrowserNavigation) 다른 항목을
 * 받아들이면 버린다
 */
const afterRestore: (() => void)[] = []

/**
 * 지금 차단(첫 차단부터 확정 항목에 돌아오거나 다른 항목을 받아들일 때까지)에서 다시 막은 횟수.
 * 순번이 위치와 어긋난 기록에서는 다시 막을 때마다 엉뚱한 항목에 닿아 두 항목을 끝없이 오갈 수 있어서 센다
 */
let reblockCount = 0
/**
 * 다시 막기 한도. 넘으면 기록을 더 움직이지 않고 멈춘다(holdBrowserNavigation).
 * 6인 근거(헤드리스 Chromium 실측. 주 스레드가 바쁜 동안 브라우저 뒤로를 K번 보냄): 한 차단에서 확정 항목에 돌아올 때까지
 * 다시 막은 횟수가 K=2에서 1번, K=3에서 최대 3번, K=4에서 최대 5번이었다(K=2 24회·K=3 42회·K=4 42회, 합해서
 * 108회 재었고 한 번도 멈추지 않고 돌아왔다). K=5는 5번이었다(5회). K=6은 6번 다시 막았고(5회), 그다음 도착에서
 * 한도에 걸려 멈췄다가 이미 보낸 history.go로 확정 항목에 돌아오면서 풀려 대화상자와 초안이 그대로 남았다(멈춤은
 * 표지를 넣은 시험 빌드로 2회 확인). K=7·8은 6번 다시 막은 뒤 멈춘 채 끝났다(각 5회).
 * 순번이 어긋난 기록에서 두 항목을 오가는 경우도 이 횟수만큼만 오가고 멈춘다.
 */
const MAX_REBLOCKS = 6

/**
 * 멈춤 중이면 브라우저가 지금 가리키는(마지막으로 도착한) 항목(멈춘 칸). 다시 막기로도 확정 항목에 돌아오지 못하는 예외
 * 상황(되돌리는 중 같은 순번·다른 주소의 항목에 도착, 다시 막기 한도 초과, 되돌리는 중 쌓인 순번 없는 항목이 확정
 * 항목을 기록에서 지운 경우, 되돌리는 중 문서를 떠나는 이동)에서 끝없는 왕복이나 끝나지 않는 되돌리기를 막으면서 초안을
 * 지키려고 둔다. 멈춤 중에는 history.go를 부르지 않고 주소도 되돌리지 않으므로 주소가 화면과 다를 수 있다(순번 없는 도착에
 * 순번만 붙인다. stampArrivalAfter).
 * 순번은 늘 있다. 멈출 때 도착 항목에 순번이 없으면 브라우저가 그 직전에 있던 칸(되돌리는 중이면 막은 도착 칸, 멈춤
 * 중이면 멈춘 칸) 기준으로 붙인 뒤 기억한다(stampArrivalAfter).
 * 멈춤 중 폼을 떠나는 앱 이동(취소·나가기·저장 뒤)이 이 칸을 목적지로 고쳐 쓸 때 이 칸의 순번을 쓴다(replaceHeldEntry).
 * 풀리는 때: 확정 항목에 도착, 멈춤 중 받은 proceed(), 앱 이동(confirmEntry), 막지 않는 동안의 도착.
 * 도착 항목을 기억하는 까닭은 같은 도착의 짝 이벤트(popstate 뒤에 따로 오는 hashchange)를 새 도착으로 보지 않기
 * 위해서다. popstate는 이 항목과 해시·순번이 같아도 새 도착(해시·순번이 같은 다른 항목일 수 있다)으로 보고, 막는
 * 중이면 기록은 움직이지 않은 채 다시 묻는다.
 */
let holding: { hash: string; idx: number } | null = null

/**
 * proceed()로 다시 가는 중인 목적지. 도착하면 한 번만 차단을 건너뛴다.
 * 지우는 때: 다음 도착 처리(확정 항목이 아닌 항목에 도착, 확정 항목과 해시·순번이 같은 항목에 popstate로 도착),
 * 확정 항목이 바뀔 때(confirmEntry: 앱 이동·받아들인 도착), 다시 막기·멈춤.
 * 확정 항목이 바뀔 때 지우는 까닭: go()가 끝내 닿지 않으면(같은 주소 다시 열기로 기록이 바뀐 경우 등) 이 값이 남아,
 * 나중에 연 다른 폼에서 사용자가 같은 항목으로 옮길 때 묻지 않고 받아들여 그 폼의 입력이 사라진다.
 */
let proceedTarget: { hash: string; idx: number } | null = null

/**
 * 앱이 history.back()을 불렀지만 아직 이동 이벤트가 오지 않았으면 그 시각(performance.now), 출발 항목 순번,
 * 닿은 곳이 확정 항목과 같아 보일 때 갈 목적지(fallback 해시).
 * - 그동안 다시 눌린 뒤로가기를 무시해, 연타로 history.back()이 두 번 실행돼 앱 밖(이전 사이트)으로
 *   나가는 일을 막는다.
 * - 이 뒤로가기는 앱이 정한 이동(취소·저장 완료 등)이므로 출발 항목 바로 앞 순번에 1초 안에 도착하면 이탈 차단을
 *   묻지 않는다(isAppBack).
 * - 확정 항목과 해시·순번이 같은 다른 항목(같은 주소 다시 열기로 쌓인 중복 기록 등)에 도착하면 그 항목을 fallback
 *   주소로 바꾼다(syncWithBrowser의 앱 뒤로 보정). 이 판정에는 시간을 보지 않는다.
 * 지우는 때: 다음 도착 처리(확정 항목이 아닌 항목에 도착, 앱 뒤로 보정), 다시 막기·멈춤, bfcache 복원.
 */
let pendingBack: { at: number; fromIdx: number; fallback: string } | null = null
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

/**
 * 확정 항목을 바꾸고 화면에 알린다. 앱 이동·받아들인 브라우저 항목은 모두 브라우저가 지금 가리키는 항목이 되므로
 * 주소와 화면이 다시 같아진다. 그래서 멈춤을 푼다. 아직 닿지 않은 proceed()의 목적지도 지운다(그 proceed가 떠나려던
 * 확정 항목이 이미 바뀌었다. proceedTarget)
 */
function confirmEntry(entry: ConfirmedEntry): void {
  confirmed = entry
  holding = null
  proceedTarget = null
  notifyRouteChange()
}

/**
 * 되돌리는 중 기억한 항목을 바꾼다. 되돌리는 동안만 beforeunload를 듣도록 리스너도 맞춘다(syncUnloadListener)
 */
function setRestoring(next: { hash: string; idx: number } | null): void {
  restoring = next
  syncUnloadListener()
}

/**
 * 되돌리는 중이고 구독자가 있을 때만 beforeunload 리스너를 건다(handleUnloadWhileRestoring).
 * 늘 걸어 두지 않는 까닭: 되돌리는 중이 아니면 할 일이 없고, 구독이 끝난 뒤에도 남으면 다음 구독(시험의 새 모듈 등)과
 * 상관없는 리스너가 창에 쌓인다. 되돌리기는 폼이 막는 동안에만 시작하므로 그때는 폼의 이탈 확인 리스너도 이미 걸려 있다
 * (useLeaveGuard)
 */
function syncUnloadListener(): void {
  const want = restoring !== null && listeners.size > 0
  if (want === listeningUnload) return
  listeningUnload = want
  if (want) window.addEventListener('beforeunload', handleUnloadWhileRestoring)
  else window.removeEventListener('beforeunload', handleUnloadWhileRestoring)
}

/**
 * 앱 이동. 막은 이동을 되돌리는 중이면 끝난 뒤에 한다(되돌리는 동안 브라우저는 확정 항목에 있지 않다).
 * 그래서 되돌리기가 끝나지 않으면(순번이 실제 위치보다 커서 go가 기록 끝을 넘은 경우 등) 앱 이동이 계속 미뤄진다.
 * 멈춤 중 앱 이동이 확정 항목의 순번을 다른 칸에 쓰지 않는 까닭이다(replaceHeldEntry). 되돌리는 중 순번 없는 도착에
 * 막은 도착 칸 기준으로 순번을 붙이고, 확정 항목이 지워졌거나 문서를 떠나는 이동이 시작되면 멈추는 것도 이 때문이다
 * (syncWithBrowser·handleUnloadWhileRestoring).
 * 멈춤 중에는 되돌리기를 그만둔 상태라 바로 한다(기다리면 '나가기'·저장 뒤 이동이 반응하지 않는다). 이때 폼을 떠나는
 * 이동(leaveFormNow·finishNewSave·finishEditSave)은 브라우저가 지금 가리키는 멈춘 칸을 목적지로 고쳐 쓴다
 */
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
   * 되돌리는 중 다른 항목에 또 도착하면(다시 막기) 새 proceed로 다시 부른다. 새 proceed는 가장 최근 도착 항목으로 간다.
   * 그때부터는 가장 최근 proceed만 써야 한다(먼저 받은 proceed를 먼저 부르면 그 proceed가 막았던 첫 도착 항목으로 간다.
   * useLeaveGuard는 가장 최근 proceed만 기억한다).
   * 되돌리지 못하는 예외 상황(멈춤)에서는 주소를 되돌리지 않은 채 부르고, 그 proceed()는 그때 브라우저가 가리키는
   * 항목을 받아들인다. 다만 그때 브라우저가 확정 항목(폼)에 돌아와 있으면 받아들이지 않고 앱의 '취소'처럼 폼을
   * 떠난다(신규는 목록, 수정은 원래 뷰어로. holdBrowserNavigation). 되돌리는 중 문서를 떠나는 이동이 시작될 때
   * (beforeunload)도 멈춤으로 바꾸며 이 함수를 다시 부른다(handleUnloadWhileRestoring).
   * 막은 뒤 같은 주소 다시 열기가 있었으면 proceed()는 원래 가려던 곳으로 go()하지 않고 앱의 '취소'처럼 폼을 떠난다
   * (blockBrowserNavigation).
   */
  onBlocked(proceed: () => void): void
}

/** 브라우저 이동 차단을 건다(null이면 해제). 폼이 마운트되는 동안만 건다 */
export function setNavigationBlocker(next: NavigationBlocker | null): void {
  blocker = next
}

/**
 * 브라우저가 가리키는 항목을 확정 항목과 맞춘다(popstate·hashchange·pageshow, 구독 시작).
 * 한 번의 이동에 popstate와 hashchange가 둘 다 올 수 있으므로, 이미 확정한 항목이면 아무것도 하지 않는다.
 *
 * @param arrival popstate로 불렸으면 참(브라우저가 기록 항목에 새로 도착했다). 되돌리는 중(restoring)·멈춤 중
 *   (holding)에 기억한 항목과 위치(해시·순번)가 같다는 것만으로는 같은 도착의 짝 이벤트인지, 해시·순번이 같은 다른
 *   항목에 새로 도착했는지 가릴 수 없어서 이벤트 종류를 받는다(모듈 머리말 '도착과 짝 이벤트'). hashchange·pageshow·
 *   구독 시작 때 맞추기는 거짓이고, 기억한 항목과 위치가 같으면 이미 처리한 도착으로 보고 넘긴다.
 */
function syncWithBrowser(arrival: boolean): void {
  let here = readBrowserEntry()
  const current = getConfirmed()

  if (holding !== null) {
    // 순번 없는 도착(멈춤 중 주소창에 주소를 입력한 경우 등)에는 멈춘 칸 기준으로 순번을 붙인다(stampArrivalAfter).
    // 붙인 결과가 확정 항목과 해시·순번이 같으면 확정 항목에 돌아온 것으로 본다(그 자리에 새로 쌓인 항목이다)
    const arrived = stampArrivalAfter(here, holding)
    here = arrived
    if (arrived.hash === current.hash && arrived.idx === current.idx) {
      // 확정 항목에 돌아왔다. 주소와 화면이 다시 같으므로 멈춤만 푼다(열린 확인에서 '나가기'를 고르면 멈춤의
      // proceed가 받아들이지 않고 폼을 떠난다. holdBrowserNavigation)
      holding = null
      return
    }
    // 멈춘 항목의 짝 이벤트(popstate 뒤에 따로 오는 hashchange 등). popstate는 위치가 같아도 새 도착이라 아래로 간다
    if (!arrival && arrived.hash === holding.hash && arrived.idx === holding.idx) return
    if (blocker !== null && blocker.shouldBlock()) {
      // 아직 막는 중: 기록은 움직이지 않고 기억한 항목만 바꿔 다시 묻는다
      holdBrowserNavigation(arrived, blocker)
      return
    }
    // 막지 않으면('나가기'·저장 뒤) 멈춤을 풀고 아래 일반 경로로 받아들인다
    holding = null
  }

  if (restoring !== null) {
    // 순번 없는 도착(되돌리는 중 주소창에 주소를 입력한 경우 등)에는 막은 도착 칸 기준으로 순번을 붙인다
    // (stampArrivalAfter). 되돌리는 동안 브라우저는 확정 항목이 아니라 막은 도착 칸에 있으므로 새 항목은 그 칸 바로
    // 뒤에 쌓인다. 확정 순번 + 1(ensureIdx)을 붙이면 막은 도착 칸이 확정 항목보다 앞에 있을 때(뒤로를 막은 경우) 순번이
    // 실제 위치보다 커진다(순번 틈). 순번 틈이 생기면 나중에 막은 이동을 되돌리는 go()가 기록 끝을 넘어 아무 데도
    // 가지 않고, 되돌리기가 끝나지 않아 '나가기'·저장 뒤 이동이 계속 미뤄진다(whenSettled)
    const fresh = here.idx === null
    const arrived = stampArrivalAfter(here, restoring)
    if (arrived.hash === current.hash && arrived.idx === current.idx) {
      // 되돌리기 끝. 그동안 미룬 앱 이동(proceed 포함)을 실행한다. 순번 없는 새 항목이 확정 항목 자리에 쌓여 붙인
      // 순번이 확정 항목과 같아진 경우(한 칸 뒤로를 막은 뒤 주소창에 폼 주소를 입력)도 주소와 화면이 같으므로 끝으로 본다.
      // 그 항목은 지워진 확정 항목과 같은 자리(바로 앞이 막은 도착 칸, 곧 원래 앞 항목)라 표시도 확정 항목 것을
      // 붙인다(같은 주소 다시 열기와 같다)
      if (fresh) window.history.replaceState(stateOf(current), '')
      setRestoring(null)
      for (const action of afterRestore.splice(0)) action()
      return
    }
    // 아직 막은 이동이 도착한 항목이다(같은 이동의 hashchange 등). 되돌리기 이벤트를 기다린다.
    // popstate는 위치가 같아도 새 도착이다(순번이 겹친 기록에서 되돌리기가 해시·순번이 같은 다른 항목에 닿은 경우).
    // 아래 규칙대로 다시 막거나(거리가 0이거나 한도를 넘으면 멈춤) 막지 않으면 받아들인다
    if (!arrival && arrived.hash === restoring.hash && arrived.idx === restoring.idx) return
    // 되돌리기가 확정 항목에 닿기 전에 다른 항목에 도착했다(되돌리기 전에 다시 누른 뒤로가기, 순번이 겹친 기록 등).
    // 폼이 아직 막는 중이면 받아들이지 않고 그 항목을 다시 막거나 멈춘다(받아들이면 확정 항목이 바뀌어 폼이 새로
    // 시작되고 초안과 열린 확인이 묻지 않고 사라진다)
    if (blocker !== null && blocker.shouldBlock()) {
      if (fresh && arrived.idx <= current.idx) {
        // 순번 없는 새 항목은 막은 도착 칸 바로 뒤에 쌓이며 그 뒤 기록(앞으로 항목)을 지운다. 붙인 순번이 확정 순번
        // 이하이면 확정 항목이 그 뒤에 있었으므로(뒤로를 막은 경우) 확정 항목은 기록에서 지워졌다. go()로 되돌리면
        // 기록 끝을 넘어 아무 데도 가지 않아 되돌리기가 끝나지 않으므로, 기록을 더 움직이지 않고 멈춘다
        holdBrowserNavigation(arrived, blocker)
        return
      }
      reblockBrowserNavigation(arrived, current, blocker)
      return
    }
    // 막지 않으면('나가기'를 이미 골랐거나 저장한 뒤) 도착한 곳을 받아들인다. 목적지에 맞게 화면이 새로 시작한다
    setRestoring(null)
    afterRestore.length = 0
    proceedTarget = null
    pendingBack = null
    confirmEntry(toEntry(arrived.hash, arrived.idx, arrived.state))
    return
  }

  const atConfirmed = here.hash === current.hash && here.idx === current.idx

  if (atConfirmed) {
    // 앱 뒤로 보정: 앱이 부른 history.back()(backOnce)이 확정 항목과 해시·순번이 같은 다른 항목에 닿았다(같은 주소
    // 다시 열기로 쌓인 중복 기록 등). 그대로 두면 화면이 폼에 남는데 폼은 이탈 확인을 이미 껐으므로('나가기'·저장 뒤)
    // 그 뒤 입력이 다음 이동 때 묻지 않고 사라진다. 그래서 그 항목을 앱이 가려던 목적지 주소로 바꾼다(표시 없음.
    // 그 항목 바로 앞이 목록·뷰어라는 보장이 없다). 주 스레드가 바쁘면 도착이 1초를 넘길 수 있으므로 시간은 보지 않는다.
    // popstate만 본다: hashchange·pageshow·구독 시작은 이동이 아니라 지금 위치를 다시 확인하는 것이다
    if (arrival && pendingBack !== null && pendingBack.fromIdx === current.idx) {
      const { fallback } = pendingBack
      pendingBack = null
      replaceEntry(fallback, {})
      return
    }
    // proceed() 보정: '나가기'로 부른 proceed()의 go()가 확정 항목과 해시·순번이 같은 다른 항목에 닿았다(순번이 겹친
    // 기록, go()를 부른 뒤 같은 주소 다시 열기로 기록이 바뀐 경우 등). 그대로 두면 이탈 확인이 꺼진 폼이 남아 그 뒤
    // 입력이 다음 이동 때 묻지 않고 사라진다. 그래서 앱의 '취소'처럼 폼을 떠난다(leaveFormNow). 원래 목적지
    // (proceedTarget)로 고쳐 쓰지 않는 까닭: 같은 폼 주소의 다른 항목이 목적지면 해시·순번이 그대로라 폼이 새로
    // 시작하지 않는다. popstate만 본다(위와 같다)
    if (arrival && proceedTarget !== null) {
      proceedTarget = null
      pendingBack = null
      const route = parseHash(current.hash)
      if (route.name === 'new' || route.name === 'edit') leaveFormNow(route)
    }
    return
  }

  if (here.idx === null && here.hash === current.hash) {
    // 같은 주소를 주소창에서 다시 연 경우 등: 같은 주소의 state 없는 새 항목이 쌓인다(앞으로 항목이 있었으면 지워진다).
    // 아래처럼 같은 순번을 붙이므로 같은 순번의 항목이 둘 생긴다(docs/release-checklist.md 10절 R3-3의 알려진 예외).
    // 헤드리스 Chromium에서 같은 주소로 가는 이동 18가지를 확인했다(실제 주소창 입력·다른 브라우저는 미검증). CDP
    // Page.navigate의 전환 종류 typed·link 등은 이렇게 새 항목을 쌓고, address_bar·auto_bookmark와 같은 주소 링크 누르기·
    // location.assign 등은 항목 수와 history.state를 그대로 둔 채 popstate만 보내(address_bar·auto_bookmark의 event.state는
    // null) history.state를 읽는 이 라우터에서는 이 분기에 오지 않는다. 현재 항목의 state만 지워지는 모양은 나오지
    // 않았다. 오면 같은 항목이므로 순번·표시를 다시 붙이는 것은 맞고, 그 대가는 blockBrowserNavigation에 적었다.
    // 같은 항목으로 보고 화면은 그대로 둔 채 순번·표시만 다시 붙인다. 새 항목으로 보고 되돌리면 엉뚱한 항목으로 간다.
    // 횟수를 센다: 새 항목이 쌓이면서 앞으로 항목이 지워졌을 수 있어, 그 전에 막은 이동의 proceed()가 go()로 원래
    // 목적지에 닿는다는 보장이 없다(blockBrowserNavigation)
    window.history.replaceState(stateOf(current), '')
    sameAddressReopens += 1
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
    // 새 차단의 시작이므로 다시 막은 횟수를 처음부터 센다
    reblockCount = 0
    blockBrowserNavigation(target, delta, blocker)
    return
  }
  acceptBrowserEntry(target)
}

/**
 * 브라우저가 지금 가리키는 항목의 순번. 없으면 replaceState로 붙인다(기존 state 필드 유지).
 * 순번이 없는 항목은 주소창 수정 등으로 확정 항목 바로 뒤에 새로 쌓인 항목이므로 확정 항목 순번 + 1이다.
 * 브라우저가 확정 항목에 있을 때(되돌리는 중·멈춤 중이 아닐 때)만 맞다. 그 밖에는 stampArrivalAfter를 쓴다.
 */
function ensureIdx(here: BrowserEntry): StampedEntry {
  if (here.idx !== null) return { ...here, idx: here.idx }
  const idx = getConfirmed().idx + 1
  const state = withIdx(here.state, idx)
  window.history.replaceState(state, '')
  return { hash: here.hash, idx, state }
}

/**
 * 브라우저가 확정 항목이 아닌 칸에 있을 때(멈춤 중의 멈춘 칸, 되돌리는 중의 막은 도착 칸) 도착한 순번 없는 항목의 순번.
 * 그때 순번 없는 항목은 확정 항목이 아니라 그 칸(last) 바로 뒤에 새로 쌓였다고 본다(주소창에 새 주소를 입력한 경우 등).
 * - 해시가 그 칸과 다르면 그 칸 순번 + 1
 * - 해시가 같으면(같은 주소 다시 열기) 그 칸과 같은 순번(일반 경로가 같은 주소를 같은 항목으로 보는 것과 같다)
 * 확정 순번 + 1(ensureIdx)을 붙이면 그 칸이 확정 항목보다 앞에 있을 때 순번이 실제 위치보다 커진다(순번 틈).
 * 순번 틈이 생기면 나중에 막은 이동을 되돌리는 go()가 기록 끝을 넘어 아무 데도 가지 않고, 되돌리기가 끝나지 않아
 * 앱 이동이 계속 미뤄진다(whenSettled).
 */
function arrivalIdxAfter(here: BrowserEntry, last: { hash: string; idx: number }): number {
  return here.hash === last.hash ? last.idx : last.idx + 1
}

/** 브라우저 항목에 순번이 없으면 arrivalIdxAfter로 붙인다(기존 state 필드 유지, 주소는 그대로) */
function stampArrivalAfter(here: BrowserEntry, last: { hash: string; idx: number }): StampedEntry {
  if (here.idx !== null) return { ...here, idx: here.idx }
  const idx = arrivalIdxAfter(here, last)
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
 * proceed()('나가기')는 막은 항목으로 같은 거리만큼 다시 간다. 다만 막은 뒤 같은 주소 다시 열기가 있었으면(확인 창을
 * 둔 채 주소창에서 지금 주소로 Enter) go()로 가지 않고 앱의 '취소'처럼 폼을 떠난다(leaveFormNow: 신규는 목록, 수정은
 * 그 곡 뷰어로). 다시 열기는 같은 주소의 새 항목을 쌓아 브라우저를 한 칸 옮기고 앞으로 항목을 지운다(syncWithBrowser).
 * 그러면 go()가 복제 항목(확정 항목과 해시·순번이 같다)에 닿거나 기록 끝을 넘어 아무 데도 가지 않아, 이탈 확인이 꺼진
 * 폼이 남고 그 뒤 입력이 묻지 않고 사라진다. 현재 항목의 state만 지우는 다시 열기도 같은 분기에서 세는데(헤드리스
 * Chromium에서는 나오지 않았다), 둘은 history.length로 가릴 수 없다(앞으로 항목 하나가 지워지고 하나가 쌓이면 길이가
 * 같다). 대가: 그런 다시 열기가 오면 그때도 목적지는 막은 항목이 아니라 목록·뷰어다.
 */
function blockBrowserNavigation(here: StampedEntry, delta: number, active: NavigationBlocker): void {
  const origin = getConfirmed()
  const reopensAtBlock = sameAddressReopens
  if (delta === 0) {
    // 같은 항목에서 주소만 바뀌었다. go(0)은 새로고침이므로 replaceState로 주소를 되돌린다
    window.history.replaceState(stateOf(origin), '', origin.hash)
  } else {
    setRestoring({ hash: here.hash, idx: here.idx })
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
      const route = parseHash(origin.hash)
      if (sameAddressReopens !== reopensAtBlock && (route.name === 'new' || route.name === 'edit')) {
        leaveFormNow(route)
        return
      }
      proceedTarget = { hash: here.hash, idx: here.idx }
      window.history.go(delta)
    })
  })
}

/**
 * 되돌리는 중 예상 밖 항목에 도착했고 폼이 아직 막는 중이다. 그 항목을 받아들이지 않고 다시 막는다.
 * - 확정 항목과의 거리(delta)만큼 다시 되돌리고 폼에 다시 알린다. 새 proceed는 이 가장 최근 도착 항목으로 간다
 *   (사용자가 두 번 눌렀으면 두 칸. 대화상자는 이미 열려 있고 폼은 가장 최근 proceed를 기억한다).
 * - 미룬 앱 이동(afterRestore)은 그대로 둔다. 확정 항목에 돌아오면 실행한다.
 * - 같은 순번·다른 주소(delta 0)는 순번이 겹친 다른 항목일 수 있다. 일반 차단처럼 replaceState로 주소를 고쳐 쓰면
 *   그 항목이 바뀌므로(그 replaceState는 그 항목이 확정 항목일 때만 맞다) 고쳐 쓰지 않고 멈춘다.
 * - 한도를 넘게 다시 막았으면 끝없이 오가지 않도록 멈춘다.
 * 도착 항목은 순번을 붙인 뒤 받는다(순번이 없었으면 막은 도착 칸 기준. syncWithBrowser의 stampArrivalAfter). 멈춘
 * 칸의 순번은 멈춤 중 앱 이동이 그 칸을 고쳐 쓸 때 쓴다(replaceHeldEntry).
 */
function reblockBrowserNavigation(here: StampedEntry, current: ConfirmedEntry, active: NavigationBlocker): void {
  setRestoring(null)
  proceedTarget = null
  pendingBack = null
  if (reblockCount >= MAX_REBLOCKS) {
    holdBrowserNavigation(here, active)
    return
  }
  const delta = here.idx - current.idx
  if (delta === 0) {
    holdBrowserNavigation(here, active)
    return
  }
  reblockCount += 1
  blockBrowserNavigation(here, delta, active)
}

/**
 * 멈춘다: 기록을 더 움직이지 않고(history.go 없음. 주소도 되돌리지 않는다) 확정 항목·화면·폼을 그대로 둔 채 폼에 묻는다.
 * 다시 막기로도 확정 항목에 돌아오지 못하는 예외 상황용이다(holding 참고). 도착 항목은 순번을 붙인 뒤 받는다.
 * 멈춤 중 폼을 떠나는 앱 이동(취소·나가기·저장 뒤)은 이 칸을 목적지로 고쳐 쓴다(replaceHeldEntry).
 * 받은 proceed()('나가기')는 실행될 때 브라우저가 가리키는 항목에 따라 다르게 한다.
 * - 확정 항목이 아닌 항목(멈출 때 도착한 항목이나 그 뒤 옮겨 간 항목): 그 항목을 받아들여 주소와 화면을 맞춘다(그 항목이
 *   확정 항목과 몇 칸 떨어졌는지 순번으로는 믿을 수 없어 go()로 가지 않는다).
 * - 확정 항목(멈춘 뒤 사용자가 폼 항목으로 돌아와 멈춤이 풀렸다): 그 항목을 받아들이면 확정 항목의 해시·순번이 그대로라
 *   폼이 새로 시작하지 않고 초안과 함께 남는데, '나가기'는 proceed 전에 이탈 확인을 껐으므로(useLeaveGuard) 그 뒤 입력이
 *   다음 이동 때 묻지 않고 사라진다. 그래서 받아들이지 않고 앱의 '취소'처럼 폼을 떠난다(leaveFormNow: 신규는 목록, 수정은
 *   원래 뷰어로). 확정 항목이 폼 경로가 아니면 받아들인다.
 */
function holdBrowserNavigation(here: StampedEntry, active: NavigationBlocker): void {
  setRestoring(null)
  proceedTarget = null
  pendingBack = null
  // 되돌리기를 그만두므로 확정 항목에 돌아오면 하려던 앱 이동은 버린다(막지 않는 동안의 도착과 같다).
  // 멈춤 중에 새로 부른 앱 이동은 whenSettled가 바로 한다
  afterRestore.length = 0
  holding = { hash: here.hash, idx: here.idx }
  const origin = getConfirmed()
  let used = false
  active.onBlocked(() => {
    if (used) return
    used = true
    whenSettled(() => {
      // 그사이 다른 이동이 확정됐으면(저장 후 이동 등) 오래된 요청이므로 무시한다
      if (getConfirmed() !== origin) return
      const now = readBrowserEntry()
      if (now.hash === origin.hash && now.idx === origin.idx) {
        const route = parseHash(origin.hash)
        if (route.name === 'new' || route.name === 'edit') {
          leaveFormNow(route)
          return
        }
      }
      acceptBrowserEntry(now)
    })
  })
}

/**
 * 되돌리는 중 문서를 떠나는 이동이 시작됐다(beforeunload. 되돌리는 동안만 듣는다. syncUnloadListener).
 * 헤드리스 Chromium에서 주 스레드가 바쁜 동안 뒤로를 두 번 누르고 둘째가 앱 앞의 다른 문서(about:blank)일 때, 첫째 도착을
 * 막으며 부른 history.go(1)이 끝내 도착하지 않았다(이벤트 순서: 첫째 도착 popstate → go(1) 호출 → beforeunload →
 * hashchange. 다른 브라우저·실제 기기는 미검증). 그러면 되돌리기가 끝나지 않아 '나가기'·저장 뒤 이동이 계속 미뤄지고
 * (whenSettled), '나가기'는 이미 이탈 확인을 껐으므로 폼이 남아 그 뒤 입력이 묻지 않고 사라진다.
 * 그래서 이때 되돌리기를 그만두고 멈춘다(holdBrowserNavigation: 기록을 더 움직이지 않고 폼에 다시 묻는다. 그 뒤 '나가기'는
 * 브라우저가 가리키는 항목을 받아들이고, 저장·취소는 그 칸을 목적지로 고쳐 쓴다). 문서를 떠나는 이동은 그대로 두고
 * (preventDefault 없음) 확인 창은 폼의 이탈 확인 리스너가 띄운다(useLeaveGuard). 사용자가 그 창에서 남기를 고른 뒤
 * 미뤄진 go()가 확정 항목에 도착하면 멈춤이 풀린다(syncWithBrowser).
 * 막지 않는 동안이면('나가기'·저장 뒤) 막지 않는 도착과 같게 지금 항목을 받아들인다(미룬 앱 이동은 버린다).
 * 브라우저가 이미 확정 항목에 있으면(그 도착을 아직 처리하지 않은 사이) 아무것도 하지 않는다. 그 도착의 popstate가
 * 되돌리기를 끝내고 미룬 앱 이동('나가기'의 proceed 등)을 실행한다. 여기서 받아들이면 그 이동을 버려 이탈 확인이 꺼진
 * 폼이 남고, 멈추면 이미 돌아온 폼에 다시 묻는다. 순번 없는 항목의 순번도 여기서 쓰지 않는다(그 도착을 처리할 때
 * 확정 항목의 표시와 함께 붙인다. syncWithBrowser). 이 사이가 실제 브라우저에서 생기는지는 미검증이다(jsdom에서는
 * 주소를 바꾼 뒤 이벤트를 보내기 전에 beforeunload를 보내 만든다).
 */
function handleUnloadWhileRestoring(): void {
  if (restoring === null) return
  const raw = readBrowserEntry()
  const current = getConfirmed()
  if (raw.hash === current.hash && (raw.idx ?? arrivalIdxAfter(raw, restoring)) === current.idx) return
  const here = stampArrivalAfter(raw, restoring)
  if (blocker !== null && blocker.shouldBlock()) {
    holdBrowserNavigation(here, blocker)
    return
  }
  setRestoring(null)
  afterRestore.length = 0
  proceedTarget = null
  pendingBack = null
  confirmEntry(toEntry(here.hash, here.idx, here.state))
}

/** popstate·hashchange. popstate만 새 도착으로 넘긴다(모듈 머리말 '도착과 짝 이벤트') */
function handleHistoryEvent(event: Event): void {
  syncWithBrowser(event.type === 'popstate')
}

/**
 * bfcache에서 복원되면 그 전에 남은 뒤로가기 대기를 풀고 주소를 다시 맞춘다.
 * 지금 위치를 다시 확인하는 것이라 새 도착으로 보지 않는다(되돌리는 중·멈춤 중이면 기억한 항목과 같은지 비교한다)
 */
function handlePageShow(event: PageTransitionEvent): void {
  if (event.persisted) pendingBack = null
  syncWithBrowser(false)
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (listeners.size === 1) {
    window.addEventListener('popstate', handleHistoryEvent)
    window.addEventListener('hashchange', handleHistoryEvent)
    window.addEventListener('pageshow', handlePageShow)
    // 첫 렌더링과 구독 사이에 주소가 바뀌었으면 지금 맞춘다(이벤트가 아니므로 새 도착으로 보지 않는다)
    syncWithBrowser(false)
    syncUnloadListener()
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      window.removeEventListener('popstate', handleHistoryEvent)
      window.removeEventListener('hashchange', handleHistoryEvent)
      window.removeEventListener('pageshow', handlePageShow)
      syncUnloadListener()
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
 * - 되돌리는 중 다른 항목에 또 도착해도(주 스레드가 바쁜 동안 두 번 누른 뒤로가기 등) 폼이 막는 동안은 확정 항목을
 *   바꾸지 않으므로(다시 막기·멈춤) 그대로다.
 * - 같은 해시의 state 없는 항목(같은 주소 다시 열기 등)은 확정 항목의 순번·표시를 다시 붙일 뿐이므로 그대로다
 *   (그런 항목이 새로 쌓인 경우는 docs/release-checklist.md 10절 R3-3의 알려진 예외).
 * - 앱 이동: 항목을 쌓으면(pushState) 1 늘고, 현재 항목의 주소만 바꾸면(replaceState) 그대로다. 멈춤 중 폼을 떠나는
 *   이동은 브라우저가 가리키는 멈춘 칸을 목적지로 고쳐 쓰므로 그 칸의 순번이 된다(replaceHeldEntry).
 * - 앱이 부른 뒤로가 확정 항목과 해시·순번이 같은 항목에 닿아 목적지 주소로 바꾸면(앱 뒤로 보정) 그대로다.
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

/**
 * 브라우저가 지금 가리키는 항목의 주소를 바꾸고 그 항목을 확정 순번으로 확정한다(히스토리 길이 그대로).
 * 확정 순번을 쓰므로 브라우저가 확정 항목에 있을 때(또는 확정 항목과 순번이 같은 항목에 있을 때. 앱 뒤로 보정)만
 * 부른다. 멈춤 중에는 브라우저가 멈춘 칸에 있어 그 칸에 확정 순번을 쓰게 되므로, 폼을 떠나는 이동은 먼저
 * replaceHeldEntry를 거친다.
 */
function replaceEntry(hash: string, flags: EntryFlags): void {
  const state: AppHistoryState = { idx: getConfirmed().idx, ...flags }
  window.history.replaceState(state, '', hash)
  confirmEntry(toEntry(window.location.hash, state.idx, state))
}

/**
 * 멈춤 중 폼을 떠나는 앱 이동(취소·나가기·저장 뒤). 멈춤 중이고 브라우저가 확정 항목(폼)이 아니라 멈춘 칸에 있으면
 * history.back()을 부르지 않고 그 칸을 목적지 주소로 바꿔 확정한다(멈춤이 풀린다).
 * - 순번은 그 칸 자신의 순번이다(순번이 없으면 arrivalIdxAfter). 확정 항목(폼)의 순번을 쓰면 그 칸의 순번이 실제
 *   위치와 어긋나(순번 틈이나 폼과 같은 순번) 다음 되돌리기가 기록 끝을 넘거나 엉뚱한 항목에 닿는다.
 * - fromList·fromViewer 표시는 붙이지 않는다. 그 칸 바로 앞 항목이 목록·뷰어라는 보장이 없다.
 * - 멈춘 칸에서 history.back()을 부르면 폼이 아니라 그 칸의 바로 앞 항목에 닿아 목적지가 틀린다.
 * 대가: 그 칸의 원래 주소는 기록에서 목적지로 바뀐다. 폼 등 다른 항목은 그대로 남아, 나중에 거기 도착하면 그 항목의
 * 새 폼으로 시작한다. 폼 항목의 fromList(바로 앞이 목록)는 그 칸이 바뀌면 맞지 않을 수 있다. 그때 그 폼에 다시 와서
 * 취소하면 목록 대신 그 칸의 새 주소(예: 새 곡 뷰어)에 닿는다.
 * @returns 이렇게 처리했으면 true. 멈춤 중이 아니거나 브라우저가 이미 확정 항목에 있으면 false(호출하는 쪽이 원래
 *   길로 간다)
 */
function replaceHeldEntry(destination: string): boolean {
  if (holding === null) return false
  const here = readBrowserEntry()
  const current = getConfirmed()
  if (here.hash === current.hash && here.idx === current.idx) return false
  const state: AppHistoryState = { idx: here.idx ?? arrivalIdxAfter(here, holding) }
  window.history.replaceState(state, '', destination)
  confirmEntry(toEntry(window.location.hash, state.idx, state))
  return true
}

/**
 * 바로 앞 항목으로 돌아간다. 이동 이벤트가 올 때까지(최대 1초) 다시 부르면 무시한다.
 * @param fallback 닿은 항목이 확정 항목과 해시·순번이 같으면(같은 주소 다시 열기로 쌓인 중복 기록 등) 그 항목을 바꿀
 *   목적지 주소(syncWithBrowser의 앱 뒤로 보정). 원래 가려던 화면과 같은 곳을 넘긴다(목록·그 곡 뷰어)
 */
function backOnce(fallback: string): void {
  const now = performance.now()
  if (pendingBack !== null && now - pendingBack.at < PENDING_BACK_TIMEOUT_MS) return
  pendingBack = { at: now, fromIdx: getConfirmed().idx, fallback }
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
 * - 목록에서 연 항목이면 history.back()으로 돌아가 히스토리를 더 쌓지 않는다(바로 앞 항목이 목록이다). 닿은 항목이
 *   이 뷰어와 해시·순번이 같으면(같은 주소를 두 번 열어 쌓인 중복 기록 등) 그 항목을 목록 주소로 바꾼다(앱 뒤로 보정).
 * - 주소로 바로 들어온 경우 등 바로 앞 항목이 이 앱의 목록이 아니면, 현재 항목을 목록 주소로 바꾼다.
 */
export function goBackToList(): void {
  whenSettled(() => {
    if (getConfirmed().fromList) {
      backOnce(LIST_HASH)
      return
    }
    replaceEntry(LIST_HASH, {})
  })
}

/**
 * 저장하지 않고 폼을 떠난다(취소·앱 뒤로가기, 이탈 확인 뒤). 이탈 확인은 호출하는 쪽(useLeaveGuard)이 먼저 한다.
 * 목적지와 길은 leaveFormNow를 따른다.
 */
export function leaveForm(route: FormRoute): void {
  whenSettled(() => {
    if (!isCurrentForm(route)) return
    leaveFormNow(route)
  })
}

/**
 * leaveForm의 이동 부분. 확정 항목이 이 폼이고 되돌리는 중이 아닐 때 부른다. 멈춤의 proceed가 확정 항목(폼)에 돌아온
 * 뒤 불렸을 때도 같은 길로 떠나려고 따로 둔다(holdBrowserNavigation).
 * 목적지: 신규는 목록, 수정은 그 곡의 뷰어.
 * - 멈춤 중이고 브라우저가 멈춘 칸에 있으면 그 칸을 목적지 주소로 바꾼다(replaceHeldEntry. history.back() 없음).
 * - 목록에서 연 신규 폼·뷰어에서 연 수정 폼이면 history.back()으로 돌아간다. 닿은 항목이 폼과 해시·순번이 같으면
 *   그 항목을 목적지 주소로 바꾼다(앱 뒤로 보정).
 * - 아니면(주소로 바로 열기 등) 현재 항목을 목적지 주소로 바꾼다.
 */
function leaveFormNow(route: FormRoute): void {
  const destination = route.name === 'new' ? LIST_HASH : songHash(route.songId)
  if (replaceHeldEntry(destination)) return
  const { fromList, fromViewer } = getConfirmed()
  if (route.name === 'new' ? fromList : fromViewer) backOnce(destination)
  else replaceEntry(destination, {})
}

/**
 * 신규 저장 성공 뒤 새 곡의 뷰어로 간다.
 * - 현재 폼 항목을 replaceState로 뷰어 주소로 바꾸므로(fromList 표시 유지) 뷰어에서 뒤로가면 방금 제출한 폼이 아니라
 *   폼 이전 화면(목록)으로 간다.
 * - 멈춤 중이고 브라우저가 멈춘 칸에 있으면 폼 항목이 아니라 그 칸을 뷰어 주소로 바꾼다(replaceHeldEntry. 표시 없음).
 *   폼 항목은 기록에 남는다.
 */
export function finishNewSave(songId: string): void {
  whenSettled(() => {
    if (!isCurrentForm({ name: 'new' })) return
    const destination = songHash(songId)
    if (replaceHeldEntry(destination)) return
    replaceEntry(destination, getConfirmed().fromList ? { fromList: true } : {})
  })
}

/**
 * 수정 저장 성공 뒤 그 곡의 뷰어로 돌아간다.
 * - 멈춤 중이고 브라우저가 멈춘 칸에 있으면 그 칸을 뷰어 주소로 바꾼다(replaceHeldEntry. history.back() 없음).
 * - 뷰어에서 열었으면 history.back()으로 원래 뷰어 항목에 돌아간다(뒤로가기로 방금 제출한 폼에 다시 들어가지 않는다).
 *   닿은 항목이 폼과 해시·순번이 같으면 그 항목을 뷰어 주소로 바꾼다(앱 뒤로 보정).
 * - 아니면(주소로 바로 열기 등) 현재 폼 항목을 뷰어 주소로 바꾼다.
 */
export function finishEditSave(songId: string): void {
  whenSettled(() => {
    if (!isCurrentForm({ name: 'edit', songId })) return
    const destination = songHash(songId)
    if (replaceHeldEntry(destination)) return
    if (getConfirmed().fromViewer) backOnce(destination)
    else replaceEntry(destination, {})
  })
}
