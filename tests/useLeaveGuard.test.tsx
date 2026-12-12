/**
 * 이탈 확인 대화상자의 '나가기'(src/useLeaveGuard.ts의 handleLeave) 테스트 (vitest + jsdom).
 *
 * '나가기'는 떠나는 이동을 시작하기 전에 disarm()으로 그 폼의 이탈 확인을 끈다. 떠나는 이동(앱 버튼은 leaveForm이 부르는
 * history.back(), 브라우저 이동은 라우터의 proceed가 부르는 history.go())은 비동기라, 도착할 때까지 같은 폼이 화면에
 * 남는다. 그동안 이탈 확인이 켜져 있으면 다음 일이 생긴다(handleLeave의 disarm() 호출을 지운 사본에서 이 파일로 확인했다).
 * - 새로고침·탭 닫기의 beforeunload를 막는다(처리기가 preventDefault를 부른다. 앱이 브라우저 기본 확인을 띄우는 방법이다).
 *   사용자는 이미 '나가기'를 골랐다.
 * - 앱이 부른 뒤로가기가 1초(router.ts의 PENDING_BACK_TIMEOUT_MS) 넘게 걸려 도착하면 라우터는 그 이동을 앱의 뒤로가기로
 *   치지 않고 폼의 이탈 차단에 묻는다. 확인이 켜져 있으면 대화상자가 다시 열리고 폼에 머문다.
 * - 그사이 사용자가 한 다른 브라우저 이동(기록 목록에서 항목 고르기 등)도 다시 막고 묻는다.
 * 이 파일을 더하기 전에는 그 disarm() 한 줄을 지워도 tests/의 다른 단위 시험이 모두 통과했다(그래서 이 파일이 따로 고정한다).
 *
 * 방법
 * - App 전체를 실제 라우터·저장소와 함께 마운트한다. 라우터는 App이 구독할 때만 브라우저 이동을 처리하기 때문이다.
 * - 도착 시점은 기다려서 정하지 않는다. '나가기'가 부르는 이동 하나만 붙잡아 두었다가(History.prototype.back 또는 go의
 *   첫 호출만 가로챔) 확인할 것을 다 본 뒤 실행하거나 버린다. 1초 넘게 늦은 도착은 performance.now를 LATE_ARRIVAL_MS만큼
 *   앞당겨 만든다(상황을 만드는 값이다).
 * - beforeunload는 두 시점에 보낸다.
 *   (가) '나가기' click과 같은 작업 안, React가 다시 그리기 전: 리스너가 아직 붙어 있으므로 처리기가 disarm()이 바로 바꾼
 *   ref(disarmedRef)를 읽어야 막지 않는다. disarm()이 ref를 바로 바꾼다는 설계를 고정하는 시점이다((나)만 보면 처리기가
 *   ref를 보지 않는 변이를 놓쳤다).
 *   (나) 다시 그린 뒤, 이동이 도착하기 전: 막지 않아야 하고 리스너도 떼어져 있어야 한다. useLeaveGuard는 변경이 있고 확인이
 *   켜진 동안만 리스너를 둔다(그 파일 주석의 이유: 리스너가 있으면 일부 브라우저가 bfcache를 쓰지 않는다).
 * - 브라우저 뒤로가기·기록 목록 이동은 history.back()·go()로 보낸다(jsdom에서도 비동기이고 popstate가 온다). 실제 브라우저의
 *   이동 순서·시간은 jsdom이 흉내 내지 못한다(이 파일의 결과는 Chromium에서 확인한 것이 아니다).
 *
 * 기록에는 목록 앞에 표지 항목('#/sentinel')을 둔다. 앱이 한 칸 더 뒤로 가면 표지에 도착해 주소로 드러난다.
 * 고정 데이터는 이 파일 안에서만 쓴다(앱 코드에는 시험용 훅이 없다). jsdom에 없는 <dialog>.showModal·close와
 * scrollIntoView는 최소 동작으로 채운다(tests/appIntegration.test.tsx와 같다).
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Song } from '../src/types/song.ts'

type AppModule = typeof import('../src/App.tsx')

const SONGS_KEY = 'karaoke.songs.v1'
const SENTINEL_HASH = '#/sentinel'

/**
 * 앱이 부른 뒤로가기가 늦게 도착한 정도(ms). router.ts는 history.back()을 부른 뒤 1000ms(PENDING_BACK_TIMEOUT_MS, 내보내지
 * 않는 값) 안에 도착한 한 칸 뒤 이동만 앱의 뒤로가기로 본다. 그보다 늦은 도착을 만들려고 performance.now를 이만큼 앞당긴다
 */
