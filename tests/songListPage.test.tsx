/**
 * 곡 목록 화면(SongListPage) 테스트 (vitest + jsdom). App 전체를 렌더해 실제 저장소(localStorage)·라우터와 함께
 * 실제 조작(검색창 입력·검색어 지우기·즐겨찾기만 보기·필터 초기화·별·카드)으로 확인한다.
 *
 * 1) 검색·필터 조작: X(검색어 지우기)는 검색어만, 필터 초기화는 검색어와 즐겨찾기만 보기를 함께 해제한다.
 *    공백뿐인 검색어로 바꾸면 전체에 일치한다(직전 결과를 남기지 않는다)
 * 2) 불러오기 문제(손상·접근 불가): 그 안내만 보이고 빈 목록 안내·첫 곡 등록·검색창·곡 추가는 없다
 * 3) 별: 저장소가 돌려준 곡으로 정렬한다. 저장하지 못하면 별·순서·저장값을 그대로 두고 그 카드 아래에 이유를 알린다
 *    (문구는 뷰어 즐겨찾기 실패와 같은 원천에서 온다)
 * 4) 곡이 0개가 되면 남아 있던 검색어·즐겨찾기만 보기를 비운다. 곡이 남아 있으면(결과 0건 포함) 그대로 둔다
 * 5) 스크롤: 검색어·즐겨찾기만 보기를 바꿀 때 목록 머리(결과 수)가 고정 검색창 밑에 숨어 있으면 올린다.
 *    별 실패 안내: 터치·마우스로 눌렀으면 스크롤하지 않고(누른 별이 제자리), 안내가 오른쪽 아래 '곡 추가' 버튼과 겹치는
 *    동안 그 버튼을 숨긴다. 키보드로 눌렀으면 안내가 보이게 스크롤한다.
 *    jsdom은 화면 배치를 계산하지 않으므로(모든 사각형이 0) 요소의 화면 위치를 테스트가 정하고 스크롤 여부·숨김만 본다.
 *    실제 스크롤 결과(멈춘 위치·가림)와 계산된 visibility는 Chromium 확인으로 넘긴다.
 *
 * 고정 데이터는 QA 판정표 2절의 표 값이다(저장 순서 A, B, C, D → 표시 순서 C, A, B, D, 모든 곡의 가사에 '반딧불').
 * 라우터 모듈 상태를 테스트마다 새로 시작하려고 App 모듈을 다시 불러온다(tests/appIntegration.test.tsx와 같은 방식).
 * jsdom에 없는 <dialog>.showModal·close와 scrollIntoView는 최소 동작으로 채운다. 쓰기 실패·손상 주입은 이 테스트 안에서만 쓴다.
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Song } from '../src/types/song.ts'

const SONGS_KEY = 'karaoke.songs.v1'
const NO_MATCH = '일치하는 곡이 없습니다'
const NO_SONGS = '저장된 곡이 없어요'

/** 모든 곡의 일반 가사. 검색 대상이 아닌 낱말 '반딧불'이 들어 있다 */
const LYRICS = '반딧불이 날아오르는 밤\n  반딧불 아래에서 노래해'

// QA 판정표 2절의 표 값 그대로. 번호가 빈 칸인 곡은 속성 자체가 없다
const SONG_A: Song = {
  id: 'A',
  title: '유리별',
  artist: 'Haru',
  tjNumber: '00123',
  kyNumber: '53001',
  lyrics: LYRICS,
  isFavorite: true,
  createdAt: 10,
  updatedAt: 100,
}
const SONG_B: Song = {
  id: 'B',
  title: 'Glass Moon',
  artist: '하루',
  tjNumber: '10020',
  kyNumber: '00541',
  lyrics: LYRICS,
  isFavorite: false,
  createdAt: 10,
  updatedAt: 400,
}
const SONG_C: Song = {
  id: 'C',
  title: '종이별',
  artist: 'Haru',
  kyNumber: '72009',
  lyrics: LYRICS,
  isFavorite: true,
  createdAt: 10,
  updatedAt: 300,
}
const SONG_D: Song = {
  id: 'D',
  title: '새벽길',
  artist: '미오',
  tjNumber: '81128',
  lyrics: LYRICS,
  isFavorite: false,
  createdAt: 10,
  updatedAt: 200,
}
/** 저장 순서 A, B, C, D */
const QA_SONGS = [SONG_A, SONG_B, SONG_C, SONG_D]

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

/** 곡 저장값을 그대로 넣는다(문자열이면 원문 그대로). 넣은 원문을 돌려준다 */
function seed(data: Song[] | string): string {
  const raw = typeof data === 'string' ? data : JSON.stringify({ initialized: true, songs: data })
  localStorage.setItem(SONGS_KEY, raw)
  return raw
}

