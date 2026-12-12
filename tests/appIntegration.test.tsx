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
 * 6) 되돌리는 중 둘째 이동(src/router.ts의 다시 막기)
 *    주 스레드가 바쁜 동안 뒤로를 두 번 누르면, 첫 도착을 막고 되돌리는 history.go()가 도착하기 전에 둘째 뒤로가기가
 *    다른 항목에 도착한다. 폼이 막는 동안은 그 항목도 받아들이지 않는다(초안·확인·폼·기록 위치 그대로). 헤드리스
 *    Chromium 실측에서는 첫 되돌리기가 도착을 만들지 않았으므로 라우터의 첫 history.go() 하나를 삼켜 그 순서를 흉내 낸다.
 *    같은 주소를 새 항목으로 다시 열어 순번이 겹친 기록에서 되돌리기가 겹친 항목에 닿는 경우도 같다. 되돌리기가 막은 항목과
 *    해시·순번까지 같은 다른 항목에 닿아도(그 도착에는 popstate만 온다) 새 도착으로 보고 다시 막는다. 멈춘 채(같은 순번·다른
 *    주소 도착) 폼 항목으로 돌아온 뒤 고른 '나가기'는 앱의 '취소'처럼 폼을 떠난다.
 * 7) 멈춤 중 앱 이동·겹친 항목에 닿은 앱 뒤로(src/router.ts의 replaceHeldEntry·앱 뒤로 보정)
 *    멈춤(다시 막기로도 폼 항목에 돌아오지 못해 기록을 더 움직이지 않는 상태) 중에는 브라우저가 폼 항목이 아니라 멈춘 칸에
 *    있다. 그때 폼을 떠나는 앱 이동(취소·나가기·저장 뒤)은 history.back() 없이 멈춘 칸을 그 칸의 순번 그대로 목적지
 *    주소로 바꾼다(신규 취소는 목록, 수정 취소·저장은 그 곡 뷰어, 신규 저장은 새 곡 뷰어. 주소 = 화면). 앱이 부른
 *    history.back()이 폼 항목과 해시·순번이 같은 다른 항목(같은 주소 다시 열기로 겹친 기록)에 닿으면 그 항목을 목적지
 *    주소로 바꿔 폼을 떠난다. 멈춤은 6)처럼 라우터의 되돌리기 history.go()를 삼켜(첫 차단 1번 + 다시 막기 한도 6번)
 *    흉내 낸다. 사용자의 한 칸 이동은 history.back()·forward()로 보낸다(history.go를 감싸도 이 둘은 그대로 움직인다).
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

// ---------------------------------------------------------------------------
// 6) 되돌리는 중 둘째 이동(바쁜 동안 두 번 뒤로·순번이 겹친 기록)
// ---------------------------------------------------------------------------