const LATE_ARRIVAL_MS = 1500

/** tests/appIntegration.test.tsx와 같은 네 곡. 이 파일은 곡 D(새벽길)만 열고, 나머지는 목록을 채운다 */
function qaSong(id: string, title: string, isFavorite: boolean, updatedAt: number): Song {
  return { id, title, artist: '', lyrics: `${title} 가사\n반딧불`, isFavorite, createdAt: 10, updatedAt }
}
const QA_SONGS = [
  qaSong('A', '유리별', true, 100),
  qaSong('B', 'Glass Moon', false, 400),
  qaSong('C', '종이별', true, 300),
  qaSong('D', '새벽길', false, 200),
]

/** 폼에 입력하는 초안(이탈 확인이 지키는 값) */
const DRAFT_TITLE = '나가기 전에 쓰던 제목'

let App: AppModule['default']
let root: Root | null = null
let container: HTMLElement | null = null

const originalShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal')
const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close')
const originalScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open')
  }
  Element.prototype.scrollIntoView = function scrollIntoView() {}
})

afterAll(() => {
  for (const [target, key, descriptor] of [
    [HTMLDialogElement.prototype, 'showModal', originalShowModal],
    [HTMLDialogElement.prototype, 'close', originalClose],
    [Element.prototype, 'scrollIntoView', originalScrollIntoView],
  ] as const) {
    if (descriptor) Object.defineProperty(target, key, descriptor)
    else delete (target as unknown as Record<string, unknown>)[key]
  }
})

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  localStorage.clear()
})

afterEach(async () => {
  const mounted = root
  if (mounted) {
    await act(async () => {
      mounted.unmount()
    })
  }
  root = null
  container?.remove()
  container = null
  // 붙잡아 둔 이동은 실행하지 않고 버린다(가로채기도 여기서 풀린다)
  vi.restoreAllMocks()
  localStorage.clear()
  await settle()
  vi.unstubAllGlobals()
})

// ---------------------------------------------------------------------------
// 도우미
// ---------------------------------------------------------------------------

/** jsdom의 남은 작업(history.back·go 이동, 되돌리기, 이벤트)을 처리한다 */
async function settle(ticks = 12): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i += 1) await new Promise<void>((resolve) => setImmediate(resolve))
  })
}

/**
 * 목록 주소에서 App을 연다. 목록 앞에 표지 항목을 쌓고, 목록 항목은 첫 로드처럼 state 없이 둔다(라우터가 순번 0을 붙인다).
 * 라우터 모듈 상태를 새로 시작하려고 모듈을 다시 불러온다
 */
async function mountApp(): Promise<void> {
  localStorage.setItem(SONGS_KEY, JSON.stringify({ initialized: true, songs: QA_SONGS }))
  window.history.pushState({ sentinel: true }, '', SENTINEL_HASH)
  window.history.pushState(null, '', '#/')
  vi.resetModules()
  App = (await import('../src/App.tsx')).default
  const host = document.createElement('div')
  document.body.append(host)
  container = host
  const created = createRoot(host)
  root = created
  await act(async () => {
    created.render(createElement(App))
  })
}

function scope(): HTMLElement {
  if (!container) throw new Error('mountApp() 먼저')
  return container
}

/** 접근 가능한 이름(aria-label 또는 글자)이 정확히 같은 버튼(대화상자 포함, 문서 전체에서 하나) */
function button(name: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll('button')).filter(
    (el) => (el.getAttribute('aria-label') ?? el.textContent?.trim()) === name,
  )
  expect(found, `버튼 '${name}'`).toHaveLength(1)
  return found[0]
}