/** 목록 주소에서 App을 연다(data가 있으면 먼저 저장값으로 넣는다). 라우터 모듈 상태를 새로 시작하려고 모듈을 다시 불러온다 */
async function mountApp(data?: Song[] | string): Promise<void> {
  if (data !== undefined) seed(data)
  window.history.replaceState(null, '', '#/')
  vi.resetModules()
  const App = (await import('../src/App.tsx')).default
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

/** 접근 가능한 이름(aria-label 또는 글자)이 정확히 같은 버튼들(대화상자 포함, 문서 전체) */
function buttons(name: string): HTMLButtonElement[] {
  return Array.from(document.querySelectorAll('button')).filter(
    (el) => (el.getAttribute('aria-label') ?? el.textContent?.trim()) === name,
  )
}

function button(name: string): HTMLButtonElement {
  const found = buttons(name)
  expect(found, `버튼 '${name}'`).toHaveLength(1)
  return found[0]
}

/** 목록 카드의 별 버튼(이름 '<곡 제목>, <가수> 즐겨찾기', 가수가 없으면 '<곡 제목> 즐겨찾기') */
function star(song: Song): HTMLButtonElement {
  const title = song.title.trim()
  const artist = song.artist.trim()
  return button(artist === '' ? `${title} 즐겨찾기` : `${title}, ${artist} 즐겨찾기`)
}

function favoritesOnlyToggle(): HTMLButtonElement {
  return button('즐겨찾기만 보기')
}

/** 목록 머리(즐겨찾기만 보기·결과 수 줄) */
function listHead(): HTMLElement {
  const head = favoritesOnlyToggle().parentElement
  if (!head) throw new Error('목록 머리 없음')
  return head
}

function searchInput(): HTMLInputElement {
  const found = Array.from(scope().querySelectorAll<HTMLInputElement>('input[type="search"]'))
  expect(found, '검색 입력').toHaveLength(1)
  expect(found[0].getAttribute('aria-label')).toBe('곡 검색')
  return found[0]
}

/** 결과 수(role="status") */
function statusText(): string | null {
  return scope().querySelector('[role="status"]')?.textContent ?? null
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

function alerts(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="alert"]'))
}

function isList(): boolean {
  return scope().querySelector('h1')?.textContent === '노래방 가사'
}

function rawSongs(): string | null {
  return localStorage.getItem(SONGS_KEY)
}

function stored(id: string): Song | undefined {
  const raw = rawSongs()
  if (raw === null) throw new Error('저장값 없음')
  return (JSON.parse(raw) as { songs: Song[] }).songs.find((song) => song.id === id)
}

/**
 * click 하나를 보낸다. detail은 브라우저가 붙이는 연속 횟수다(터치·마우스 1, 키보드 Enter·Space 0).
 * 마우스로 누르거나 키보드로 누를 때처럼 누르는 요소에 먼저 포커스를 준다
 */
async function press(el: HTMLElement, detail: 0 | 1): Promise<void> {
  await act(async () => {
    el.focus()
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail, button: 0 }))
  })
}

/** 실제 입력처럼 값을 넣는다(React가 보는 input 이벤트). 입력창에 먼저 포커스를 준다 */
async function typeInto(el: HTMLInputElement | HTMLTextAreaElement, value: string): Promise<void> {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  if (!setter) throw new Error('value setter 없음')
  await act(async () => {
    el.focus()
    setter.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

/** 목록 검색창에 입력한다 */
async function typeSearch(value: string): Promise<void> {
  await typeInto(searchInput(), value)
}

/** 폼 입력란(라벨 글자로 찾는다)에 입력한다 */
async function typeField(label: string, value: string): Promise<void> {
  const labelEl = Array.from(scope().querySelectorAll('label')).find((el) => el.textContent === label)
  const el = labelEl?.control
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) throw new Error(`입력 '${label}' 없음`)
  await typeInto(el, value)
}

function songWrites(spy: { mock: { calls: unknown[][] } }): number {
  return spy.mock.calls.filter(([key]) => key === SONGS_KEY).length
}

/** 곡 저장값 쓰기만 예외를 던지게 한다(용량 초과). 다른 키는 그대로 쓴다 */
function failSongWrites() {
  const original = Storage.prototype.setItem
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(
    this: Storage,
    key: string,
    value: string,
  ) {
    if (key === SONGS_KEY) throw new DOMException('full', 'QuotaExceededError')
    original.call(this, key, value)
  })
}

/** 저장소 읽기가 모두 예외를 던지게 한다(사생활 보호 모드·사이트 데이터 차단 등) */
function blockReads() {
  return vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('denied', 'SecurityError')
  })
}

/** 화면 사각형(뷰포트 기준 px) */
interface Rect {
  top: number
  bottom: number
  left: number
  right: number
}

/**
 * 화면 배치를 흉내 낸다. place가 돌려준 요소만 그 위치에 있고, 나머지는 jsdom 기본값(모두 0)이다.
 * 요소는 다시 그려져도 찾을 수 있게 구조로 가린다(isListHead 등)
 */
function placeElements(place: (el: Element) => Rect | null) {
  return vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function getBoundingClientRect(
    this: Element,
  ) {
    const rect = place(this)
    return rect === null
      ? new DOMRect(0, 0, 0, 0)
      : new DOMRect(rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top)
  })
}

/** 목록 머리: '즐겨찾기만 보기' 버튼을 바로 품은 요소 */
function isListHead(el: Element): boolean {
  return Array.from(el.children).some(
    (child) => child.tagName === 'BUTTON' && child.textContent?.trim() === '즐겨찾기만 보기',
  )
}

/** 별 실패 안내 상자: 알림 내용(role="alert")과 '안내 닫기' 버튼을 바로 품은 요소 */
function isFailureBox(el: Element): boolean {
  const children = Array.from(el.children)
  return (
    children.some((child) => child.getAttribute('role') === 'alert') &&
    children.some((child) => child.getAttribute('aria-label') === '안내 닫기')
  )
}