describe('되돌리는 중 둘째 이동이 다른 항목에 도착해도, 폼이 막는 동안은 초안·확인·폼·기록 위치가 그대로다', () => {
  // 9차 수정 뒤(fc7970f)에는 되돌리는 중 다른 항목에 도착하면 그 항목을 받아들여, 같은 주소 기록에서는 폼이 새로 시작하고
  // (빈 폼·저장값 폼) 뷰어 → 수정에서는 목록으로 가며 초안과 열린 확인이 묻지 않고 사라졌다(10차 V3-N1·N2·V2-NF1)

  const LEAVE_TEXT = '작성 중인 내용이 사라집니다. 나가시겠습니까?'

  /** 레이블이 정확히 같은 입력 요소(폼이 새로 마운트됐는지 요소가 같은지로 본다) */
  function field(label: string): HTMLInputElement | HTMLTextAreaElement {
    const el = Array.from(scope().querySelectorAll('label')).find((item) => item.textContent === label)?.control
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) throw new Error(`입력 '${label}' 없음`)
    return el
  }

  /**
   * 주 스레드가 바쁜 동안 뒤로를 두 번 누른 것: 첫 도착을 막고 부른 되돌리기 history.go()가 도착하기 전에 둘째 뒤로가기가
   * 도착한다. 헤드리스 Chromium 실측에서 첫 되돌리기는 도착을 만들지 않았으므로 그 호출 하나를 삼켜 흉내 낸다
   */
  async function backTwiceWhileRestoring(go: { mockImplementationOnce(impl: (delta?: number) => void): unknown }) {
    go.mockImplementationOnce(() => {})
    window.history.back()
    await settle()
    window.history.back()
    await settle()
  }

  /** 같은 해시의 state 없는 새 항목을 쌓고 popstate만 보낸다(같은 주소를 새 항목으로 다시 연 것. 점검표 10절 R3-3) */
  async function reopenSameAddress(hash: string): Promise<void> {
    await act(async () => {
      window.history.pushState(null, '', hash)
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
    })
    await settle()
  }

  it('신규 폼(같은 주소 기록: 목록 → 곡 추가 → 주소 #/ → 곡 추가 → 초안)에서 두 번 뒤로: 묻고 그대로다. 나가기는 가장 최근 도착 항목(첫 #/new)의 빈 폼이고 그곳 초안도 다시 묻는다(쓰기 0회)', async () => {
    await mountApp(QA_SONGS)
    const before = localStorage.getItem(SONGS_KEY)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await press(button('곡 추가'), 1)
    await openAddress('#/')
    await press(button('곡 추가'), 1)
    await type('곡 제목', '두 번째 폼 초안')
    await type('가사', '두 번째 폼 가사')
    const onSecond = historyNow()
    expect(onSecond).toMatchObject({ hash: '#/new', state: { idx: 3, fromList: true } })
    const draft = { ...EMPTY_FORM, '곡 제목': '두 번째 폼 초안', 가사: '두 번째 폼 가사' }
    const titleField = field('곡 제목')
    const go = vi.spyOn(window.history, 'go')

    await backTwiceWhileRestoring(go)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(formValues()).toEqual(draft)
    expect(field('곡 제목')).toBe(titleField)
    expect(historyNow()).toEqual(onSecond)
    // 첫 도착('#/', 순번 2)을 막은 되돌리기는 도착하지 않았고, 둘째 도착('#/new', 순번 1)을 다시 막아 두 칸 되돌렸다
    expect(go.mock.calls).toEqual([[1], [2]])

    await press(button('머무르기'), 1)
    await settle()
    expect(openDialog()).toBeNull()
    expect(formValues()).toEqual(draft)
    expect(field('곡 제목')).toBe(titleField)
    expect(historyNow()).toEqual(onSecond)
    expect(unloadPrevented()).toBe(true)

    await backTwiceWhileRestoring(go)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    await press(button('나가기'), 1)
    await settle()
    expect(openDialog()).toBeNull()
    expect(historyNow()).toEqual({ hash: '#/new', state: { idx: 1, fromList: true }, length: onSecond.length })
    expect(formValues()).toEqual(EMPTY_FORM)

    await type('곡 제목', '첫 번째 항목에서 쓴 초안')
    await historyGo(-1)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(formValues()['곡 제목']).toBe('첫 번째 항목에서 쓴 초안')
    expect(historyNow()).toEqual({ hash: '#/new', state: { idx: 1, fromList: true }, length: onSecond.length })
    expect(songWrites(setItem)).toBe(0)
    expect(localStorage.getItem(SONGS_KEY)).toBe(before)
  })

  it('같은 곡 수정 폼(목록 → 곡 A → 곡 수정 → 주소 #/song/A → 곡 수정 → 초안)에서 두 번 뒤로: 묻고 그대로다. 나가기는 첫 #/edit/A의 저장값 폼이고 그곳 수정도 다시 묻는다(쓰기 0회)', async () => {
    await mountApp(QA_SONGS)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await press(card('A'), 1)
    await press(button('곡 수정'), 1)
    await openAddress('#/song/A')
    expect(viewerTitle()).toBe('유리별')
    expect(historyNow()).toMatchObject({ hash: '#/song/A', state: { idx: 3 } })
    await press(button('곡 수정'), 1)
    await type('곡 제목', '유리별 (두 번째 폼 초안)')
    const onSecond = historyNow()
    expect(onSecond).toMatchObject({ hash: '#/edit/A', state: { idx: 4, fromViewer: true } })
    const draft = formValues()
    const titleField = field('곡 제목')
    const go = vi.spyOn(window.history, 'go')

    await backTwiceWhileRestoring(go)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(formValues()).toEqual(draft)
    expect(field('곡 제목')).toBe(titleField)
    expect(historyNow()).toEqual(onSecond)
    expect(go.mock.calls).toEqual([[1], [2]])

    await press(button('머무르기'), 1)
    await settle()
    expect(openDialog()).toBeNull()
    expect(formValues()).toEqual(draft)
    expect(field('곡 제목')).toBe(titleField)
    expect(historyNow()).toEqual(onSecond)

    await backTwiceWhileRestoring(go)
    await press(button('나가기'), 1)
    await settle()
    expect(openDialog()).toBeNull()
    expect(historyNow()).toEqual({ hash: '#/edit/A', state: { idx: 2, fromViewer: true }, length: onSecond.length })
    expect(formValues()).toEqual({ ...EMPTY_FORM, '곡 제목': '유리별', 가사: '유리별 가사\n반딧불' })

    await type('곡 제목', '유리별 (첫 번째 항목에서 고침)')
    await historyGo(-1)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(formValues()['곡 제목']).toBe('유리별 (첫 번째 항목에서 고침)')
    expect(historyNow()).toEqual({ hash: '#/edit/A', state: { idx: 2, fromViewer: true }, length: onSecond.length })
    expect(songWrites(setItem)).toBe(0)
    expect(stored('A')).toEqual(SONG_A)
  })

  it('뷰어 → 곡 수정(다른 주소, 초안)에서 두 번 뒤로: 목록으로 가지 않고 묻고 그대로다. 나가기는 가장 최근 도착 항목인 목록(쓰기 0회)', async () => {
    await mountApp(QA_SONGS)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await press(card('A'), 1)
    await press(button('곡 수정'), 1)
    await type('곡 제목', '유리별 (초안)')
    const onForm = historyNow()
    expect(onForm).toMatchObject({ hash: '#/edit/A', state: { idx: 2, fromViewer: true } })
    const draft = formValues()
    const titleField = field('곡 제목')
    const go = vi.spyOn(window.history, 'go')

    await backTwiceWhileRestoring(go)
    expect(isList()).toBe(false)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(formValues()).toEqual(draft)
    expect(field('곡 제목')).toBe(titleField)
    expect(historyNow()).toEqual(onForm)
    expect(go.mock.calls).toEqual([[1], [2]])

    await press(button('머무르기'), 1)
    await settle()
    expect(openDialog()).toBeNull()
    expect(formValues()).toEqual(draft)
    expect(historyNow()).toEqual(onForm)

    await backTwiceWhileRestoring(go)
    await press(button('나가기'), 1)
    await settle()
    expect(isList()).toBe(true)
    expect(historyNow()).toEqual({ hash: '#/', state: { idx: 0 }, length: onForm.length })
    expect(songWrites(setItem)).toBe(0)
    expect(stored('A')).toEqual(SONG_A)
  })

  it('jsdom 순서(뒤로 한 칸·두 칸을 한 번에 보내 첫 되돌리기가 둘째 도착 뒤에 도착)에서도 신규 폼 초안·확인·기록 위치가 그대로다', async () => {
    await mountApp(QA_SONGS)
    await press(button('곡 추가'), 1)
    await openAddress('#/')
    await press(button('곡 추가'), 1)
    await type('곡 제목', '두 번째 폼 초안')
    const onSecond = historyNow()
    const titleField = field('곡 제목')
    const go = vi.spyOn(window.history, 'go')

    // 기록 항목 이동 둘을 이동 전에 함께 보낸다: '#/'(순번 2) 도착 → '#/new'(순번 1) 도착 → 첫 되돌리기 go(+1)가
    // 둘째 도착 위치에서 계산돼 '#/'(순번 2)에 한 번 더 도착 → 두 번째 다시 막기의 go(+2)는 폼 항목에 돌아온다
    window.history.back()
    window.history.go(-2)
    await settle()
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(formValues()['곡 제목']).toBe('두 번째 폼 초안')
    expect(field('곡 제목')).toBe(titleField)
    expect(historyNow()).toEqual(onSecond)
    expect(go.mock.calls).toEqual([[-2], [1], [2], [1]])

    await press(button('머무르기'), 1)
    await settle()
    expect(formValues()['곡 제목']).toBe('두 번째 폼 초안')
    expect(historyNow()).toEqual(onSecond)
    expect(unloadPrevented()).toBe(true)
  })

  it('순번이 겹친 기록(같은 주소를 새 항목으로 다시 열어 #/new 순번 3·#/ 순번 4가 둘씩)에서 앞선 #/new의 초안 → 기록 목록으로 마지막 #/new: 되돌리기가 겹친 항목에 닿아도 다시 막아 묻고 그대로다', async () => {
    await mountApp(QA_SONGS)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await press(button('곡 추가'), 1)
    await openAddress('#/')
    await press(button('곡 추가'), 1)
    await reopenSameAddress('#/new')
    await openAddress('#/')
    await reopenSameAddress('#/')
    await press(button('곡 추가'), 1)
    expect(historyNow()).toMatchObject({ hash: '#/new', state: { idx: 5, fromList: true } })
    // 기록: '#/' 0, '#/new' 1, '#/' 2, '#/new' 3, '#/new' 3, '#/' 4, '#/' 4, '#/new' 5(지금)

    await historyGo(-6)
    expect(historyNow()).toMatchObject({ hash: '#/new', state: { idx: 1, fromList: true } })
    expect(formValues()).toEqual(EMPTY_FORM)
    await type('곡 제목', '앞선 폼 초안')
    const onForm = historyNow()
    const titleField = field('곡 제목')
    const go = vi.spyOn(window.history, 'go')

    // 기록 목록에서 마지막 '#/new'(여섯 칸 앞)를 고른다 → 막고 네 칸 되돌리면 겹친 '#/new'(순번 3)에 닿는다 → 다시 막아
    // 두 칸 더 되돌린다
    await historyGo(6)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(formValues()['곡 제목']).toBe('앞선 폼 초안')
    expect(field('곡 제목')).toBe(titleField)
    expect(historyNow()).toEqual(onForm)
    expect(go.mock.calls).toEqual([[6], [-4], [-2]])

    await press(button('머무르기'), 1)
    await settle()
    expect(formValues()['곡 제목']).toBe('앞선 폼 초안')
    expect(historyNow()).toEqual(onForm)

    // 나가기는 되돌리는 중 가장 최근에 도착한 항목(겹친 '#/new', 순번 3)으로 간다(고른 마지막 '#/new'가 아니다)
    await historyGo(6)
    await press(button('나가기'), 1)
    await settle()
    expect(openDialog()).toBeNull()
    expect(historyNow()).toMatchObject({ hash: '#/new', state: { idx: 3, fromList: true } })
    expect(formValues()).toEqual(EMPTY_FORM)
    expect(songWrites(setItem)).toBe(0)
  })

  // 같은 주소를 주소창에서 두 번 열면 같은 해시·순번의 항목이 둘 생긴다(10차 V2-NF4 h4 기록). 되돌리기가 막은 항목과
  // 해시·순번이 같은 다른 항목에 닿으면 그 도착에는 popstate만 온다(같은 조각이라 hashchange 없음). 그 popstate를 같은
  // 도착의 짝 이벤트로 버리면 되돌리기가 끝나지 않아, 주소는 '#/'인데 폼과 대화상자가 보이고 '나가기'·저장 뒤 이동이 미뤄졌다

  /**
   * 목록 → 곡 추가 → 주소 '#/' 열기(A, 순번 2) → 같은 주소 다시 열기(B. 같은 주소라 A의 순번 2를 붙인다) → 기록 목록으로
   * '#/new'(순번 1) → 초안까지 만든다. 주소창 입력은 state 없는 새 항목을 쌓고 popstate를 보내며, hashchange는 조각이 바뀐
   * A에만 보낸다(헤드리스 Chromium에서 CDP 주소 입력으로 확인한 모양)
   */
  async function reachH4Draft(draft: { title: string; lyrics: string }): Promise<void> {
    await press(button('곡 추가'), 1)
    await openAddress('#/')
    expect(historyNow()).toMatchObject({ hash: '#/', state: { idx: 2 } })
    await reopenSameAddress('#/')
    expect(historyNow()).toMatchObject({ hash: '#/', state: { idx: 2 } })
    expect(isList()).toBe(true)
    await historyGo(-2)
    expect(historyNow()).toMatchObject({ hash: '#/new', state: { idx: 1, fromList: true } })
    expect(formValues()).toEqual(EMPTY_FORM)
    await type('곡 제목', draft.title)
    await type('가사', draft.lyrics)
  }

  it("같은 해시·순번 항목이 둘인 기록(h4)에서 초안 → 기록 목록으로 B: 되돌리기가 A에 닿아도 다시 막아 폼 항목으로 돌아온다. 머무르기는 그대로, 뒤로가기는 다시 묻고, 머무르기 뒤 저장은 한 번 쓰고 새 곡 뷰어로 간다", async () => {
    await mountApp(QA_SONGS)
    const draft = { title: '겹친 기록 초안', lyrics: '겹친 기록 가사' }
    await reachH4Draft(draft)
    const drafted = { ...EMPTY_FORM, '곡 제목': draft.title, 가사: draft.lyrics }
    const onForm = historyNow()
    const titleField = field('곡 제목')
    const go = vi.spyOn(window.history, 'go')

    // 기록 목록에서 B(두 칸 앞)를 고른다 → 막고 한 칸 되돌리면 A(B와 해시·순번이 같다)에 닿는다 → 다시 막아 한 칸 더
    await historyGo(2)
    expect(go.mock.calls).toEqual([[2], [-1], [-1]])
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(formValues()).toEqual(drafted)
    expect(field('곡 제목')).toBe(titleField)
    expect(historyNow()).toEqual(onForm)

    await press(button('머무르기'), 1)
    await settle()
    expect(openDialog()).toBeNull()
    expect(formValues()).toEqual(drafted)
    expect(field('곡 제목')).toBe(titleField)
    expect(historyNow()).toEqual(onForm)
    expect(unloadPrevented()).toBe(true)

    // 그 뒤 뒤로가기도 다시 묻는다
    await historyGo(-1)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(historyNow()).toEqual(onForm)
    await press(button('머무르기'), 1)
    await settle()
    expect(formValues()).toEqual(drafted)

    // 저장: 한 번 쓰고, 폼 항목(순번 1)을 새 곡 뷰어 주소로 바꾼다(미뤄지지 않는다)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await press(button('저장'), 1)
    await settle()
    expect(songWrites(setItem)).toBe(1)
    expect(viewerTitle()).toBe(draft.title)
    expect(window.location.hash.startsWith('#/song/')).toBe(true)
    expect(window.history.state).toEqual({ idx: 1, fromList: true })
  })

  it("같은 해시·순번 항목이 둘인 기록(h4)에서 초안 → 기록 목록으로 B → 나가기: 가장 최근 도착 항목 A(목록, 순번 2)로 간다(쓰기 0회)", async () => {
    await mountApp(QA_SONGS)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await reachH4Draft({ title: '겹친 기록 초안', lyrics: '겹친 기록 가사' })
    const go = vi.spyOn(window.history, 'go')

    await historyGo(2)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    await press(button('나가기'), 1)
    await settle()
    expect(openDialog()).toBeNull()
    expect(isList()).toBe(true)
    expect(historyNow()).toMatchObject({ hash: '#/', state: { idx: 2 } })
    expect(go.mock.calls).toEqual([[2], [-1], [-1], [1]])
    expect(songWrites(setItem)).toBe(0)
  })

  it("멈춘 채(같은 순번·다른 주소 도착) 대화상자가 열린 동안 폼 항목으로 돌아온 뒤 나가기: 폼을 떠나 목록으로 가고(쓰기 0회), 버린 초안은 다시 묻지 않는다", async () => {
    await mountApp(QA_SONGS)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await press(button('곡 추가'), 1)
    // 멈춤은 순번이 위치와 어긋난 기록에서만 생긴다. '#/new'(순번 1) 뒤에 곡 A(순번 0)·곡 B(순번 1)를 직접 쌓고 폼 항목으로
    // 돌아온다(앱은 모르는 항목이고, 폼 항목은 확정 항목 그대로라 아무 일도 없다)
    window.history.pushState({ idx: 0 }, '', '#/song/A')
    window.history.pushState({ idx: 1 }, '', '#/song/B')
    await historyGo(-2)
    const onForm = historyNow()
    expect(onForm).toMatchObject({ hash: '#/new', state: { idx: 1, fromList: true } })
    await type('곡 제목', '멈춤 뒤 버릴 초안')
    const go = vi.spyOn(window.history, 'go')

    // 곡 A로 앞으로 → 막고 go(+1)로 되돌리면 곡 B(같은 순번·다른 주소)에 닿아 멈춘다(기록을 더 움직이지 않는다)
    window.history.forward()
    await settle()
    expect(go.mock.calls).toEqual([[1]])
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(historyNow()).toMatchObject({ hash: '#/song/B', state: { idx: 1 } })
    expect(formValues()['곡 제목']).toBe('멈춤 뒤 버릴 초안')

    // 대화상자가 열린 채 기록 목록 등으로 폼 항목(두 칸 뒤)에 돌아온다: 멈춤이 풀린다(새로 묻지 않고 대화상자는 그대로)
    await historyGo(-2)
    expect(historyNow()).toEqual(onForm)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)

    // 나가기: 폼 항목을 다시 받아들이지 않고 '취소'처럼 떠난다(목록에서 연 신규 폼이라 history.back()으로 목록)
    await press(button('나가기'), 1)
    await settle()
    expect(openDialog()).toBeNull()
    expect(isList()).toBe(true)
    expect(historyNow()).toEqual({ hash: '#/', state: { idx: 0 }, length: onForm.length })
    expect(unloadPrevented()).toBe(false)
    expect(go.mock.calls).toEqual([[1], [-2]])

    // 버린 초안은 다시 묻지 않는다: 앞으로 가면 그 항목의 폼이 빈 값으로 새로 시작하고, 다시 뒤로 가도 묻지 않는다
    await historyGo(1)
    expect(openDialog()).toBeNull()
    expect(historyNow()).toEqual(onForm)
    expect(formValues()).toEqual(EMPTY_FORM)
    expect(unloadPrevented()).toBe(false)
    await historyGo(-1)
    expect(openDialog()).toBeNull()
    expect(isList()).toBe(true)
    expect(songWrites(setItem)).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// 7) 멈춤 중 앱 이동·겹친 항목에 닿은 앱 뒤로
// ---------------------------------------------------------------------------

describe('멈춤 중 폼을 떠나는 앱 이동과 겹친 항목에 닿은 앱 뒤로: 목적지 화면에 가고(주소 = 화면), 그곳에서 쓴 초안도 다시 묻는다', () => {
  // 10차(803a1a3)에는 멈춤 중 저장·취소가 폼 항목 기준으로 움직였다. 신규 저장은 멈춘 칸에 폼의 순번과 fromList를 써서
  // 순번이 위치와 어긋났고(그 뒤 되돌리기 go가 기록 끝을 넘어 '나가기'·저장 뒤 이동이 반응하지 않음, 순번 차 0 막기가
  // 겹친 항목을 만듦), 취소는 멈춘 칸에서 history.back()을 불러 멈춘 칸의 앞 항목(다른 곡 뷰어 등)으로 갔다. 앱이 부른
  // history.back()이 폼 항목과 해시·순번이 같은 항목에 닿으면 확정 항목으로 보고 무시해, 이탈 확인이 꺼진 폼에 남은 채
  // 그 뒤 입력이 다음 뒤로가기에 묻지 않고 사라졌다(11차 V2-N1·V5-10-N1·V5-10-N2·V2-N2·V2-N3)

  const LEAVE_TEXT = '작성 중인 내용이 사라집니다. 나가시겠습니까?'

  type GoSpy = { mockImplementationOnce(impl: (delta?: number) => void): unknown }

  /**
   * 라우터가 부를 되돌리기 history.go() 일곱 번(첫 차단 1번 + 다시 막기 한도 6번)을 삼킨다. 주 스레드가 바쁜 동안 사용자가
   * 여러 번 누른 이동이 되돌리기보다 먼저 도착하는 순서를 흉내 낸다(6)의 backTwiceWhileRestoring과 같은 방법)
   */
  function swallowRestores(go: GoSpy): void {
    for (let i = 0; i < 7; i += 1) go.mockImplementationOnce(() => {})
  }

  /** 사용자의 한 칸 이동(뒤로·앞으로)을 차례로 보낸다. 이동마다 도착과 라우터 처리가 끝날 때까지 처리한다 */
  async function steps(...moves: ('back' | 'forward')[]): Promise<void> {
    for (const move of moves) {
      if (move === 'back') window.history.back()
      else window.history.forward()
      await settle()
    }
  }

  /** 같은 해시의 state 없는 새 항목을 쌓고 popstate만 보낸다(같은 주소를 새 항목으로 다시 연 것. 점검표 10절 R3-3) */
  async function reopenSameAddress(hash: string): Promise<void> {
    await act(async () => {
      window.history.pushState(null, '', hash)
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
    })
    await settle()
  }

  it('멈춤 사슬(신규): 멈춤 → 머무르기 → 저장하면 새 곡 뷰어가 멈춘 칸을 그 칸의 순번으로 대신한다(주소 = 화면). 그 곡 수정 → 입력 → 기록 목록으로 두 칸 앞 고르기 → 묻는다 → 머무르기는 그대로 → 같은 이동 → 나가기 → 고른 항목(첫 #/new)의 빈 폼이고 그곳 입력도 다시 묻는다', async () => {
    await mountApp(QA_SONGS)
    await press(button('곡 추가'), 1)
    await openAddress('#/song/A')
    expect(viewerTitle()).toBe('유리별')
    await openAddress('#/')
    await press(button('곡 추가'), 1)
    // 기록: '#/' 0, '#/new' 1, '#/song/A' 2, '#/' 3, '#/new' 4(지금)
    const onForm = historyNow()
    expect(onForm).toMatchObject({ hash: '#/new', state: { idx: 4, fromList: true } })
    await type('곡 제목', '멈춤 중 새 곡')
    await type('가사', '새 가사 1\n새 가사 2')
    const draft = { ...EMPTY_FORM, '곡 제목': '멈춤 중 새 곡', 가사: '새 가사 1\n새 가사 2' }
    const go = vi.spyOn(window.history, 'go')
    const back = vi.spyOn(window.history, 'back')

    // 바쁜 동안 뒤로·앞으로를 오간다: 첫 도착('#/' 3)을 막고, 그 뒤 도착마다 다시 막다가 한도를 넘은 '#/song/A'(2)에서 멈춘다
    swallowRestores(go)
    await steps('back', 'back', 'forward', 'back', 'forward', 'back', 'forward', 'back')
    expect(go).toHaveBeenCalledTimes(7)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(formValues()).toEqual(draft)
    expect(historyNow()).toEqual({ hash: '#/song/A', state: { idx: 2 }, length: onForm.length })

    await press(button('머무르기'), 1)
    await settle()
    expect(openDialog()).toBeNull()
    expect(formValues()).toEqual(draft)

    // 저장: 한 번 쓰고, 멈춘 칸(순번 2)을 그 칸의 순번 그대로 새 곡 뷰어 주소로 바꾼다(표시 없음, history.back 없음)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const appBacksBefore = back.mock.calls.length
    await press(button('저장'), 1)
    await settle()
    expect(songWrites(setItem)).toBe(1)
    expect(viewerTitle()).toBe('멈춤 중 새 곡')
    const viewerHash = window.location.hash
    expect(viewerHash.startsWith('#/song/')).toBe(true)
    expect(viewerHash).not.toBe('#/song/A')
    expect(historyNow()).toEqual({ hash: viewerHash, state: { idx: 2 }, length: onForm.length })
    expect(back.mock.calls.length).toBe(appBacksBefore)

    // 새 곡 수정 → 입력. 기록: '#/' 0, '#/new' 1, 새 곡 뷰어 2, 수정 폼 3(지금). 순번이 위치와 같다
    await press(button('곡 수정'), 1)
    expect(historyNow()).toMatchObject({ hash: viewerHash.replace('#/song/', '#/edit/'), state: { idx: 3, fromViewer: true } })
    await type('곡 제목', '멈춤 중 새 곡 (고침)')
    const onEdit = historyNow()
    go.mockClear()

    // 기록 목록에서 두 칸 앞('#/new' 1)을 고른다 → 막고 두 칸 되돌려 수정 폼 항목에 돌아온다 → 묻는다 → 머무르기
    await historyGo(-2)
    expect(go.mock.calls).toEqual([[-2], [2]])
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(historyNow()).toEqual(onEdit)
    await press(button('머무르기'), 1)
    await settle()
    expect(openDialog()).toBeNull()
    expect(formValues()['곡 제목']).toBe('멈춤 중 새 곡 (고침)')
    expect(historyNow()).toEqual(onEdit)

    // 같은 이동 → 나가기: 고른 항목에 도착하고 그 항목의 폼(빈 값)으로 새로 시작한다
    await historyGo(-2)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    await press(button('나가기'), 1)
    await settle()
    expect(openDialog()).toBeNull()
    expect(historyNow()).toEqual({ hash: '#/new', state: { idx: 1, fromList: true }, length: onEdit.length })
    expect(formValues()).toEqual(EMPTY_FORM)

    // 그곳에서 쓴 초안도 이탈 확인이 지킨다
    await type('곡 제목', '고른 항목에서 쓴 초안')
    expect(unloadPrevented()).toBe(true)
    await historyGo(-1)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(formValues()['곡 제목']).toBe('고른 항목에서 쓴 초안')
    expect(historyNow()).toEqual({ hash: '#/new', state: { idx: 1, fromList: true }, length: onEdit.length })
    expect(songWrites(setItem)).toBe(1)
  })

  it('멈춤 사슬(멈춘 칸이 폼 바로 앞 목록): 멈춤 → 머무르기 → 저장 → 새 곡 뷰어(그 칸의 순번) → 앞으로 남은 폼 항목은 빈 폼으로 새로 시작하고 입력하면 뒤로가기에 묻는다. 그곳의 취소 → 나가기는 폼을 떠나 바로 앞 항목(새 곡 뷰어)으로 가고, 다시 앞으로 가 쓴 초안도 묻는다', async () => {
    await mountApp(QA_SONGS)
    await press(card('A'), 1)
    await openAddress('#/')
    await press(button('곡 추가'), 1)
    // 기록: '#/' 0, '#/song/A' 1, '#/' 2, '#/new' 3(지금)
    const onForm = historyNow()
    expect(onForm).toMatchObject({ hash: '#/new', state: { idx: 3, fromList: true } })
    await type('곡 제목', '첫 초안')
    await type('가사', '첫 가사')
    const go = vi.spyOn(window.history, 'go')

    // 기록 목록으로 두 칸 앞(곡 A)을 고른 뒤 바쁜 동안 앞으로·뒤로를 오간다: 한도를 넘은 '#/'(2)에서 멈춘다
    window.history.go(-2)
    swallowRestores(go)
    await settle()
    await steps('forward', 'back', 'forward', 'back', 'forward', 'back', 'forward')
    expect(go.mock.calls).toEqual([[-2], [2], [1], [2], [1], [2], [1], [2]])
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(formValues()).toEqual({ ...EMPTY_FORM, '곡 제목': '첫 초안', 가사: '첫 가사' })
    expect(historyNow()).toEqual({ hash: '#/', state: { idx: 2 }, length: onForm.length })

    await press(button('머무르기'), 1)
    await settle()
    // 여기부터 history.back()은 앱이 부른 것만 센다(위의 사용자 이동은 세지 않는다)
    const back = vi.spyOn(window.history, 'back')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await press(button('저장'), 1)
    await settle()
    expect(songWrites(setItem)).toBe(1)
    expect(viewerTitle()).toBe('첫 초안')
    const viewerHash = window.location.hash
    expect(viewerHash.startsWith('#/song/')).toBe(true)
    // 멈춘 칸('#/' 2)이 새 곡 뷰어가 된다. 폼 항목('#/new' 3)은 앞으로 항목으로 남는다
    expect(historyNow()).toEqual({ hash: viewerHash, state: { idx: 2 }, length: onForm.length })
    expect(back).not.toHaveBeenCalled()

    // 앞으로: 남은 폼 항목에 도착해 그 항목의 폼(빈 값)으로 새로 시작한다(버린 초안이 되살아나지 않는다)
    await historyGo(1)
    expect(openDialog()).toBeNull()
    expect(historyNow()).toEqual(onForm)
    expect(formValues()).toEqual(EMPTY_FORM)
    await type('곡 제목', '두 번째 초안')
    await historyGo(-1)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(historyNow()).toEqual(onForm)
    await press(button('머무르기'), 1)
    await settle()
    expect(formValues()['곡 제목']).toBe('두 번째 초안')

    // 앞으로(더 갈 항목이 없다) → 취소 → 나가기: 폼을 떠난다. 폼 항목의 fromList 표시는 그대로라 history.back()으로
    // 바로 앞 항목(이제 새 곡 뷰어)에 간다
    await historyGo(1)
    expect(historyNow()).toEqual(onForm)
    await press(button('취소'), 1)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    await press(button('나가기'), 1)
    await settle()
    expect(back).toHaveBeenCalledTimes(1)
    expect(openDialog()).toBeNull()
    expect(viewerTitle()).toBe('첫 초안')
    expect(historyNow()).toEqual({ hash: viewerHash, state: { idx: 2 }, length: onForm.length })
    expect(unloadPrevented()).toBe(false)
    expect(songWrites(setItem)).toBe(1)

    // 다시 앞으로 가 쓴 초안도 이탈 확인이 지킨다
    await historyGo(1)
    expect(formValues()).toEqual(EMPTY_FORM)
    await type('곡 제목', '세 번째 초안')
    await historyGo(-1)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(formValues()['곡 제목']).toBe('세 번째 초안')
    expect(historyNow()).toEqual(onForm)
  })

  it('같은 주소를 다시 열어 겹친 신규 폼(#/new 순번 1이 둘)에서 취소 → 나가기: 목록으로 간다(앱 뒤로가 닿은 겹친 항목을 목록 주소로 바꾼다). 그 뒤 곡 추가 → 입력 → 뒤로 → 다시 묻는다(쓰기 0회)', async () => {
    await mountApp(QA_SONGS)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await press(button('곡 추가'), 1)
    await reopenSameAddress('#/new')
    expect(historyNow()).toMatchObject({ hash: '#/new', state: { idx: 1, fromList: true } })
    const length = window.history.length
    await type('곡 제목', '겹친 기록 초안')
    const back = vi.spyOn(window.history, 'back')

    await press(button('취소'), 1)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    await press(button('나가기'), 1)
    await settle()
    expect(back).toHaveBeenCalledTimes(1)
    expect(openDialog()).toBeNull()
    expect(isList()).toBe(true)
    expect(historyNow()).toEqual({ hash: '#/', state: { idx: 1 }, length })
    expect(unloadPrevented()).toBe(false)

    await press(button('곡 추가'), 1)
    expect(historyNow()).toMatchObject({ hash: '#/new', state: { idx: 2, fromList: true } })
    expect(formValues()).toEqual(EMPTY_FORM)
    await type('곡 제목', '다시 연 곡 추가 초안')
    expect(unloadPrevented()).toBe(true)
    await historyGo(-1)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(formValues()['곡 제목']).toBe('다시 연 곡 추가 초안')
    expect(historyNow()).toMatchObject({ hash: '#/new', state: { idx: 2, fromList: true } })
    expect(songWrites(setItem)).toBe(0)
  })

  it('같은 주소를 다시 열어 겹친 수정 폼(뷰어에서 연 #/edit/A 순번 2가 둘)에서 취소 → 나가기: 곡 A 뷰어로 간다. 그 뒤 곡 수정 → 입력 → 뒤로 → 다시 묻는다(쓰기 0회)', async () => {
    await mountApp(QA_SONGS)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await press(card('A'), 1)
    await press(button('곡 수정'), 1)
    await reopenSameAddress('#/edit/A')
    expect(historyNow()).toMatchObject({ hash: '#/edit/A', state: { idx: 2, fromViewer: true } })
    const length = window.history.length
    await type('곡 제목', '유리별 (겹친 기록 초안)')
    const back = vi.spyOn(window.history, 'back')

    await press(button('취소'), 1)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    await press(button('나가기'), 1)
    await settle()
    expect(back).toHaveBeenCalledTimes(1)
    expect(openDialog()).toBeNull()
    expect(viewerTitle()).toBe('유리별')
    expect(historyNow()).toEqual({ hash: '#/song/A', state: { idx: 2 }, length })
    expect(unloadPrevented()).toBe(false)

    await press(button('곡 수정'), 1)
    expect(historyNow()).toMatchObject({ hash: '#/edit/A', state: { idx: 3, fromViewer: true } })
    expect(formValues()).toEqual({ ...EMPTY_FORM, '곡 제목': '유리별', 가사: '유리별 가사\n반딧불' })
    await type('곡 제목', '유리별 (다시 연 수정 초안)')
    await historyGo(-1)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(formValues()['곡 제목']).toBe('유리별 (다시 연 수정 초안)')
    expect(historyNow()).toMatchObject({ hash: '#/edit/A', state: { idx: 3, fromViewer: true } })
    expect(songWrites(setItem)).toBe(0)
    expect(stored('A')).toEqual(SONG_A)
  })

  it('겹친 신규 폼 기록(곡 추가 D와 같은 주소 다시 열기 F)에서 바쁜 동안 뒤로 여러 번 → 멈춤 → 확인을 연 채 기록 목록으로 F에 돌아와 나가기: 폼을 떠나 목록으로 간다. 그 뒤 곡 추가 → 입력 → 뒤로 → 다시 묻는다(쓰기 0회)', async () => {
    await mountApp(QA_SONGS)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await press(card('A'), 1)
    await openAddress('#/')
    await press(button('곡 추가'), 1)
    await reopenSameAddress('#/new')
    // 기록: '#/' 0, '#/song/A' 1, '#/' 2, '#/new' 3(D), '#/new' 3(F, 지금)
    const onForm = historyNow()
    expect(onForm).toMatchObject({ hash: '#/new', state: { idx: 3, fromList: true } })
    await type('곡 제목', '겹친 기록 초안')
    const go = vi.spyOn(window.history, 'go')

    // 첫 뒤로는 D(F와 해시·순번이 같다)에 닿아 확정 항목으로 보고 아무것도 하지 않는다. 그다음 도착('#/' 2)부터 막고,
    // 다시 막다가 한도를 넘은 곡 A 뷰어(1)에서 멈춘다
    swallowRestores(go)
    await steps('back', 'back', 'back', 'forward', 'back', 'forward', 'back', 'forward', 'back')
    expect(go).toHaveBeenCalledTimes(7)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(formValues()['곡 제목']).toBe('겹친 기록 초안')
    expect(historyNow()).toEqual({ hash: '#/song/A', state: { idx: 1, fromList: true }, length: onForm.length })

    // 확인을 연 채 기록 목록으로 F(세 칸 앞)를 고른다: 확정 항목에 돌아와 멈춤이 풀린다(확인은 그대로)
    await historyGo(3)
    expect(historyNow()).toEqual(onForm)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)

    // 나가기: 앱의 '취소'처럼 history.back()으로 떠나고, 닿은 D(폼 항목과 해시·순번이 같다)를 목록 주소로 바꾼다
    const back = vi.spyOn(window.history, 'back')
    await press(button('나가기'), 1)
    await settle()
    expect(back).toHaveBeenCalledTimes(1)
    expect(openDialog()).toBeNull()
    expect(isList()).toBe(true)
    expect(historyNow()).toEqual({ hash: '#/', state: { idx: 3 }, length: onForm.length })
    expect(unloadPrevented()).toBe(false)

    await press(button('곡 추가'), 1)
    expect(historyNow()).toMatchObject({ hash: '#/new', state: { idx: 4, fromList: true } })
    expect(formValues()).toEqual(EMPTY_FORM)
    await type('곡 제목', '목록에서 다시 연 초안')
    await historyGo(-1)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(formValues()['곡 제목']).toBe('목록에서 다시 연 초안')
    expect(songWrites(setItem)).toBe(0)
  })

  /**
   * 목록 → 곡 A → 주소 '#/song/B' → 주소 '#/' → 곡 추가 → 초안 → 바쁜 동안 뒤로·앞으로를 오가 곡 B 뷰어(순번 2)에서
   * 멈춘 뒤 머무르기까지. 폼 항목('#/new' 4)의 바로 앞 항목은 목록('#/' 3)이고, 멈춘 칸의 바로 앞 항목은 곡 A 뷰어다
   */
  async function holdNewForm(): Promise<{ onForm: ReturnType<typeof historyNow> }> {
    await press(card('A'), 1)
    await openAddress('#/song/B')
    await openAddress('#/')
    await press(button('곡 추가'), 1)
    const onForm = historyNow()
    expect(onForm).toMatchObject({ hash: '#/new', state: { idx: 4, fromList: true } })
    await type('곡 제목', '멈춤 중 새 곡')
    await type('가사', '멈춤 중 새 가사')
    const go = vi.spyOn(window.history, 'go')
    swallowRestores(go)
    await steps('back', 'back', 'forward', 'back', 'forward', 'back', 'forward', 'back')
    expect(go).toHaveBeenCalledTimes(7)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(historyNow()).toEqual({ hash: '#/song/B', state: { idx: 2 }, length: onForm.length })
    await press(button('머무르기'), 1)
    await settle()
    expect(formValues()['곡 제목']).toBe('멈춤 중 새 곡')
    return { onForm }
  }

  /**
   * 목록 → 곡 B → 주소 '#/' → 곡 A → 곡 수정 → 초안 → 바쁜 동안 뒤로·앞으로를 오가 목록(순번 2)에서 멈춘 뒤 머무르기까지.
   * 수정 폼('#/edit/A' 4)의 바로 앞 항목은 곡 A 뷰어('#/song/A' 3)이고, 멈춘 칸의 바로 앞 항목은 곡 B 뷰어다
   */
  async function holdEditForm(): Promise<{ onForm: ReturnType<typeof historyNow> }> {
    await press(card('B'), 1)
    await openAddress('#/')
    await press(card('A'), 1)
    await press(button('곡 수정'), 1)
    const onForm = historyNow()
    expect(onForm).toMatchObject({ hash: '#/edit/A', state: { idx: 4, fromViewer: true } })
    await type('곡 제목', '유리별 (멈춤 중 고침)')
    const go = vi.spyOn(window.history, 'go')
    swallowRestores(go)
    await steps('back', 'back', 'forward', 'back', 'forward', 'back', 'forward', 'back')
    expect(go).toHaveBeenCalledTimes(7)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(historyNow()).toEqual({ hash: '#/', state: { idx: 2 }, length: onForm.length })
    await press(button('머무르기'), 1)
    await settle()
    expect(formValues()['곡 제목']).toBe('유리별 (멈춤 중 고침)')
    return { onForm }
  }

  it('멈춤 중 신규 폼(목록에서 연) 취소 → 나가기: 목록으로 간다(멈춘 칸을 그 칸의 순번 그대로 목록 주소로, history.back 없음). 그 뒤 곡 추가 → 입력 → 뒤로 → 다시 묻는다(쓰기 0회)', async () => {
    await mountApp(QA_SONGS)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const { onForm } = await holdNewForm()
    const back = vi.spyOn(window.history, 'back')

    await press(button('취소'), 1)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    await press(button('나가기'), 1)
    await settle()
    expect(back).not.toHaveBeenCalled()
    expect(openDialog()).toBeNull()
    expect(isList()).toBe(true)
    expect(historyNow()).toEqual({ hash: '#/', state: { idx: 2 }, length: onForm.length })
    expect(unloadPrevented()).toBe(false)

    await press(button('곡 추가'), 1)
    expect(historyNow()).toMatchObject({ hash: '#/new', state: { idx: 3, fromList: true } })
    expect(formValues()).toEqual(EMPTY_FORM)
    await type('곡 제목', '목록에서 다시 연 초안')
    await historyGo(-1)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(formValues()['곡 제목']).toBe('목록에서 다시 연 초안')
    expect(songWrites(setItem)).toBe(0)
  })

  it('멈춤 중 신규 폼 저장: 새 곡 뷰어로 간다(멈춘 칸을 그 칸의 순번 그대로 새 곡 주소로, 표시 없음, history.back 없음). 남은 폼 항목에 가면 빈 폼으로 새로 시작하고 묻지 않고 돌아온다', async () => {
    await mountApp(QA_SONGS)
    const { onForm } = await holdNewForm()
    const back = vi.spyOn(window.history, 'back')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')

    await press(button('저장'), 1)
    await settle()
    expect(songWrites(setItem)).toBe(1)
    expect(back).not.toHaveBeenCalled()
    expect(viewerTitle()).toBe('멈춤 중 새 곡')
    const viewerHash = window.location.hash
    expect(viewerHash.startsWith('#/song/')).toBe(true)
    expect(viewerHash).not.toBe('#/song/B')
    expect(historyNow()).toEqual({ hash: viewerHash, state: { idx: 2 }, length: onForm.length })

    // 기록 목록으로 두 칸 앞(남은 폼 항목 '#/new' 4)에 가면 그 항목의 폼(빈 값)으로 새로 시작한다(확인 없음)
    await historyGo(2)
    expect(openDialog()).toBeNull()
    expect(historyNow()).toEqual(onForm)
    expect(formValues()).toEqual(EMPTY_FORM)
    expect(unloadPrevented()).toBe(false)
    await historyGo(-2)
    expect(openDialog()).toBeNull()
    expect(viewerTitle()).toBe('멈춤 중 새 곡')
    expect(historyNow()).toEqual({ hash: viewerHash, state: { idx: 2 }, length: onForm.length })
    expect(songWrites(setItem)).toBe(1)
  })

  it('멈춤 중 뷰어에서 연 수정 폼 취소 → 나가기: 그 곡(A) 뷰어로 간다(멈춘 칸을 그 칸의 순번 그대로 곡 A 주소로, history.back 없음). 그 뒤 곡 수정 → 입력 → 뒤로 → 다시 묻는다(쓰기 0회)', async () => {
    await mountApp(QA_SONGS)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const { onForm } = await holdEditForm()
    const back = vi.spyOn(window.history, 'back')

    await press(button('취소'), 1)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    await press(button('나가기'), 1)
    await settle()
    expect(back).not.toHaveBeenCalled()
    expect(openDialog()).toBeNull()
    expect(viewerTitle()).toBe('유리별')
    expect(historyNow()).toEqual({ hash: '#/song/A', state: { idx: 2 }, length: onForm.length })
    expect(unloadPrevented()).toBe(false)

    await press(button('곡 수정'), 1)
    expect(historyNow()).toMatchObject({ hash: '#/edit/A', state: { idx: 3, fromViewer: true } })
    expect(formValues()).toEqual({ ...EMPTY_FORM, '곡 제목': '유리별', 가사: '유리별 가사\n반딧불' })
    await type('곡 제목', '유리별 (다시 연 수정 초안)')
    await historyGo(-1)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(formValues()['곡 제목']).toBe('유리별 (다시 연 수정 초안)')
    expect(songWrites(setItem)).toBe(0)
    expect(stored('A')).toEqual(SONG_A)
  })

  it('멈춤 중 뷰어에서 연 수정 폼 저장: 그 곡(A) 뷰어로 간다(멈춘 칸을 그 칸의 순번 그대로 곡 A 주소로, history.back 없음). 뒤로가면 멈춘 칸의 앞 항목(곡 B 뷰어)이다', async () => {
    await mountApp(QA_SONGS)
    const { onForm } = await holdEditForm()
    const back = vi.spyOn(window.history, 'back')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')

    await press(button('저장'), 1)
    await settle()
    expect(songWrites(setItem)).toBe(1)
    expect(stored('A')?.title).toBe('유리별 (멈춤 중 고침)')
    expect(back).not.toHaveBeenCalled()
    expect(viewerTitle()).toBe('유리별 (멈춤 중 고침)')
    expect(historyNow()).toEqual({ hash: '#/song/A', state: { idx: 2 }, length: onForm.length })

    await historyGo(-1)
    expect(openDialog()).toBeNull()
    expect(viewerTitle()).toBe('Glass Moon')
    expect(historyNow()).toMatchObject({ hash: '#/song/B', state: { idx: 1, fromList: true } })
    expect(songWrites(setItem)).toBe(1)
  })
})

describe('확인 창이 열린 동안 같은 주소 다시 열기, 되돌리는 중 문서를 떠나는 이동·주소창 입력: 나가기·저장·취소가 폼을 떠나고(주소 = 화면), 그 뒤 초안도 다시 묻는다', () => {
  // 11차 비판 검토(C1)가 헤드리스 Chromium에서 재현한 경로를 jsdom 앱 전체로 다시 만든다. 그 전에는 셋 다 '나가기'(또는
  // 저장, 취소 → 나가기) 뒤 폼이 이탈 확인이 꺼진 채 남아 그 뒤 입력이 묻지 않고 사라졌다.
  // - 확인 창이 열린 동안 같은 주소를 새 항목으로 다시 열고 나가기: 나가기의 go가 원래 폼 항목에 닿아 아무 일도 하지 않았다(C1-1)
  // - 바쁜 동안 뒤로 두 번, 둘째가 앱 앞의 다른 문서: 되돌리기 go가 오지 않아 나가기·저장이 계속 미뤄졌다(C1-3)
  // - 바쁜 동안 뒤로와 주소 입력: 순번 틈 때문에 나중에 막은 이동의 되돌리기가 기록 끝을 넘어 나가기가 미뤄졌다(C1-2)
  // 되돌리기 go가 오지 않는 순서는 jsdom이 만들지 못하므로 그 호출 하나를 삼켜 흉내 낸다

  const LEAVE_TEXT = '작성 중인 내용이 사라집니다. 나가시겠습니까?'

  /** 같은 해시의 state 없는 새 항목을 쌓고 popstate만 보낸다(같은 주소를 새 항목으로 다시 연 것. 점검표 10절 R3-3) */
  async function reopenSameAddress(hash: string): Promise<void> {
    await act(async () => {
      window.history.pushState(null, '', hash)
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
    })
    await settle()
  }

  /**
   * 곡 추가 → 초안 → 바쁜 동안 뒤로 두 번(둘째는 앱 앞의 다른 문서). 첫 도착(목록)을 막은 되돌리기 go(1)은 오지 않고(삼킴),
   * 둘째 뒤로가 문서를 떠나며 beforeunload를 보낸 뒤 첫 도착의 hashchange가 온다(헤드리스 Chromium에서 잰 순서)
   */
  async function backTwiceToOtherDocument(): Promise<{ go: { mock: { calls: unknown[][] } } }> {
    await press(button('곡 추가'), 1)
    await type('곡 제목', '다른 문서로 가는 뒤로 전 초안')
    await type('가사', '다른 문서 가사')
    const go = vi.spyOn(window.history, 'go')
    go.mockImplementationOnce(() => {})
    window.history.back()
    await settle()
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    // 폼의 이탈 확인이 브라우저 확인을 띄운다(사용자는 남기를 골랐다고 본다. 문서는 그대로다)
    expect(unloadPrevented()).toBe(true)
    await act(async () => {
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    await settle()
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(formValues()['곡 제목']).toBe('다른 문서로 가는 뒤로 전 초안')
    expect(historyNow()).toMatchObject({ hash: '#/', state: { idx: 0 } })
    expect(go.mock.calls).toEqual([[1]])
    return { go }
  }

  it('뷰어에서 연 수정 폼 초안 → 뒤로(묻는다) → 확인 창을 둔 채 같은 주소(#/edit/A)를 새 항목으로 다시 열기 → 나가기: 곡 A 뷰어로 간다. 그 뒤 곡 수정 → 입력 → 뒤로 → 다시 묻는다(쓰기 0회)', async () => {
    await mountApp(QA_SONGS)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await press(card('A'), 1)
    await press(button('곡 수정'), 1)
    await type('곡 제목', '유리별 (확인 창 중 다시 연 초안)')
    await historyGo(-1)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(historyNow()).toMatchObject({ hash: '#/edit/A', state: { idx: 2, fromViewer: true } })

    await reopenSameAddress('#/edit/A')
    const length = window.history.length
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    await press(button('나가기'), 1)
    await settle()
    expect(openDialog()).toBeNull()
    expect(viewerTitle()).toBe('유리별')
    expect(historyNow()).toEqual({ hash: '#/song/A', state: { idx: 2 }, length })
    expect(unloadPrevented()).toBe(false)

    await press(button('곡 수정'), 1)
    expect(historyNow()).toMatchObject({ hash: '#/edit/A', state: { idx: 3, fromViewer: true } })
    expect(formValues()).toEqual({ ...EMPTY_FORM, '곡 제목': '유리별', 가사: '유리별 가사\n반딧불' })
    await type('곡 제목', '유리별 (다시 연 수정 초안)')
    expect(unloadPrevented()).toBe(true)
    await historyGo(-1)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(formValues()['곡 제목']).toBe('유리별 (다시 연 수정 초안)')
    expect(songWrites(setItem)).toBe(0)
    expect(stored('A')).toEqual(SONG_A)
  })

  it('신규 폼 초안 → 바쁜 동안 뒤로 두 번(둘째는 앱 앞의 다른 문서): 묻고 그 자리(목록)에서 멈춘다. 나가기는 목록으로 가고 이탈 확인도 남지 않는다(쓰기 0회)', async () => {
    await mountApp(QA_SONGS)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const { go } = await backTwiceToOtherDocument()

    await press(button('나가기'), 1)
    await settle()
    expect(openDialog()).toBeNull()
    expect(isList()).toBe(true)
    expect(historyNow()).toMatchObject({ hash: '#/', state: { idx: 0 } })
    expect(unloadPrevented()).toBe(false)
    expect(go.mock.calls).toEqual([[1]])
    expect(songWrites(setItem)).toBe(0)
  })

  it('같은 멈춤에서 머무르기 → 저장: 한 번 쓰고 새 곡 뷰어로 간다(멈춘 칸을 그 칸의 순번 그대로 새 곡 주소로). 이탈 확인은 남지 않는다', async () => {
    await mountApp(QA_SONGS)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await backTwiceToOtherDocument()
    await press(button('머무르기'), 1)
    await settle()
    expect(formValues()['곡 제목']).toBe('다른 문서로 가는 뒤로 전 초안')

    await press(button('저장'), 1)
    await settle()
    expect(songWrites(setItem)).toBe(1)
    expect(viewerTitle()).toBe('다른 문서로 가는 뒤로 전 초안')
    const viewerHash = window.location.hash
    expect(viewerHash.startsWith('#/song/')).toBe(true)
    expect(window.history.state).toEqual({ idx: 0 })
    expect(unloadPrevented()).toBe(false)
  })

  it('목록 → 곡 B → 주소 #/ → 곡 A → 곡 수정 → 초안 → 바쁜 동안 뒤로와 주소 #/song/B 입력: 묻고 멈춘다(입력한 항목 순번 4 = 실제 위치). 나가기 → 곡 B → 곡 수정 → 입력 → 기록 목록으로 목록(#/ 순번 2) 고르기 → 묻고 폼으로 돌아온다 → 머무르기 → 취소 → 나가기: 곡 B 뷰어로 간다(쓰기 0회)', async () => {
    await mountApp(QA_SONGS)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await press(card('B'), 1)
    await openAddress('#/')
    await press(card('A'), 1)
    await press(button('곡 수정'), 1)
    expect(historyNow()).toMatchObject({ hash: '#/edit/A', state: { idx: 4, fromViewer: true } })
    await type('곡 제목', '유리별 (바쁜 동안 고침)')
    const go = vi.spyOn(window.history, 'go')
    go.mockImplementationOnce(() => {})
    window.history.back()
    await settle()
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)

    await openAddress('#/song/B')
    await settle()
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(formValues()['곡 제목']).toBe('유리별 (바쁜 동안 고침)')
    expect(historyNow()).toMatchObject({ hash: '#/song/B', state: { idx: 4 } })
    expect(go.mock.calls).toEqual([[1]])

    await press(button('나가기'), 1)
    await settle()
    expect(viewerTitle()).toBe('Glass Moon')
    expect(historyNow()).toMatchObject({ hash: '#/song/B', state: { idx: 4 } })

    await press(button('곡 수정'), 1)
    expect(historyNow()).toMatchObject({ hash: '#/edit/B', state: { idx: 5, fromViewer: true } })
    await type('곡 제목', 'Glass Moon (새 초안)')
    await historyGo(-3)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    expect(historyNow()).toMatchObject({ hash: '#/edit/B', state: { idx: 5, fromViewer: true } })
    expect(go.mock.calls).toEqual([[1], [-3], [3]])
    await press(button('머무르기'), 1)
    await settle()
    expect(formValues()['곡 제목']).toBe('Glass Moon (새 초안)')

    await press(button('취소'), 1)
    expect(openDialog()?.textContent).toContain(LEAVE_TEXT)
    await press(button('나가기'), 1)
    await settle()
    expect(openDialog()).toBeNull()
    expect(viewerTitle()).toBe('Glass Moon')
    expect(historyNow()).toMatchObject({ hash: '#/song/B', state: { idx: 4 } })
    expect(unloadPrevented()).toBe(false)
    expect(songWrites(setItem)).toBe(0)
  })
})