function card(id: string): HTMLAnchorElement {
  const found = Array.from(scope().querySelectorAll<HTMLAnchorElement>('a[data-song-id]')).find(
    (el) => el.dataset.songId === id,
  )
  if (!found) throw new Error(`카드 ${id} 없음`)
  return found
}

function openDialog(): HTMLDialogElement | null {
  return document.querySelector('dialog[open]')
}

/** 지금 화면: 목록·뷰어(곡 제목)·폼(제목 칸 값) 중 하나 */
function screenNow(): string {
  if (scope().querySelector('main[aria-label="가사"]') !== null) {
    return `뷰어:${scope().querySelector('header h1')?.textContent ?? ''}`
  }
  const titleLabel = Array.from(scope().querySelectorAll('label')).find((el) => el.textContent === '곡 제목')
  const titleInput = titleLabel?.control
  if (titleInput instanceof HTMLInputElement) return `폼:${titleInput.value}`
  if (scope().querySelector('h1')?.textContent === '노래방 가사') return '목록'
  return '알 수 없음'
}

/** 브라우저 기록 위치: 주소와 그 항목의 순번 */
function historyNow(): { hash: string; idx: unknown } {
  const state: unknown = window.history.state
  return {
    hash: window.location.hash,
    idx: typeof state === 'object' && state !== null && 'idx' in state ? state.idx : undefined,
  }
}

/**
 * 포인터 click 하나를 보낸다(첫 click이라 detail 1). 실제 마우스처럼 먼저 포커스를 준다.
 * 연속 click 가드(useGhostClickGuard)는 detail 1 click을 언제나 전달한다
 */
async function press(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.focus()
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, button: 0 }))
  })
}

