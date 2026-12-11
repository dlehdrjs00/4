/**
 * App 전체(목록·뷰어·폼)를 오가는 동작 테스트 (vitest + jsdom). 실제 저장소(localStorage)와 라우터를 그대로 쓴다.
 *
 * 1) 연속 click 가드(src/useGhostClickGuard.ts)
 *    화면을 바꾸거나 목록을 다시 정렬하는 버튼을 빠르게 두 번 누르면(더블클릭·빠른 두 번 탭) 브라우저는 두 번째 click에
 *    연속 횟수 detail 2를 붙여 같은 자리에 보낸다. 그 자리에 첫 click과 다른 요소가 와 있으면 그 click은 버린다.
 *    첫 탭이 버튼·링크를 빗나가(제목·입력칸·대화상자 여백) 바로 고쳐 누른 버튼은 전달하고, 그 버튼을 연속의 시작으로 삼는다.
 *    jsdom에는 화면 배치(좌표로 요소 찾기)가 없으므로 '같은 자리에 온 요소'에 detail 2 click을 직접 보낸다.
 *    실제 자리 겹침(폼 '저장' ↔ 뷰어 '곡 삭제' 등)과 터치 탭은 scripts/verify-phase2.mjs(Chromium)가 확인한다.
 * 2) 바꾼 것 없는 수정 저장(src/pages/SongFormPage.tsx)
 *    키보드로 뷰어 '곡 수정'을 누른 Enter가 한 번 더 들어와 열린 수정 폼이 그대로 제출되어도 쓰지 않는다(목록 순서 유지).
 *    돌아가는 이동(history.back())이 도착하기 전에 값을 바꿔 다시 저장해도 쓰지 않고 이탈 확인 없이 뷰어로 간다.
 *    이동이 늦게 도착하면 라우터가 폼의 이탈 차단에 묻는데, 라우터는 App이 구독할 때만 이동을 처리하므로 여기서 확인한다.
 * 3) 목록 복귀 포커스(src/pages/SongListPage.tsx)
 *    돌아온 곡의 카드가 없으면(삭제·필터 조건에서 빠짐) 포커스를 body에 남기지 않고 이어서 조작할 곳으로 옮긴다.
 * 4) 같은 폼 주소의 다른 기록 항목(src/App.tsx의 폼 key, src/router.ts의 useRouteEntryIdx)
 *    목록 → 곡 추가 → 주소 '#/' 열기 → 곡 추가처럼 기록에 같은 폼 주소가 둘 생긴 뒤 앞선 항목으로 가려 하면, '머무르기'는
 *    초안과 기록 위치를 그대로 두고, '나가기'는 그 항목의 폼으로 새로 시작해(신규는 빈 값, 수정은 그때 저장값) 다시 묻는다.
 *    주소 '#/' 열기는 state 없는 새 항목을 쌓고 popstate·hashchange를 보내 흉내 내고, 기록 목록에서 고른 이동은
 *    history.go(-n)로 보낸다. 실제 브라우저의 기록 항목 이동(CDP Page.navigateToHistoryEntry)은 jsdom이 흉내 내지 못하므로
 *    Chromium에서 따로 확인해야 한다.
 *    일반 뒤로가기와 저장 직후 뷰어 복귀도 App 전체로 다시 확인한다.
 *
 * 고정 데이터는 이 테스트 안에서만 쓴다(앱 코드에는 테스트용 훅이 없다). jsdom에 없는 <dialog>.showModal·close와
 * scrollIntoView는 최소 동작으로 채운다(tests/songViewerPage.test.tsx와 같다).
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Song } from '../src/types/song.ts'

type AppModule = typeof import('../src/App.tsx')

const SONGS_KEY = 'karaoke.songs.v1'

/** QA 판정표 2절 데이터. 저장 순서 A, B, C, D → 표시 순서 C, A, B, D */
function qaSong(id: string, title: string, isFavorite: boolean, updatedAt: number): Song {
  return { id, title, artist: '', lyrics: `${title} 가사\n반딧불`, isFavorite, createdAt: 10, updatedAt }
}
const SONG_A = qaSong('A', '유리별', true, 100)
const SONG_B = qaSong('B', 'Glass Moon', false, 400)
const SONG_C = qaSong('C', '종이별', true, 300)
const SONG_D = qaSong('D', '새벽길', false, 200)
const QA_SONGS = [SONG_A, SONG_B, SONG_C, SONG_D]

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
  vi.restoreAllMocks()
  localStorage.clear()
  await settle()
  vi.unstubAllGlobals()
})

// ---------------------------------------------------------------------------
// 도우미
// ---------------------------------------------------------------------------

/** jsdom의 남은 작업(history.back 이동 등)을 처리한다 */
async function settle(ticks = 12): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i += 1) await new Promise<void>((resolve) => setImmediate(resolve))
  })
}