/** 오른쪽 아래에 고정된 '곡 추가' 버튼 */
function isAddSongButton(el: Element): boolean {
  return el.tagName === 'BUTTON' && el.textContent?.trim() === '곡 추가'
}

/** scrollIntoView 호출 중 match에 맞는 요소에 부른 것의 인자들 */
function scrollCallsOn(
  spy: { mock: { calls: unknown[][]; contexts: unknown[] } },
  match: (el: Element) => boolean,
): unknown[][] {
  return spy.mock.calls.filter((_, index) => {
    const target = spy.mock.contexts[index]
    return target instanceof Element && match(target)
  })
}

// ---------------------------------------------------------------------------
// 1) 검색·필터 조작
// ---------------------------------------------------------------------------

describe("검색·필터 조작(QA 판정표 2절 'moon' + 즐겨찾기만 보기 0건)", () => {
  it('X(검색어 지우기)는 검색어만 지운다: 즐겨찾기만 보기는 남아 C, A. 포커스는 검색창', async () => {
    await mountApp(QA_SONGS)
    await press(favoritesOnlyToggle(), 1)
    await typeSearch('moon')
    expect(cardIds()).toEqual([])
    expect(scope().textContent).toContain(NO_MATCH)
    expect(statusText()).toBe('4곡 중 0곡')

    await press(button('검색어 지우기'), 1)

    expect(cardIds()).toEqual(['C', 'A'])
    expect(favoritesOnlyToggle().getAttribute('aria-pressed')).toBe('true')
    expect(searchInput().value).toBe('')
    expect(statusText()).toBe('4곡 중 2곡')
    expect(document.activeElement).toBe(searchInput())
  })

  it('필터 초기화는 검색어와 즐겨찾기만 보기를 함께 해제한다: C, A, B, D, 포커스는 첫 카드', async () => {
    await mountApp(QA_SONGS)
    await press(favoritesOnlyToggle(), 1)
    await typeSearch('moon')
    expect(scope().textContent).toContain(NO_MATCH)

    await press(button('필터 초기화'), 1)

    expect(cardIds()).toEqual(['C', 'A', 'B', 'D'])
    expect(favoritesOnlyToggle().getAttribute('aria-pressed')).toBe('false')
    expect(searchInput().value).toBe('')
    expect(statusText()).toBe('전체 4곡')
    expect(document.activeElement).toBe(card('C'))
  })

  it("'moon'을 공백뿐인 검색어('   ')로 바꾸면 전체에 일치해 C, A, B, D와 '전체 4곡'을 보인다(직전 결과를 남기지 않는다)", async () => {
    await mountApp(QA_SONGS)
    await typeSearch('moon')
    expect(cardIds()).toEqual(['B'])
    expect(statusText()).toBe('4곡 중 1곡')

    await typeSearch('   ')

    expect(cardIds()).toEqual(['C', 'A', 'B', 'D'])
    expect(statusText()).toBe('전체 4곡')
    expect(scope().textContent).not.toContain(NO_MATCH)
    // 입력창 값은 트림하지 않고 그대로 둔다(비교할 때만 양끝 공백을 지운다). 글자가 있으므로 지우기 버튼도 보인다
    expect(searchInput().value).toBe('   ')
    expect(buttons('검색어 지우기')).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------
// 2) 불러오기 문제
// ---------------------------------------------------------------------------

describe('불러오기 문제(손상·접근 불가)', () => {
  /** 불러오기 문제 안내 외의 목록 요소(빈 목록 안내·첫 곡 등록·검색창·즐겨찾기만 보기·곡 추가·카드)가 없다 */
  function expectOnlyLoadProblem(): void {
    const text = scope().textContent ?? ''
    expect(text).not.toContain(NO_SONGS)
    expect(text).not.toContain(NO_MATCH)
    expect(buttons('첫 번째 곡 등록하기')).toHaveLength(0)
    expect(scope().querySelectorAll('input[type="search"]')).toHaveLength(0)
    expect(buttons('즐겨찾기만 보기')).toHaveLength(0)
    expect(buttons('곡 추가')).toHaveLength(0)
    expect(cardIds()).toEqual([])
  }

  it('저장값이 손상되면(가사가 빈 곡) 손상 안내만 보이고 원문을 지우거나 덮어쓰지 않는다', async () => {
    const broken = seed(JSON.stringify({ initialized: true, songs: [SONG_A, { ...SONG_B, lyrics: '  ' }] }))
    const write = vi.spyOn(Storage.prototype, 'setItem')
    await mountApp()

    const shown = alerts()
    expect(shown).toHaveLength(1)
    expect(shown[0].textContent).toBe(
      '저장된 곡을 불러오지 못했어요' +
        '저장된 곡 데이터가 손상돼 읽을 수 없어요. 원본 데이터는 지우지 않고 그대로 보존하고 있어요.',
    )
    expectOnlyLoadProblem()
    expect(songWrites(write)).toBe(0)
    expect(rawSongs()).toBe(broken)
  })

  it('첫 곡 읽기만 실패해도 빈 목록으로 보지 않고 복원도 잠근다', async () => {
    const raw = seed(QA_SONGS)
    const original = Storage.prototype.getItem
    let failed = false
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key) {
      if (key === SONGS_KEY && !failed) {
        failed = true
        throw new DOMException('한 번만 실패', 'SecurityError')
      }
      return original.call(this, key)
    })
    const write = vi.spyOn(Storage.prototype, 'setItem')
    await mountApp()
    expectOnlyLoadProblem()
    expect(button('데이터 관리').disabled).toBe(true)
    expect(alerts()[0]?.textContent).toContain('저장소에 접근할 수 없어요')
    expect(rawSongs()).toBe(raw)
    expect(songWrites(write)).toBe(0)
  })

  it('저장소를 읽을 수 없으면 접근 불가 안내만 보인다(손상 안내와 다른 문구)', async () => {
    const raw = seed(QA_SONGS)
    const blocked = blockReads()
    await mountApp()

    const shown = alerts()
    expect(shown).toHaveLength(1)
    expect(shown[0].textContent).toBe(
      '저장된 곡을 불러오지 못했어요' +
        '이 브라우저에서 저장소에 접근할 수 없어요. 사생활 보호 모드이거나 사이트 데이터 저장이 차단돼 있는지 확인해 주세요.',
    )
    expectOnlyLoadProblem()
    blocked.mockRestore()
    expect(rawSongs()).toBe(raw)
  })
})

// ---------------------------------------------------------------------------
// 3) 별
// ---------------------------------------------------------------------------

describe('별(즐겨찾기)', () => {
  it("'새벽길' 별을 켜면 저장소가 돌려준 곡(새 수정 시각)으로 정렬해 맨 앞: D, C, A, B", async () => {
    await mountApp(QA_SONGS)
    expect(cardIds()).toEqual(['C', 'A', 'B', 'D'])

    await press(star(SONG_D), 1)

    // 화면에서만 별을 뒤집으면 수정 시각이 200 그대로라 C, D, A, B가 된다
    expect(cardIds()).toEqual(['D', 'C', 'A', 'B'])
    expect(star(SONG_D).getAttribute('aria-pressed')).toBe('true')
    const saved = stored('D')
    expect(saved?.isFavorite).toBe(true)
    expect(saved?.updatedAt).toBeGreaterThan(SONG_C.updatedAt)
    expect(alerts()).toHaveLength(0)
  })

  it("제목이 같은 두 곡(가수 다름)의 별 이름은 '<제목>, <가수> 즐겨찾기'로 서로 다르고, 이름으로 고른 곡의 별만 바뀐다", async () => {
    const original: Song = { ...SONG_A, id: 'lemon-1', title: 'Lemon', artist: '米津玄師', updatedAt: 200 }
    const cover: Song = { ...SONG_B, id: 'lemon-2', title: 'Lemon', artist: '커버 가수', updatedAt: 100 }
    await mountApp([original, cover])

    const names = Array.from(scope().querySelectorAll<HTMLButtonElement>('button[data-favorite-for]')).map((el) => [
      el.dataset.favoriteFor,
      el.getAttribute('aria-label'),
      el.getAttribute('aria-pressed'),
    ])
    expect(names).toEqual([
      ['lemon-1', 'Lemon, 米津玄師 즐겨찾기', 'true'],
      ['lemon-2', 'Lemon, 커버 가수 즐겨찾기', 'false'],
    ])

    await press(button('Lemon, 커버 가수 즐겨찾기'), 1)

    expect(stored('lemon-2')?.isFavorite).toBe(true)
    expect(stored('lemon-1')).toEqual(original)
    expect(button('Lemon, 커버 가수 즐겨찾기').getAttribute('aria-pressed')).toBe('true')
    expect(button('Lemon, 米津玄師 즐겨찾기').getAttribute('aria-pressed')).toBe('true')
  })

  it("가수가 없는 곡(빈 가수·공백뿐인 가수)의 별 이름은 '<제목> 즐겨찾기'다. 제목·가수의 양끝 공백은 이름에 넣지 않는다", async () => {
    const noArtist: Song = { ...SONG_D, id: 'no-artist', title: '혼자 부른 노래', artist: '', updatedAt: 300 }
    // 저장소는 공백·보이지 않는 문자뿐인 가수를 빈 가수로 읽는다
    const blankArtist: Song = { ...SONG_D, id: 'blank-artist', title: '빈 가수 곡', artist: ' \u3000\u200B ', updatedAt: 200 }
    const padded: Song = { ...SONG_D, id: 'padded', title: '  유리별 ', artist: ' Haru  ', updatedAt: 100 }
    await mountApp([noArtist, blankArtist, padded])

    expect(
      Array.from(scope().querySelectorAll<HTMLButtonElement>('button[data-favorite-for]')).map((el) =>
        el.getAttribute('aria-label'),
      ),
    ).toEqual(['혼자 부른 노래 즐겨찾기', '빈 가수 곡 즐겨찾기', '유리별, Haru 즐겨찾기'])
  })

  it('쓰기 실패: 안내 1개, 별·순서·저장값 그대로. 원인을 없애고 같은 별을 다시 누르면 반영되고 안내가 사라진다', async () => {
    await mountApp(QA_SONGS)
    const before = rawSongs()
    const failing = failSongWrites()

    await press(star(SONG_D), 1)

    expect(songWrites(failing)).toBe(1)
    const shown = alerts()
    expect(shown).toHaveLength(1)
    expect(shown[0].textContent).toBe(
      '즐겨찾기를 바꾸지 못했어요' + '저장 공간이 부족하거나 저장하지 못했어요. 별 표시는 바뀌지 않았어요. 다시 시도해 주세요.',
    )
    // 안내는 실패한 카드 바로 아래에 붙는다
    expect(card('D').closest('li')?.contains(shown[0])).toBe(true)
    expect(star(SONG_D).getAttribute('aria-pressed')).toBe('false')
    expect(cardIds()).toEqual(['C', 'A', 'B', 'D'])
    expect(rawSongs()).toBe(before)

    failing.mockRestore()
    await press(star(SONG_D), 1)

    expect(star(SONG_D).getAttribute('aria-pressed')).toBe('true')
    expect(stored('D')?.isFavorite).toBe(true)
    expect(alerts()).toHaveLength(0)
    expect(cardIds()).toEqual(['D', 'C', 'A', 'B'])
  })

  it('실패 안내가 있는 상태에서 다른 카드의 별이 성공하면 안내가 사라진다', async () => {
    await mountApp(QA_SONGS)
    const failing = failSongWrites()
    await press(star(SONG_D), 1)
    expect(alerts()).toHaveLength(1)
    failing.mockRestore()

    await press(star(SONG_B), 1)

    expect(stored('B')?.isFavorite).toBe(true)
    expect(alerts()).toHaveLength(0)
    expect(star(SONG_D).getAttribute('aria-pressed')).toBe('false')
  })

  it('손상: 저장값을 지우거나 덮어쓰지 않고 원본 보존을 알린다. 뷰어 즐겨찾기의 같은 실패와 문구가 같다', async () => {
    await mountApp(QA_SONGS)
    const good = rawSongs()
    if (good === null) throw new Error('저장값 없음')
    const broken = seed([SONG_A, { ...SONG_B, title: '   ' }, SONG_C, SONG_D])
    const write = vi.spyOn(Storage.prototype, 'setItem')

    await press(star(SONG_D), 1)

    expect(songWrites(write)).toBe(0)
    expect(rawSongs()).toBe(broken)
    expect(star(SONG_D).getAttribute('aria-pressed')).toBe('false')
    expect(cardIds()).toEqual(['C', 'A', 'B', 'D'])
    const listText = alerts()[0]?.textContent
    expect(alerts()).toHaveLength(1)
    expect(listText).toBe(
      '즐겨찾기를 바꾸지 못했어요' +
        '저장된 곡 데이터가 손상돼 변경 내용을 저장하지 않았어요. 별 표시는 바뀌지 않았어요. 원본 데이터는 지우지 않고 그대로 보존하고 있어요.',
    )

    // 같은 곡을 뷰어에서 연 뒤 같은 손상으로 즐겨찾기가 실패하면 같은 문구다
    seed(good)
    await press(card('D'), 1)
    seed(broken)
    await press(button('즐겨찾기'), 1)
    expect(alerts()).toHaveLength(1)
    expect(alerts()[0].textContent).toBe(listText)
  })

  it('접근 불가: 사생활 보호 모드·사이트 데이터 차단을 확인하라고 알린다. 뷰어 즐겨찾기의 같은 실패와 문구가 같다', async () => {
    await mountApp(QA_SONGS)
    const before = rawSongs()
    const blocked = blockReads()

    await press(star(SONG_D), 1)

    expect(star(SONG_D).getAttribute('aria-pressed')).toBe('false')
    expect(cardIds()).toEqual(['C', 'A', 'B', 'D'])
    const listText = alerts()[0]?.textContent
    expect(alerts()).toHaveLength(1)
    expect(listText).toBe(
      '즐겨찾기를 바꾸지 못했어요' +
        '이 브라우저에서는 저장소를 사용할 수 없어요. 별 표시는 바뀌지 않았어요. 사생활 보호 모드이거나 사이트 데이터 저장이 차단돼 있는지 확인해 주세요.',
    )
    blocked.mockRestore()
    expect(rawSongs()).toBe(before)

    // 같은 곡을 뷰어에서 연 뒤 저장소 접근이 막혀 즐겨찾기가 실패하면 같은 문구다
    await press(card('D'), 1)
    blockReads()
    await press(button('즐겨찾기'), 1)
    expect(alerts()).toHaveLength(1)
    expect(alerts()[0].textContent).toBe(listText)
  })
})

// ---------------------------------------------------------------------------
// 4) 곡이 0개가 될 때의 검색어·즐겨찾기만 보기
// ---------------------------------------------------------------------------

describe('곡이 0개가 되면 남은 검색어·즐겨찾기만 보기를 비운다(곡이 남아 있으면 그대로)', () => {
  it('검색어·즐겨찾기만 보기를 건 채 하나뿐인 곡을 지우고 첫 곡을 등록해 돌아오면 새 곡이 보인다', async () => {
    await mountApp([SONG_A])
    await typeSearch('유리')
    await press(favoritesOnlyToggle(), 1)
    expect(cardIds()).toEqual(['A'])

    await press(card('A'), 1)
    await press(button('곡 삭제'), 1)
    await press(button('삭제'), 1)
    await settle()
    expect(isList()).toBe(true)
    expect(scope().textContent).toContain(NO_SONGS)

    await press(button('첫 번째 곡 등록하기'), 1)
    await typeField('곡 제목', '새 곡')
    await typeField('가사', '새 가사')
    await press(button('저장'), 1)
    await press(button('목록으로 돌아가기'), 1)
    await settle()

    expect(isList()).toBe(true)
    expect(searchInput().value).toBe('')
    expect(favoritesOnlyToggle().getAttribute('aria-pressed')).toBe('false')
    expect(statusText()).toBe('전체 1곡')
    expect(cardIds()).toHaveLength(1)
    expect(scope().querySelector('a[data-song-id]')?.textContent).toContain('새 곡')
    expect(scope().textContent).not.toContain(NO_MATCH)
  })

  it('대조: 다른 곡이 남아 있으면 결과가 0건이어도 검색어·즐겨찾기만 보기를 그대로 두고 일치하는 곡이 없습니다를 보인다', async () => {
    await mountApp([SONG_A, SONG_B])
    await typeSearch('유리')
    await press(favoritesOnlyToggle(), 1)
    expect(cardIds()).toEqual(['A'])

    await press(card('A'), 1)
    await press(button('곡 삭제'), 1)
    await press(button('삭제'), 1)
    await settle()

    expect(isList()).toBe(true)
    expect(cardIds()).toEqual([])
    expect(scope().textContent).toContain(NO_MATCH)
    expect(searchInput().value).toBe('유리')
    expect(favoritesOnlyToggle().getAttribute('aria-pressed')).toBe('true')
    expect(statusText()).toBe('1곡 중 0곡')
  })
})

// ---------------------------------------------------------------------------
// 5) 스크롤
// ---------------------------------------------------------------------------

describe('스크롤: 검색어·즐겨찾기만 보기를 바꿀 때 목록 머리(결과 수)가 고정 검색창 밑에 숨어 있으면 올린다', () => {
  /** 고정 검색창 높이(4rem, 위쪽 안전 영역 0). 목록 머리의 scroll-mt와 같다 */
  const STICKY_BAR_HEIGHT = 64
  /** 목록 머리 높이(즐겨찾기만 보기 버튼 3rem + 위 0.25rem·아래 0.75rem 여백) */
  const LIST_HEAD_HEIGHT = 64

  /**
   * 목록 머리를 화면 위치 top(뷰포트 기준)에 둔다. scrollIntoView를 목록 머리에 부르면 브라우저처럼
   * 머리가 scroll-mt 자리(고정 검색창 바로 아래)로 온다. 돌려주는 spy로 scrollIntoView 호출을 본다
   */
  function placeListHead(initialTop: number) {
    let top = initialTop
    placeElements((el) => (isListHead(el) ? { top, bottom: top + LIST_HEAD_HEIGHT, left: 16, right: 374 } : null))
    return vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function scrollIntoView(this: Element) {
      if (isListHead(this)) top = STICKY_BAR_HEIGHT
    })
  }

  /** jsdom은 Tailwind CSS를 읽지 않으므로 목록 머리의 scroll-mt(= 고정 검색창 높이)를 인라인 스타일로 준다 */
  function applyListHeadScrollMargin(): void {
    listHead().style.scrollMarginTop = `${STICKY_BAR_HEIGHT}px`
  }

  it('목록을 내려 머리가 검색창 위로 지나간 뒤 입력하면 머리를 검색창 바로 아래로 한 번 올린다. 포커스는 입력창, 쓰기 0회', async () => {
    await mountApp(QA_SONGS)
    applyListHeadScrollMargin()
    const write = vi.spyOn(Storage.prototype, 'setItem')
    const scroll = placeListHead(-900)

    // 한 글자씩 입력: 첫 글자에서 올린 뒤에는 머리가 보이므로 다시 움직이지 않는다
    for (const value of ['H', 'Ha', 'Har', 'Haru']) await typeSearch(value)

    expect(scrollCallsOn(scroll, isListHead)).toEqual([[{ block: 'start' }]])
    expect(scroll).toHaveBeenCalledTimes(1)
    expect(cardIds()).toEqual(['C', 'A'])
    expect(statusText()).toBe('4곡 중 2곡')
    expect(document.activeElement).toBe(searchInput())
    expect(searchInput().value).toBe('Haru')
    expect(songWrites(write)).toBe(0)
  })

  it('머리 윗부분이 검색창에 가려진 채 즐겨찾기만 보기를 누르면 머리를 올린다. 포커스는 토글', async () => {
    await mountApp(QA_SONGS)
    applyListHeadScrollMargin()
    const scroll = placeListHead(STICKY_BAR_HEIGHT - 30)

    await press(favoritesOnlyToggle(), 1)

    expect(scrollCallsOn(scroll, isListHead)).toEqual([[{ block: 'start' }]])
    expect(scroll).toHaveBeenCalledTimes(1)
    expect(favoritesOnlyToggle().getAttribute('aria-pressed')).toBe('true')
    expect(cardIds()).toEqual(['C', 'A'])
    expect(document.activeElement).toBe(favoritesOnlyToggle())
  })

  it('머리가 보이면(검색창 바로 아래 포함) 입력·즐겨찾기만 보기·필터 초기화·X에서 스크롤하지 않는다', async () => {
    await mountApp(QA_SONGS)
    applyListHeadScrollMargin()
    const scroll = placeListHead(STICKY_BAR_HEIGHT)

    await typeSearch('moon')
    await press(favoritesOnlyToggle(), 1)
    expect(scope().textContent).toContain(NO_MATCH)
    await press(button('필터 초기화'), 1)
    await typeSearch('별')
    await press(button('검색어 지우기'), 1)

    expect(scroll).not.toHaveBeenCalled()
    expect(cardIds()).toEqual(['C', 'A', 'B', 'D'])
  })

  it('뷰어에서 목록으로 돌아올 때(카드 포커스 복원)는 머리가 숨어 있어도 스크롤하지 않는다', async () => {
    await mountApp(QA_SONGS)
    await typeSearch('별')
    await press(card('A'), 1)
    const scroll = placeListHead(-900)

    await press(button('목록으로 돌아가기'), 1)
    await settle()

    expect(isList()).toBe(true)
    expect(searchInput().value).toBe('별')
    expect(document.activeElement).toBe(card('A'))
    expect(scrollCallsOn(scroll, isListHead)).toEqual([])
  })
})

describe("별 실패 안내와 오른쪽 아래 '곡 추가' 버튼: 터치·마우스는 스크롤하지 않고, 겹치는 동안 버튼을 숨긴다", () => {
  /** 390×844 화면에서 '곡 추가' 버튼 자리(아래·오른쪽 1rem 띄움, 높이 3.5rem) */
  const ADD_SONG_RECT: Rect = { top: 772, bottom: 828, left: 238, right: 374 }
  /** 끝까지 내린 목록의 마지막 카드 아래에 생긴 안내: 아래쪽(본문 끝·닫기 줄)이 버튼과 겹치고 화면 아래로 30px 나간다 */
  const OVERLAPPING: Rect = { top: 748, bottom: 874, left: 16, right: 374 }
  /** 화면 가운데의 안내(버튼과 떨어져 있다) */
  const CLEAR: Rect = { top: 300, bottom: 426, left: 16, right: 374 }

  /**
   * '곡 추가' 버튼은 ADD_SONG_RECT에, 별 실패 안내 상자는 box()가 돌려준 자리에 둔다. 안내 상자에 scrollIntoView를 부르면
   * onScrollIntoView로 브라우저의 스크롤 결과(새 자리)를 흉내 낼 수 있다. 돌려주는 spy로 scrollIntoView 호출을 본다
   */
  function placeFailureBox(box: () => Rect, onScrollIntoView?: () => void) {
    placeElements((el) => (isAddSongButton(el) ? ADD_SONG_RECT : isFailureBox(el) ? box() : null))
    return vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function scrollIntoView(this: Element) {
      if (isFailureBox(this)) onScrollIntoView?.()
    })
  }

  function addSongButton(): HTMLButtonElement {
    return button('곡 추가')
  }

  /**
   * '곡 추가' 버튼이 숨었는지. jsdom은 Tailwind CSS를 읽지 않으므로 visibility: hidden을 주는 클래스(invisible)로 본다.
   * 버튼은 문서에서 빠지지 않는다(자리를 그대로 두어야 겹침을 잴 수 있다). 계산된 visibility는 Chromium 확인으로 넘긴다
   */
  function isAddSongHidden(): boolean {
    return addSongButton().classList.contains('invisible')
  }

  /** 창에 스크롤·크기 변경 이벤트를 보낸다(브라우저가 스크롤·회전 뒤 보내는 것과 같다) */
  async function fire(type: 'scroll' | 'resize'): Promise<void> {
    await act(async () => {
      window.dispatchEvent(new Event(type))
    })
  }

  it('겹치면(끝까지 내린 목록의 마지막 카드) 스크롤하지 않고 버튼을 숨긴다. 같은 별을 다시 눌러 재시도가 성공하면 버튼이 다시 보인다', async () => {
    await mountApp(QA_SONGS)
    const failing = failSongWrites()
    const scroll = placeFailureBox(() => OVERLAPPING)

    await press(star(SONG_D), 1)

    expect(alerts()).toHaveLength(1)
    expect(isAddSongHidden()).toBe(true)
    // 누른 별이 제자리에 있어야 같은 자리를 다시 눌러 재시도할 수 있다
    expect(scroll).not.toHaveBeenCalled()

    failing.mockRestore()
    await press(star(SONG_D), 1)

    expect(star(SONG_D).getAttribute('aria-pressed')).toBe('true')
    expect(stored('D')?.isFavorite).toBe(true)
    expect(alerts()).toHaveLength(0)
    expect(isAddSongHidden()).toBe(false)
    expect(scroll).not.toHaveBeenCalled()
  })

  it('겹치지 않으면(변만 맞닿는 경우 포함) 버튼을 그대로 보이고 스크롤하지 않는다', async () => {
    await mountApp(QA_SONGS)
    failSongWrites()
    let box = CLEAR
    const scroll = placeFailureBox(() => box)

    await press(star(SONG_D), 1)
    expect(alerts()).toHaveLength(1)
    expect(isAddSongHidden()).toBe(false)

    // 다시 실패하면 안내를 새로 그린다. 이번에는 안내 아래 변이 버튼 위 변에 맞닿는다
    box = { top: ADD_SONG_RECT.top - 126, bottom: ADD_SONG_RECT.top, left: 16, right: 374 }
    await press(star(SONG_D), 1)
    expect(alerts()).toHaveLength(1)
    expect(isAddSongHidden()).toBe(false)

    expect(scroll).not.toHaveBeenCalled()
  })

  it('키보드로 누른 별이 실패하면 안내를 가장 가까운 쪽으로 한 번 스크롤하고, 스크롤한 뒤 겹치지 않으면 버튼을 그대로 보인다', async () => {
    await mountApp(QA_SONGS)
    failSongWrites()
    // 스크롤 전에는 겹친다. 브라우저는 안내 아래에 scroll-margin-bottom(5.5rem)을 남기고 멈춘다: 아래 변 844 − 88 = 756
    let box = OVERLAPPING
    const scroll = placeFailureBox(
      () => box,
      () => {
        box = { top: 630, bottom: 756, left: 16, right: 374 }
      },
    )

    await press(star(SONG_D), 0)

    expect(alerts()).toHaveLength(1)
    expect(scrollCallsOn(scroll, isFailureBox)).toEqual([[{ block: 'nearest' }]])
    expect(scroll).toHaveBeenCalledTimes(1)
    expect(isAddSongHidden()).toBe(false)
    // 포커스는 누른 별에 그대로 있다
    expect(document.activeElement).toBe(star(SONG_D))
  })

  it('키보드로 눌러 스크롤했는데도 겹치면(안내가 남은 화면보다 큼) 터치·마우스 때처럼 버튼을 숨긴다', async () => {
    await mountApp(QA_SONGS)
    failSongWrites()
    // 스크롤해도 안내가 화면을 거의 다 채워 버튼과 겹친다
    const scroll = placeFailureBox(() => ({ top: 70, bottom: 900, left: 16, right: 374 }))

    await press(star(SONG_D), 0)

    expect(scrollCallsOn(scroll, isFailureBox)).toEqual([[{ block: 'nearest' }]])
    expect(isAddSongHidden()).toBe(true)
  })

  it("'안내 닫기'로 닫으면 버튼이 다시 보인다(포커스는 그 카드의 별)", async () => {
    await mountApp(QA_SONGS)
    failSongWrites()
    placeFailureBox(() => OVERLAPPING)
    await press(star(SONG_D), 1)
    expect(isAddSongHidden()).toBe(true)

    await press(button('안내 닫기'), 1)

    expect(alerts()).toHaveLength(0)
    expect(isAddSongHidden()).toBe(false)
    expect(document.activeElement).toBe(star(SONG_D))
  })

  it('다른 카드의 별이 성공해 안내가 사라지면 버튼이 다시 보인다', async () => {
    await mountApp(QA_SONGS)
    const failing = failSongWrites()
    placeFailureBox(() => OVERLAPPING)
    await press(star(SONG_D), 1)
    expect(isAddSongHidden()).toBe(true)
    failing.mockRestore()

    await press(star(SONG_B), 1)

    expect(stored('B')?.isFavorite).toBe(true)
    expect(alerts()).toHaveLength(0)
    expect(isAddSongHidden()).toBe(false)
  })

  it('안내가 있는 동안 스크롤·창 크기 변경으로 겹침이 바뀌면 따라간다(passive 리스너). 안내가 없으면 리스너를 떼어 둔다', async () => {
    await mountApp(QA_SONGS)
    failSongWrites()
    const listen = vi.spyOn(window, 'addEventListener')
    const unlisten = vi.spyOn(window, 'removeEventListener')
    let box = OVERLAPPING
    const scroll = placeFailureBox(() => box)
    await press(star(SONG_D), 1)
    expect(isAddSongHidden()).toBe(true)

    // 스크롤해 안내가 버튼 위로 올라가면 다시 보인다
    box = { top: 600, bottom: 726, left: 16, right: 374 }
    await fire('scroll')
    expect(isAddSongHidden()).toBe(false)

    // 다시 겹치면(화면 회전 등 창 크기 변경) 숨는다
    box = OVERLAPPING
    await fire('resize')
    expect(isAddSongHidden()).toBe(true)

    // 앱 자신은 스크롤하지 않는다
    expect(scroll).not.toHaveBeenCalled()
    for (const type of ['scroll', 'resize']) {
      expect(listen.mock.calls.filter(([name]) => name === type).map(([, , options]) => options)).toEqual([{ passive: true }])
    }

    await press(button('안내 닫기'), 1)
    for (const type of ['scroll', 'resize']) {
      expect(unlisten.mock.calls.filter(([name]) => name === type)).toHaveLength(1)
    }
    expect(isAddSongHidden()).toBe(false)
  })

  it('검색으로 안내가 붙은 카드가 빠지면 버튼이 다시 보이고, 검색어를 지워 안내가 다시 나타나 겹치면 다시 숨는다', async () => {
    await mountApp(QA_SONGS)
    failSongWrites()
    placeFailureBox(() => OVERLAPPING)
    await press(star(SONG_D), 1)
    expect(isAddSongHidden()).toBe(true)

    await typeSearch('별')
    expect(cardIds()).toEqual(['C', 'A'])
    expect(alerts()).toHaveLength(0)
    expect(isAddSongHidden()).toBe(false)

    await press(button('검색어 지우기'), 1)
    expect(alerts()).toHaveLength(1)
    expect(isAddSongHidden()).toBe(true)
  })

  it('버튼에 포커스가 있으면 겹쳐도 숨기지 않고(숨기면 포커스를 잃는다), 포커스가 떠나면 숨긴다', async () => {
    await mountApp(QA_SONGS)
    failSongWrites()
    let box = CLEAR
    placeFailureBox(() => box)
    await press(star(SONG_D), 1)
    expect(isAddSongHidden()).toBe(false)

    // 키보드로 버튼에 온 뒤 스크롤해 안내가 버튼 자리로 내려온다
    await act(async () => {
      addSongButton().focus()
    })
    box = OVERLAPPING
    await fire('scroll')
    expect(document.activeElement).toBe(addSongButton())
    expect(isAddSongHidden()).toBe(false)

    // 포커스가 다른 곳으로 가면(Shift+Tab 등) 그때 숨긴다
    await act(async () => {
      star(SONG_D).focus()
    })
    expect(isAddSongHidden()).toBe(true)
  })
})