/** 실제 입력처럼 값을 넣는다(React가 보는 input 이벤트) */
async function type(label: string, value: string): Promise<void> {
  const labelEl = Array.from(scope().querySelectorAll('label')).find((el) => el.textContent === label)
  const el = labelEl?.control
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) throw new Error(`입력 '${label}' 없음`)
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  if (!setter) throw new Error('value setter 없음')
  await act(async () => {
    setter.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

/** 새로고침·탭 닫기 때 브라우저 기본 확인을 띄우는지(beforeunload를 막는지) */
function unloadPrevented(): boolean {
  const unload = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(unload)
  return unload.defaultPrevented
}

/**
 * window의 beforeunload 리스너 등록·해제를 지켜본다(호출은 그대로 통과시킨다). 돌려준 함수는 지금 붙어 있는 리스너 수를 준다.
 * 폼이 리스너를 붙이기 전(App을 마운트하기 전)에 부른다
 */
function watchBeforeUnloadListeners(): () => number {
  const active = new Set<unknown>()
  const realAdd = window.addEventListener
  const realRemove = window.removeEventListener
  vi.spyOn(window, 'addEventListener').mockImplementation(function addEventListener(
    this: Window,
    ...args: Parameters<Window['addEventListener']>
  ) {
    if (args[0] === 'beforeunload') active.add(args[1])
    realAdd.apply(this, args)
  })
  vi.spyOn(window, 'removeEventListener').mockImplementation(function removeEventListener(
    this: Window,
    ...args: Parameters<Window['removeEventListener']>
  ) {
    if (args[0] === 'beforeunload') active.delete(args[1])
    realRemove.apply(this, args)
  })
  return () => active.size
}

/** 목록 → 곡 D → 곡 수정(뷰어에서 연 수정 폼, 순번 2) → 제목에 초안 */
async function openEditDraft(): Promise<void> {
  await mountApp()
  await press(card('D'))
  await press(button('곡 수정'))
  await type('곡 제목', DRAFT_TITLE)
  expect(historyNow()).toEqual({ hash: '#/edit/D', idx: 2 })
}

/** 목록 → 곡 추가(목록에서 연 신규 폼, 순번 1) → 제목에 초안 */
async function openNewDraft(): Promise<void> {
  await mountApp()
  await press(button('곡 추가'))
  await type('곡 제목', DRAFT_TITLE)
  expect(historyNow()).toEqual({ hash: '#/new', idx: 1 })
}

/**
 * 이제부터 처음 불리는 History.prototype의 이동 메서드(back 또는 go) 하나만 붙잡아 두고, 그 뒤의 호출은 그대로 실행한다.
 * release()는 붙잡은 이동을 실행한다. 실행하지 않으면 afterEach에서 버려진다
 */
function holdNextNavigation(method: 'back' | 'go') {
  const held: (() => void)[] = []
  /** 이 메서드가 불린 인자 목록(붙잡은 호출 포함) */
  const calls: unknown[][] = []
  if (method === 'back') {
    const realBack = History.prototype.back
    vi.spyOn(History.prototype, 'back').mockImplementation(function back(this: History) {
      calls.push([])
      if (calls.length === 1) held.push(() => realBack.call(this))
      else realBack.call(this)
    })
  } else {
    const realGo = History.prototype.go
    vi.spyOn(History.prototype, 'go').mockImplementation(function go(this: History, delta?: number) {
      calls.push([delta])
      if (calls.length === 1) held.push(() => realGo.call(this, delta))
      else realGo.call(this, delta)
    })
  }
  return {
    /** 붙잡아 두고 아직 실행하지 않은 이동 수 */
    heldCount: () => held.length,
    calls: () => calls,
    release: async () => {
      await act(async () => {
        for (const run of held.splice(0)) run()
      })
      await settle()
    },
  }
}

/**
 * 대화상자를 여는 두 길과, 그 대화상자에서 '나가기'를 고르면 떠나는 이동이 부르는 메서드.
 * - 브라우저 뒤로가기: 라우터가 막아 주소를 되돌리고 대화상자를 연다. '나가기'는 proceed()로 history.go(-1)을 부른다.
 * - 앱 버튼(취소): 대화상자를 연다. '나가기'는 onLeave(leaveForm)로 history.back()을 부른다(뷰어에서 연 수정 폼).
 */
const DIALOG_SOURCES = [
  {
    source: '브라우저 뒤로가기',
    leaveMethod: 'go' as const,
    leaveCall: [-1],
    open: async () => {
      window.history.back()
      await settle()
    },
  },
  {
    source: '앱 버튼(취소)',
    leaveMethod: 'back' as const,
    leaveCall: [],
    open: async () => {
      await press(button('취소'))
    },
  },
]

// ---------------------------------------------------------------------------
// 시험
// ---------------------------------------------------------------------------

describe("이탈 확인 '나가기': 떠나는 이동이 도착하기 전에도 그 폼은 다시 묻지 않는다(handleLeave의 disarm)", () => {
  it.each(DIALOG_SOURCES)(
    '$source → 대화상자 → 나가기: 같은 작업 안·다시 그린 뒤 모두 beforeunload를 막지 않고 리스너를 뗀다. 이동이 도착하면 원래 뷰어',
    async ({ leaveMethod, leaveCall, open }) => {
      const beforeUnloadListeners = watchBeforeUnloadListeners()
      await openEditDraft()
      // 전제: 나가기 전에는 초안을 지킨다(리스너 하나가 새로고침·탭 닫기를 막는다)
      expect(beforeUnloadListeners()).toBe(1)
      expect(unloadPrevented()).toBe(true)

      await open()
      expect(openDialog()).not.toBeNull()
      expect(historyNow()).toEqual({ hash: '#/edit/D', idx: 2 })

      const leave = holdNextNavigation(leaveMethod)
      // (가) '나가기' click과 같은 작업 안, React가 다시 그리기 전에 온 beforeunload
      const sameTask = new Event('beforeunload', { cancelable: true })
      await act(async () => {
        const leaveButton = button('나가기')
        leaveButton.focus()
        leaveButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, button: 0 }))
        window.dispatchEvent(sameTask)
      })
      // (나) 다시 그린 뒤, 떠나는 이동이 아직 도착하지 않은 동안(같은 폼이 초안과 함께 화면에 있다)
      expect({
        leaveCalls: leave.calls(),
        held: leave.heldCount(),
        dialogOpen: openDialog() !== null,
        screen: screenNow(),
        history: historyNow(),
        sameTaskUnloadPrevented: sameTask.defaultPrevented,
        unloadPrevented: unloadPrevented(),
        beforeUnloadListeners: beforeUnloadListeners(),
      }).toEqual({
        leaveCalls: [leaveCall],
        held: 1,
        dialogOpen: false,
        screen: `폼:${DRAFT_TITLE}`,
        history: { hash: '#/edit/D', idx: 2 },
        sameTaskUnloadPrevented: false,
        unloadPrevented: false,
        beforeUnloadListeners: 0,
      })

      // 붙잡아 둔 이동을 실행한다(시계를 옮기지 않으므로 앱의 뒤로가기는 1초 안 도착으로 친다). 다시 묻지 않고 원래 뷰어
      // 항목(순번 1)에 간다
      await leave.release()
      expect({
        dialogOpen: openDialog() !== null,
        screen: screenNow(),
        history: historyNow(),
        unloadPrevented: unloadPrevented(),
      }).toEqual({
        dialogOpen: false,
        screen: '뷰어:새벽길',
        history: { hash: '#/song/D', idx: 1 },
        unloadPrevented: false,
      })
    },
  )

  it.each([
    { form: '목록에서 연 신규 폼', openDraft: openNewDraft, destination: { screen: '목록', history: { hash: '#/', idx: 0 } } },
    {
      form: '뷰어에서 연 수정 폼',
      openDraft: openEditDraft,
      destination: { screen: '뷰어:새벽길', history: { hash: '#/song/D', idx: 1 } },
    },
  ])(
    '$form: 취소 → 나가기 뒤 앱이 부른 뒤로가기가 1초 넘게 늦게 도착해도 다시 묻지 않고 목적지로 간다(한 칸만)',
    async ({ openDraft, destination }) => {
      await openDraft()
      const leave = holdNextNavigation('back')
      await press(button('취소'))
      expect(openDialog()).not.toBeNull()
      await press(button('나가기'))
      expect({ held: leave.heldCount(), dialogOpen: openDialog() !== null, screen: screenNow() }).toEqual({
        held: 1,
        dialogOpen: false,
        screen: `폼:${DRAFT_TITLE}`,
      })

      // 앱이 history.back()을 부른 뒤 LATE_ARRIVAL_MS가 지나서야 그 이동이 도착한다
      const now = performance.now.bind(performance)
      vi.spyOn(performance, 'now').mockImplementation(() => now() + LATE_ARRIVAL_MS)
      await leave.release()

      expect({
        backCalls: leave.calls().length,
        dialogOpen: openDialog() !== null,
        screen: screenNow(),
        history: historyNow(),
      }).toEqual({
        backCalls: 1,
        dialogOpen: false,
        ...destination,
      })
    },
  )

  it.each(DIALOG_SOURCES)(
    '$source → 대화상자 → 나가기 뒤, 떠나는 이동보다 먼저 온 다른 브라우저 이동(기록 목록에서 두 항목 전의 목록 고르기)을 막지 않는다',
    async ({ leaveMethod, open }) => {
      await openEditDraft()
      await open()
      expect(openDialog()).not.toBeNull()
      const leave = holdNextNavigation(leaveMethod)
      await press(button('나가기'))
      expect({ held: leave.heldCount(), screen: screenNow(), history: historyNow() }).toEqual({
        held: 1,
        screen: `폼:${DRAFT_TITLE}`,
        history: { hash: '#/edit/D', idx: 2 },
      })

      // 같은 폼이 아직 화면에 있을 때 사용자가 기록 목록에서 두 항목 전의 목록을 고른다(history.go(-2)). '나가기'가 부른
      // 이동(proceed·앱의 뒤로가기)이 아니므로 라우터는 폼의 이탈 차단에 묻는다. 붙잡아 둔 떠나는 이동은 실행하지 않는다
      // (이 시험은 먼저 온 이 이동만 본다)
      window.history.go(-2)
      await settle()

      expect({
        dialogOpen: openDialog() !== null,
        screen: screenNow(),
        history: historyNow(),
      }).toEqual({
        dialogOpen: false,
        screen: '목록',
        history: { hash: '#/', idx: 0 },
      })
    },
  )
})