/** 목록 주소에서 App을 연다. 라우터 모듈 상태를 새로 시작하려고 모듈을 다시 불러온다 */
async function mountApp(songs: Song[]): Promise<void> {
  localStorage.setItem(SONGS_KEY, JSON.stringify({ initialized: true, songs }))
  window.history.replaceState(null, '', '#/')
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

function cardIds(): (string | undefined)[] {
  return Array.from(scope().querySelectorAll<HTMLAnchorElement>('a[data-song-id]')).map((el) => el.dataset.songId)
}

function stored(id: string): Song | undefined {
  const raw = localStorage.getItem(SONGS_KEY)
  if (raw === null) throw new Error('저장값 없음')
  return (JSON.parse(raw) as { songs: Song[] }).songs.find((song) => song.id === id)
}

function openDialog(): HTMLDialogElement | null {
  return document.querySelector('dialog[open]')
}

function isList(): boolean {
  return scope().querySelector('h1')?.textContent === '노래방 가사'
}

function viewerTitle(): string | null {
  return scope().querySelector('main[aria-label="가사"]') !== null
    ? (scope().querySelector('header h1')?.textContent ?? null)
    : null
}

/** 뷰어 헤더의 곡 제목(h1). 버튼·링크가 아닌 곳이라 빗나간 탭의 대상으로 쓴다 */
function viewerHeading(): HTMLElement {
  const heading = scope().querySelector<HTMLElement>('header h1')
  if (!heading || viewerTitle() === null) throw new Error('뷰어 제목 없음')
  return heading
}

function searchInput(): HTMLInputElement {
  const search = scope().querySelector<HTMLInputElement>('input[type="search"]')
  if (!search) throw new Error('검색 입력 없음')
  return search
}

/** 검색창에 실제 입력처럼 검색어를 넣는다(React가 보는 input 이벤트) */
async function typeQuery(query: string): Promise<void> {
  const search = searchInput()
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  if (!setter) throw new Error('value setter 없음')
  await act(async () => {
    setter.call(search, query)
    search.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

/**
 * 포인터 click 하나를 보낸다. detail은 브라우저가 붙이는 연속 횟수다(첫 click 1, 같은 자리 빠른 두 번째 2,
 * 키보드 Enter·Space 0). 실제 마우스처럼 버튼·링크에 포커스를 먼저 준다. 보낸 이벤트를 돌려준다(defaultPrevented 확인용)
 */
async function press(el: HTMLElement, detail: number): Promise<MouseEvent> {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail, button: 0 })
  await act(async () => {
    if (detail > 0) el.focus()
    el.dispatchEvent(event)
  })
  return event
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

function songWrites(spy: { mock: { calls: unknown[][] } }): number {
  return spy.mock.calls.filter(([key]) => key === SONGS_KEY).length
}

/** 폼 다섯 칸의 지금 값(레이블 → 값) */
function formValues(): Record<string, string> {
  const values: Record<string, string> = {}
  for (const label of ['곡 제목', '가수', 'TJ 번호', '금영(KY) 번호', '가사']) {
    const labelEl = Array.from(scope().querySelectorAll('label')).find((el) => el.textContent === label)
    const el = labelEl?.control
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) throw new Error(`입력 '${label}' 없음`)
    values[label] = el.value
  }
  return values
}

/** 빈 폼(신규 폼에 처음 들어온 값) */
const EMPTY_FORM = { '곡 제목': '', 가수: '', 'TJ 번호': '', '금영(KY) 번호': '', 가사: '' }

/** 브라우저 기록 위치: 주소·state·기록 길이 */
function historyNow(): { hash: string; state: unknown; length: number } {
  return { hash: window.location.hash, state: window.history.state as unknown, length: window.history.length }
}

/**
 * 같은 탭 주소창에 다른 주소를 넣어 연 것처럼 state 없는 새 기록 항목을 쌓고, 브라우저처럼 popstate·hashchange를 보낸다
 * (해시만 다른 주소라 문서는 그대로다)
 */
async function openAddress(hash: string): Promise<void> {
  await act(async () => {
    window.history.pushState(null, '', hash)
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })
}

/** 브라우저 기록 이동(뒤로가기, 기록 목록에서 고른 항목)을 보내고 이동·되돌리기가 끝날 때까지 처리한다 */
async function historyGo(delta: number): Promise<void> {
  window.history.go(delta)
  await settle()
}

/** 새로고침·탭 닫기 때 브라우저 기본 확인을 띄우는지(이탈 확인이 켜져 있는지) */
function unloadPrevented(): boolean {
  const unload = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(unload)
  return unload.defaultPrevented
}

// ---------------------------------------------------------------------------
// 1) 연속 click 가드
// ---------------------------------------------------------------------------

describe('연속 click(더블클릭·빠른 두 번 탭): 두 번째 click이 첫 click과 다른 요소에 떨어지면 버린다', () => {
  it('신규 폼 저장 직후 두 번째 click은 새 곡 뷰어의 곡 삭제를 누르지 않는다. 그 뒤 새로 누르면 정상 동작', async () => {
    await mountApp([SONG_A])
    await press(button('곡 추가'), 1)
    await type('곡 제목', '새 곡')
    await type('가사', '새 가사')
    await press(button('저장'), 1)
    expect(viewerTitle()).toBe('새 곡')

    // 폼 '저장'과 같은 자리(헤더 오른쪽 끝)에 뷰어 '곡 삭제'가 온다
    const ghost = await press(button('곡 삭제'), 2)
    expect(openDialog()).toBeNull()
    expect(ghost.defaultPrevented).toBe(true)

    // 가드는 새로 시작한 click(detail 1)을 막지 않는다
    await press(button('곡 삭제'), 1)
    expect(openDialog()?.textContent).toContain('이 곡을 삭제할까요?')
  })

  it('뷰어 곡 수정 직후 두 번째 click은 수정 폼 저장을 누르지 않는다(쓰기 0회, 수정 폼 그대로)', async () => {
    await mountApp(QA_SONGS)
    await press(card('A'), 1)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await press(button('곡 수정'), 1)
    expect(window.location.hash).toBe('#/edit/A')

    const ghost = await press(button('저장'), 2)
    await settle()
    expect(songWrites(setItem)).toBe(0)
    expect(stored('A')).toEqual(SONG_A)
    expect(window.location.hash).toBe('#/edit/A')
    expect(scope().querySelector('form')).not.toBeNull()
    expect(ghost.defaultPrevented).toBe(true)
  })

  it('변경 없는 수정 폼 취소 직후 두 번째 click은 뷰어의 목록으로 돌아가기를 누르지 않는다', async () => {
    await mountApp(QA_SONGS)
    await press(card('A'), 1)
    await press(button('곡 수정'), 1)
    await press(button('취소'), 1)
    await settle()
    expect(viewerTitle()).toBe('유리별')

    await press(button('목록으로 돌아가기'), 2)
    await settle()
    expect(viewerTitle()).toBe('유리별')
    expect(window.location.hash).toBe('#/song/A')
  })

  it('삭제 확인 직후 두 번째 click은 목록 카드를 열지 않는다', async () => {
    await mountApp(QA_SONGS)
    await press(card('A'), 1)
    await press(button('곡 삭제'), 1)
    await press(button('삭제'), 1)
    await settle()
    expect(isList()).toBe(true)
    expect(cardIds()).toEqual(['C', 'B', 'D'])

    const ghost = await press(card('D'), 2)
    await settle()
    expect(isList()).toBe(true)
    expect(stored('A')).toBeUndefined()
    expect(ghost.defaultPrevented).toBe(true)
  })

  it('이탈 확인 나가기 직후 두 번째 click은 목록 카드를 열지 않는다(쓰기 0회)', async () => {
    await mountApp(QA_SONGS)
    const before = localStorage.getItem(SONGS_KEY)
    await press(button('곡 추가'), 1)
    await type('곡 제목', '쓰다 만 곡')
    await press(button('취소'), 1)
    await press(button('나가기'), 1)
    await settle()
    expect(isList()).toBe(true)

    await press(card('D'), 2)
    await settle()
    expect(isList()).toBe(true)
    expect(localStorage.getItem(SONGS_KEY)).toBe(before)
  })

  it('목록 별: 다시 정렬돼 같은 자리에 온 다른 곡의 별은 두 번째 click으로 바뀌지 않는다', async () => {
    await mountApp(QA_SONGS)
    expect(cardIds()).toEqual(['C', 'A', 'B', 'D'])
    // B(세 번째)의 별을 켜면 B가 맨 위로 가고 세 번째 자리에는 A가 온다
    await press(button('Glass Moon 즐겨찾기'), 1)
    expect(cardIds()).toEqual(['B', 'C', 'A', 'D'])

    const ghost = await press(button('유리별 즐겨찾기'), 2)
    expect(stored('A')?.isFavorite).toBe(true)
    expect(stored('B')?.isFavorite).toBe(true)
    expect(button('유리별 즐겨찾기').getAttribute('aria-pressed')).toBe('true')
    expect(ghost.defaultPrevented).toBe(true)
  })

  it('필터 초기화 직후 두 번째 click은 나타난 카드를 열지 않는다', async () => {
    await mountApp(QA_SONGS)
    const search = scope().querySelector<HTMLInputElement>('input[type="search"]')
    if (!search) throw new Error('검색 입력 없음')
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    await act(async () => {
      setter?.call(search, '없는 곡')
      search.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(scope().textContent).toContain('일치하는 곡이 없습니다')

    await press(button('필터 초기화'), 1)
    expect(cardIds()).toEqual(['C', 'A', 'B', 'D'])
    await press(card('C'), 2)
    await settle()
    expect(isList()).toBe(true)
  })

  it('같은 요소의 연속 click은 그대로 전달한다(뷰어 즐겨찾기를 두 번 눌러 켰다가 끔)', async () => {
    await mountApp(QA_SONGS)
    await press(card('D'), 1)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const favorite = button('즐겨찾기')
    await press(favorite, 1)
    expect(favorite.getAttribute('aria-pressed')).toBe('true')
    await press(favorite, 2)
    expect(favorite.getAttribute('aria-pressed')).toBe('false')
    expect(songWrites(setItem)).toBe(2)
    expect(stored('D')?.isFavorite).toBe(false)
  })

  it('키보드로 누른 click(detail 0)은 화면이 바뀐 직후에도 전달한다', async () => {
    await mountApp(QA_SONGS)
    await press(card('C'), 1)
    expect(viewerTitle()).toBe('종이별')
    await press(button('곡 삭제'), 0)
    expect(openDialog()?.textContent).toContain('이 곡을 삭제할까요?')
  })

  // 빗나간 첫 탭(버튼·링크가 아닌 곳) 바로 뒤에 고쳐 누른 버튼 탭은 브라우저가 detail 2를 붙여도 사용자가 의도한 입력이다
  it('빗나간 첫 click(뷰어 제목) 바로 뒤 고쳐 누른 즐겨찾기 click(detail 2)은 전달한다', async () => {
    await mountApp(QA_SONGS)
    await press(card('D'), 1)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await press(viewerHeading(), 1)

    const fix = await press(button('즐겨찾기'), 2)
    expect(fix.defaultPrevented).toBe(false)
    expect(button('즐겨찾기').getAttribute('aria-pressed')).toBe('true')
    expect(songWrites(setItem)).toBe(1)
    expect(stored('D')?.isFavorite).toBe(true)
  })

  it('빗나간 첫 click 뒤 고쳐 누른 곡 수정(detail 2) 다음의 연속 click(detail 3)은 수정 폼 저장을 누르지 않는다', async () => {
    await mountApp(QA_SONGS)
    await press(card('A'), 1)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await press(viewerHeading(), 1)
    const fix = await press(button('곡 수정'), 2)
    expect(fix.defaultPrevented).toBe(false)
    expect(window.location.hash).toBe('#/edit/A')

    // 고쳐 누른 '곡 수정'이 이 연속의 시작이 되므로, 바뀐 화면의 같은 자리에 온 '저장'은 버린다
    const ghost = await press(button('저장'), 3)
    await settle()
    expect(ghost.defaultPrevented).toBe(true)
    expect(songWrites(setItem)).toBe(0)
    expect(stored('A')).toEqual(SONG_A)
    expect(window.location.hash).toBe('#/edit/A')
    expect(scope().querySelector('form')).not.toBeNull()
  })

  it('빗나간 첫 click(검색 입력) 바로 뒤 고쳐 누른 검색어 지우기(detail 2)는 전달한다', async () => {
    await mountApp(QA_SONGS)
    const search = searchInput()
    await typeQuery('별')
    expect(cardIds()).toEqual(['C', 'A'])

    await press(search, 1)
    const fix = await press(button('검색어 지우기'), 2)
    expect(fix.defaultPrevented).toBe(false)
    expect(searchInput().value).toBe('')
    expect(cardIds()).toEqual(['C', 'A', 'B', 'D'])
  })

  it('빗나간 첫 click(이탈 확인 대화상자 여백) 바로 뒤 고쳐 누른 나가기(detail 2)는 전달한다(쓰기 0회)', async () => {
    await mountApp(QA_SONGS)
    const before = localStorage.getItem(SONGS_KEY)
    await press(button('곡 추가'), 1)
    await type('곡 제목', '쓰다 만 곡')
    await press(button('취소'), 1)
    const dialog = openDialog()
    if (!dialog) throw new Error('이탈 확인 대화상자 없음')

    await press(dialog, 1)
    const fix = await press(button('나가기'), 2)
    await settle()
    expect(fix.defaultPrevented).toBe(false)
    expect(openDialog()).toBeNull()
    expect(isList()).toBe(true)
    expect(localStorage.getItem(SONGS_KEY)).toBe(before)
  })
})

// ---------------------------------------------------------------------------
// 2) 바꾼 것 없는 수정 저장
// ---------------------------------------------------------------------------

describe('수정 폼: 바꾼 것 없이 저장하면 쓰지 않고 원래 뷰어로 돌아간다', () => {
  // 키보드로 '곡 수정'을 누른 Enter가 한 번 더(연타·길게 눌러 자동 반복) 들어오면, 열린 수정 폼의 제목 입력에서
  // 암묵적 제출이 되어 '저장' click(detail 0)이 생긴다. 키보드 click은 연속 click 가드가 막지 않는다
  it('곡 수정(detail 0) 직후 저장(detail 0): 쓰기 0회, 저장값 그대로, 원래 뷰어, 목록 순서 그대로', async () => {
    await mountApp(QA_SONGS)
    await press(card('D'), 1)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await press(button('곡 수정'), 0)
    expect(window.location.hash).toBe('#/edit/D')

    await press(button('저장'), 0)
    await settle()
    expect(songWrites(setItem)).toBe(0)
    expect(stored('D')).toEqual(SONG_D)
    expect(window.location.hash).toBe('#/song/D')
    expect(viewerTitle()).toBe('새벽길')

    await press(button('목록으로 돌아가기'), 0)
    await settle()
    expect(cardIds()).toEqual(['C', 'A', 'B', 'D'])
  })

  // 뷰어에서 연 폼은 돌아가는 이동이 history.back()이라 비동기다. 그 이동이 도착하기 전에 값을 바꾸고 다시 저장해도
  // 쓰지 않고(SongFormPage의 savingRef), 새로고침·탭 닫기(beforeunload)와 늦게 도착한 그 이동을 이탈 확인이 막지 않는다(disarm).
  // 앱이 부른 history.back()을 붙잡아 두었다가 실행해 도착 시점을 정한다. 1초 넘게 걸려 도착하면 라우터는 앱이 부른
  // 뒤로가기로 치지 않고(router.ts PENDING_BACK_TIMEOUT_MS) 폼의 이탈 차단에 묻는다
  it.each([
    { arrival: '1초 안에 도착', lateMs: 0 },
    { arrival: '1초 넘게 걸려 도착(느린 기기)', lateMs: 1500 },
  ])('이동 도착 전 값 변경(이동이 $arrival): 바꾼 것 없이 저장한 뒤 그 이동이 도착하기 전에 제목을 바꿔 다시 저장해도 쓰기 0회, 이탈 확인 없이 원래 뷰어', async ({ lateMs }) => {
    await mountApp(QA_SONGS)
    await press(card('D'), 1)
    await press(button('곡 수정'), 0)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const realBack = History.prototype.back
    const held: (() => void)[] = []
    const back = vi.spyOn(History.prototype, 'back').mockImplementation(function back(this: History) {
      held.push(() => realBack.call(this))
    })

    await press(button('저장'), 0)
    expect(window.location.hash).toBe('#/edit/D')
    await type('곡 제목', '새벽길 (도착 전 수정)')
    const unload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(unload)
    await press(button('저장'), 0)

    // 붙잡아 둔 이동이 이제 도착한다
    if (lateMs > 0) {
      const now = performance.now.bind(performance)
      vi.spyOn(performance, 'now').mockImplementation(() => now() + lateMs)
    }
    await act(async () => {
      for (const run of held.splice(0)) run()
    })
    await settle()

    expect({
      backRequests: back.mock.calls.length,
      songWrites: songWrites(setItem),
      storedD: stored('D'),
      unloadPrevented: unload.defaultPrevented,
      dialogOpen: openDialog() !== null,
      hash: window.location.hash,
      viewerTitle: viewerTitle(),
    }).toEqual({
      backRequests: 1,
      songWrites: 0,
      storedD: SONG_D,
      unloadPrevented: false,
      dialogOpen: false,
      hash: '#/song/D',
      viewerTitle: '새벽길',
    })
  })

  it('대조: 값을 바꾼 수정 저장은 한 번 쓰고 수정 시각을 올린다(ID·생성 시각·별 유지, 목록 순서 반영)', async () => {
    await mountApp(QA_SONGS)
    await press(card('D'), 1)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await press(button('곡 수정'), 0)
    await type('곡 제목', '새벽길 (수정)')

    await press(button('저장'), 0)
    await settle()
    expect(songWrites(setItem)).toBe(1)
    const saved = stored('D')
    expect(saved).toMatchObject({ id: 'D', title: '새벽길 (수정)', createdAt: SONG_D.createdAt, isFavorite: false })
    expect(saved?.updatedAt).toBeGreaterThan(SONG_D.updatedAt)
    expect(window.location.hash).toBe('#/song/D')
    expect(viewerTitle()).toBe('새벽길 (수정)')

    // 비즐겨찾기 그룹에서 가장 최근에 바뀐 곡이 된다
    await press(button('목록으로 돌아가기'), 0)
    await settle()
    expect(cardIds()).toEqual(['C', 'A', 'D', 'B'])
  })
})

// ---------------------------------------------------------------------------
// 3) 목록 복귀 포커스
// ---------------------------------------------------------------------------

describe('목록 복귀 포커스: 돌아온 곡의 카드가 없으면 body에 남기지 않는다', () => {
  it('뷰어에서 곡을 지우고 돌아오면 첫 카드로 포커스를 옮긴다', async () => {
    await mountApp(QA_SONGS)
    await press(card('A'), 1)
    await press(button('곡 삭제'), 0)
    await press(button('삭제'), 0)
    await settle()
    expect(cardIds()).toEqual(['C', 'B', 'D'])
    expect(document.activeElement).toBe(card('C'))
  })

  it('마지막 곡을 지우고 돌아오면 첫 번째 곡 등록하기로 포커스를 옮긴다', async () => {
    await mountApp([SONG_A])
    await press(card('A'), 1)
    await press(button('곡 삭제'), 0)
    await press(button('삭제'), 0)
    await settle()
    expect(scope().textContent).toContain('저장된 곡이 없어요')
    expect(document.activeElement).toBe(button('첫 번째 곡 등록하기'))
  })

  it('즐겨찾기만 보기에서 연 곡의 별을 끄고 돌아와 결과가 0건이면 필터 초기화로 포커스를 옮긴다', async () => {
    await mountApp([SONG_A, SONG_B])
    await press(button('즐겨찾기만 보기'), 1)
    expect(cardIds()).toEqual(['A'])
    await press(card('A'), 1)
    await press(button('즐겨찾기'), 1)
    await press(button('목록으로 돌아가기'), 1)
    await settle()
    expect(scope().textContent).toContain('일치하는 곡이 없습니다')
    expect(document.activeElement).toBe(button('필터 초기화'))
  })

  it('돌아온 곡의 카드가 있으면 그 카드로 포커스를 돌려준다(기존 동작 유지)', async () => {
    await mountApp(QA_SONGS)
    await press(card('B'), 1)
    await press(button('목록으로 돌아가기'), 1)
    await settle()
    expect(document.activeElement).toBe(card('B'))
  })
})

// ---------------------------------------------------------------------------
// 4) 같은 폼 주소의 다른 기록 항목
// ---------------------------------------------------------------------------

describe('같은 폼 주소의 다른 기록 항목으로 이동: 머무르면 초안 그대로, 나가면 그 항목의 폼으로 새로 시작해 다시 묻는다', () => {
  // 예전에는 폼 key가 경로뿐이라 '나가기'로 같은 주소의 앞선 항목에 도착해도 같은 폼이 그대로 쓰였다. 버린 초안이 보이고
  // 이탈 확인이 꺼진 채 남아, 그곳에서 쓴 새 초안이 뒤로가기 한 번에 확인 없이 사라졌다(독립 검수 지적 2)
  it('신규 폼: 목록 → 곡 추가 → 주소 #/ → 곡 추가 → 초안 → 첫 #/new 기록으로 이동. 머무르기는 초안·기록 위치 그대로, 나가기는 빈 폼에서 다시 묻는다(쓰기 0회)', async () => {
    await mountApp(QA_SONGS)
    const before = localStorage.getItem(SONGS_KEY)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')

    await press(button('곡 추가'), 1)
    expect(window.history.state).toEqual({ idx: 1, fromList: true })
    await openAddress('#/')
    expect(isList()).toBe(true)
    expect(window.history.state).toEqual({ idx: 2 })
    await press(button('곡 추가'), 1)
    await type('곡 제목', '두 번째 폼 초안')
    await type('가사', '두 번째 폼 가사')
    const onSecond = historyNow()
    expect(onSecond).toMatchObject({ hash: '#/new', state: { idx: 3, fromList: true } })

    // 기록 목록에서 첫 번째 '#/new'(두 칸 뒤)를 고른다 → 묻는다 → 머무르기
    await historyGo(-2)
    expect(openDialog()?.textContent).toContain('작성 중인 내용이 사라집니다. 나가시겠습니까?')
    await press(button('머무르기'), 1)
    await settle()
    expect(openDialog()).toBeNull()
    expect(formValues()).toEqual({ ...EMPTY_FORM, '곡 제목': '두 번째 폼 초안', 가사: '두 번째 폼 가사' })
    expect(historyNow()).toEqual(onSecond)
    expect(unloadPrevented()).toBe(true)

    // 같은 이동 → 나가기 → 첫 번째 '#/new' 항목에 도착하고, 그 항목의 폼(빈 값)으로 새로 시작한다
    await historyGo(-2)
    expect(openDialog()).not.toBeNull()
    await press(button('나가기'), 1)
    await settle()
    expect(openDialog()).toBeNull()
    expect(historyNow()).toEqual({ hash: '#/new', state: { idx: 1, fromList: true }, length: onSecond.length })
    expect(formValues()).toEqual(EMPTY_FORM)

    // 그곳에서 쓴 초안도 이탈 확인이 지킨다: 뒤로 → 묻는다 → 머무르기(초안 그대로) → 다시 뒤로 → 나가기 → 목록
    await type('곡 제목', '첫 번째 항목에서 쓴 초안')
    expect(unloadPrevented()).toBe(true)
    await historyGo(-1)
    expect(openDialog()?.textContent).toContain('작성 중인 내용이 사라집니다. 나가시겠습니까?')
    await press(button('머무르기'), 1)
    await settle()
    expect(formValues()).toEqual({ ...EMPTY_FORM, '곡 제목': '첫 번째 항목에서 쓴 초안' })
    expect(historyNow()).toEqual({ hash: '#/new', state: { idx: 1, fromList: true }, length: onSecond.length })

    await historyGo(-1)
    expect(openDialog()).not.toBeNull()
    await press(button('나가기'), 1)
    await settle()
    expect(isList()).toBe(true)
    expect(historyNow()).toEqual({ hash: '#/', state: { idx: 0 }, length: onSecond.length })
    expect(songWrites(setItem)).toBe(0)
    expect(localStorage.getItem(SONGS_KEY)).toBe(before)
  })

  it('같은 곡 수정 폼: 목록 → 곡 → 곡 수정 → 주소 #/ → 같은 곡 → 곡 수정 → 초안 → 첫 #/edit/A 기록으로 이동. 나가기는 그때 저장된 곡 값의 폼에서 다시 묻는다(쓰기 0회)', async () => {
    await mountApp(QA_SONGS)
    // 다른 탭의 저장을 흉내 낼 때는 원래 setItem을 써서 이 탭(앱)의 쓰기로 세지 않는다
    const realSetItem = Storage.prototype.setItem
    const setItem = vi.spyOn(Storage.prototype, 'setItem')

    await press(card('A'), 1)
    await press(button('곡 수정'), 1)
    expect(historyNow()).toMatchObject({ hash: '#/edit/A', state: { idx: 2, fromViewer: true } })
    await openAddress('#/')
    expect(isList()).toBe(true)
    await press(card('A'), 1)
    await press(button('곡 수정'), 1)
    await type('곡 제목', '유리별 (두 번째 폼 초안)')
    await type('가사', '두 번째 폼에서 고친 가사')
    const onSecond = historyNow()
    expect(onSecond).toMatchObject({ hash: '#/edit/A', state: { idx: 5, fromViewer: true } })
    const draft = { '곡 제목': '유리별 (두 번째 폼 초안)', 가수: '', 'TJ 번호': '', '금영(KY) 번호': '', 가사: '두 번째 폼에서 고친 가사' }

    // 첫 번째 '#/edit/A'(세 칸 뒤) → 묻는다 → 머무르기
    await historyGo(-3)
    expect(openDialog()?.textContent).toContain('작성 중인 내용이 사라집니다. 나가시겠습니까?')
    await press(button('머무르기'), 1)
    await settle()
    expect(openDialog()).toBeNull()
    expect(formValues()).toEqual(draft)
    expect(historyNow()).toEqual(onSecond)

    // 그 사이 다른 탭이 이 곡의 가수와 가사를 고쳐 저장했다(도착한 폼이 그때 저장된 값을 읽는지 보려고)
    const otherTab: Song = { ...SONG_A, artist: 'Haru', lyrics: '다른 탭에서 고친 가사\r\n둘째 줄', updatedAt: 500 }
    realSetItem.call(localStorage, SONGS_KEY, JSON.stringify({ initialized: true, songs: [otherTab, SONG_B, SONG_C, SONG_D] }))

    // 같은 이동 → 나가기 → 첫 번째 '#/edit/A' 항목에 도착하고, 그때 저장된 곡 값으로 새로 시작한다(버린 초안이 아니다)
    await historyGo(-3)
    expect(openDialog()).not.toBeNull()
    await press(button('나가기'), 1)
    await settle()
    expect(openDialog()).toBeNull()
    expect(historyNow()).toEqual({ hash: '#/edit/A', state: { idx: 2, fromViewer: true }, length: onSecond.length })
    expect(formValues()).toEqual({
      '곡 제목': '유리별',
      가수: 'Haru',
      'TJ 번호': '',
      '금영(KY) 번호': '',
      가사: '다른 탭에서 고친 가사\n둘째 줄',
    })
    expect(unloadPrevented()).toBe(false)

    // 그곳에서 고친 내용도 이탈 확인이 지킨다: 뒤로 → 묻는다 → 머무르기 → 다시 뒤로 → 나가기 → 원래 뷰어
    await type('곡 제목', '유리별 (첫 번째 항목에서 고침)')
    expect(unloadPrevented()).toBe(true)
    await historyGo(-1)
    expect(openDialog()?.textContent).toContain('작성 중인 내용이 사라집니다. 나가시겠습니까?')
    await press(button('머무르기'), 1)
    await settle()
    expect(formValues()['곡 제목']).toBe('유리별 (첫 번째 항목에서 고침)')
    expect(historyNow()).toEqual({ hash: '#/edit/A', state: { idx: 2, fromViewer: true }, length: onSecond.length })

    await historyGo(-1)
    expect(openDialog()).not.toBeNull()
    await press(button('나가기'), 1)
    await settle()
    expect(viewerTitle()).toBe('유리별')
    expect(historyNow()).toEqual({ hash: '#/song/A', state: { idx: 1, fromList: true }, length: onSecond.length })

    await historyGo(-1)
    expect(isList()).toBe(true)
    expect(historyNow()).toEqual({ hash: '#/', state: { idx: 0 }, length: onSecond.length })
    expect(songWrites(setItem)).toBe(0)
    expect(stored('A')).toEqual(otherTab)
  })

  // 같은 주소 다시 열기 흉내 세 모양(tests/router.test.ts의 '같은 주소 다시 열기'와 같다). push는 같은 해시의 항목이 둘이 되어
  // (헤드리스 Chromium에서 CDP Page.navigate transitionType typed로 같은 주소를 다시 열었을 때, 점검표 10절 R3-3)
  // 첫 뒤로가기는 같은 항목으로 보아 아무 일도 없고, 그다음 뒤로가기에서 묻는다
  it.each([
    { how: '현재 항목이 state 없이 바뀜', kind: 'replace', sameEntryBacks: 0 },
    { how: '같은 해시 새 항목, R3-3 예외', kind: 'push', sameEntryBacks: 1 },
    { how: 'popstate만, 항목 그대로', kind: 'event', sameEntryBacks: 0 },
  ])('같은 주소 다시 열기($how)는 같은 항목이라 폼을 새로 시작하지 않는다(초안·이탈 확인 그대로)', async ({ kind, sameEntryBacks }) => {
    await mountApp(QA_SONGS)
    await press(button('곡 추가'), 1)
    await type('곡 제목', '다시 열기 전 초안')
    const before = historyNow()

    await act(async () => {
      if (kind === 'push') window.history.pushState(null, '', '#/new')
      if (kind === 'replace') window.history.replaceState(null, '')
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
    })
    await settle()
    expect(openDialog()).toBeNull()
    expect(formValues()['곡 제목']).toBe('다시 열기 전 초안')
    expect(historyNow()).toEqual({ ...before, length: before.length + (kind === 'push' ? 1 : 0) })
    expect(unloadPrevented()).toBe(true)

    // push: 앞선 같은 해시 항목(같은 순번)으로 가는 뒤로가기는 같은 항목이라 묻지 않고 초안도 그대로다
    for (let i = 0; i < sameEntryBacks; i += 1) {
      await historyGo(-1)
      expect(openDialog()).toBeNull()
      expect(formValues()['곡 제목']).toBe('다시 열기 전 초안')
      expect(historyNow()).toMatchObject({ hash: '#/new', state: { idx: 1, fromList: true } })
    }
    await historyGo(-1)
    expect(openDialog()?.textContent).toContain('작성 중인 내용이 사라집니다. 나가시겠습니까?')
    expect(formValues()['곡 제목']).toBe('다시 열기 전 초안')
  })
})

// ---------------------------------------------------------------------------
// 5) 일반 뒤로가기와 저장 직후 복귀(회귀)
// ---------------------------------------------------------------------------

describe('일반 뒤로가기·저장 직후 복귀: 폼 key에 기록 항목 순번을 넣은 뒤에도 그대로다', () => {
  it('바꾼 신규 폼에서 뒤로가기: 묻고, 머무르면 초안·기록 위치 그대로, 다시 뒤로 → 나가기면 목록(쓰기 0회)', async () => {
    await mountApp(QA_SONGS)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await press(button('곡 추가'), 1)
    await type('가사', '쓰다 만 가사')
    const onForm = historyNow()

    await historyGo(-1)
    expect(openDialog()?.textContent).toContain('작성 중인 내용이 사라집니다. 나가시겠습니까?')
    await press(button('머무르기'), 1)
    await settle()
    expect(formValues()).toEqual({ ...EMPTY_FORM, 가사: '쓰다 만 가사' })
    expect(historyNow()).toEqual(onForm)

    await historyGo(-1)
    await press(button('나가기'), 1)
    await settle()
    expect(isList()).toBe(true)
    expect(historyNow()).toEqual({ hash: '#/', state: { idx: 0 }, length: onForm.length })
    expect(songWrites(setItem)).toBe(0)
  })

  it('뷰어에서 연 수정 폼 저장: 원래 뷰어 항목(순번 1)으로 돌아가고, 뒤로가면 폼이 아니라 목록이다', async () => {
    await mountApp(QA_SONGS)
    await press(card('D'), 1)
    await press(button('곡 수정'), 1)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await type('곡 제목', '새벽길 (수정)')
    await press(button('저장'), 1)
    await settle()
    expect(songWrites(setItem)).toBe(1)
    expect(viewerTitle()).toBe('새벽길 (수정)')
    expect(historyNow()).toMatchObject({ hash: '#/song/D', state: { idx: 1, fromList: true } })

    await historyGo(-1)
    expect(openDialog()).toBeNull()
    expect(isList()).toBe(true)
    expect(historyNow()).toMatchObject({ hash: '#/', state: { idx: 0 } })
    expect(songWrites(setItem)).toBe(1)
  })

  it('신규 저장: 새 곡 뷰어가 폼 항목을 대신하고(순번 그대로), 뒤로가면 폼이 아니라 목록이다', async () => {
    await mountApp(QA_SONGS)
    await press(button('곡 추가'), 1)
    const onForm = historyNow()
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await type('곡 제목', '새 곡')
    await type('가사', '새 가사')
    await press(button('저장'), 1)
    await settle()
    expect(songWrites(setItem)).toBe(1)
    expect(viewerTitle()).toBe('새 곡')
    expect(historyNow()).toMatchObject({ state: { idx: 1, fromList: true }, length: onForm.length })
    expect(window.location.hash.startsWith('#/song/')).toBe(true)

    await historyGo(-1)
    expect(openDialog()).toBeNull()
    expect(isList()).toBe(true)
    expect(historyNow()).toMatchObject({ hash: '#/', state: { idx: 0 } })
  })
})
