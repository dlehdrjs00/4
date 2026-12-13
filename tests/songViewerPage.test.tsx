/**
 * 가사 뷰어 화면(SongViewerPage)의 헤더 액션 테스트 (vitest + jsdom).
 * - 실제 저장소(localStorage)와 라우터를 그대로 쓰고, 화면은 실제 클릭·키 이벤트로 조작한다.
 * - 뷰어만 마운트한 테스트는 이동을 location·history로 확인한다. 'App 통합'은 App을 마운트해 목록 ↔ 뷰어 왕복을 본다.
 * - 라우터는 모듈 상태(확정 항목)를 가지므로 테스트마다 시작 주소를 정한 뒤 모듈을 새로 불러온다(vi.resetModules).
 * - jsdom에 없는 <dialog>.showModal·close와 scrollIntoView는 최소 동작으로 채운다. 모달의 실제 동작(뒤쪽 비활성)·
 *   레이아웃(헤더 줄 수·안내 위치와 겹침)·실제 스크롤은 Chromium 브라우저 확인으로 넘긴다. jsdom은 배치를 계산하지 않으므로
 *   '배치' 묶음은 배치를 결정하는 DOM 구조(안내가 헤더 밖·가사 영역 상자 안)와 그 배치를 만드는 클래스만 고정한다.
 * - 쓰기 실패·손상 주입과 고정 데이터는 이 테스트 안에서만 쓴다.
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Song } from '../src/types/song.ts'

type PageModule = typeof import('../src/pages/SongViewerPage.tsx')
type AppModule = typeof import('../src/App.tsx')
type StorageModule = typeof import('../src/storage/songStorage.ts')

const SONGS_KEY = 'karaoke.songs.v1'
const SETTINGS_KEY = 'karaoke.settings.v1'
const DELETE_MESSAGE = '이 곡을 삭제할까요? 삭제 후에는 복구할 수 없습니다.'

/** QA 2절 표의 곡(가사에 들여쓰기·빈 줄·일한 혼합). 저장 순서 A, B, C, D */
const SONG_A: Song = {
  id: 'A',
  title: '  유리별 ',
  artist: 'Haru',
  tjNumber: '00123',
  kyNumber: '53001',
  lyrics: 'ガラスの星\n  가라스노 호시\n\n반딧불이 날아가는 밤',
  isFavorite: true,
  createdAt: 50,
  updatedAt: 100,
}
const SONG_B: Song = {
  id: 'B',
  title: 'Glass Moon',
  artist: '하루',
  tjNumber: '10020',
  kyNumber: '00541',
  lyrics: '반딧불\r\n글라스 문',
  isFavorite: false,
  createdAt: 50,
  updatedAt: 400,
}
const SONG_C: Song = {
  id: 'C',
  title: '종이별',
  artist: 'Haru',
  kyNumber: '72009',
  lyrics: '종이별 가사 반딧불',
  isFavorite: true,
  createdAt: 50,
  updatedAt: 300,
}
const SONG_D: Song = {
  id: 'D',
  title: '새벽길',
  artist: '미오',
  tjNumber: '81128',
  lyrics: '새벽길 가사 반딧불',
  isFavorite: false,
  createdAt: 50,
  updatedAt: 200,
}
/** 주소에 인코딩이 필요한 ID */
const SONG_SPECIAL: Song = {
  id: 'S 1/2%#한글',
  title: '특수 ID 곡',
  artist: '',
  lyrics: '특수 가사',
  isFavorite: false,
  createdAt: 50,
  updatedAt: 120,
}

let Page: PageModule['default']
let App: AppModule['default']
let storage: StorageModule
let root: Root | null = null
let container: HTMLElement | null = null

const originalLocalStorage = Object.getOwnPropertyDescriptor(window, 'localStorage')
const originalShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal')
const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close')
const originalScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')

beforeAll(() => {
  // jsdom에는 없다. 대화상자가 열리고 닫히는 것(open 속성)만 흉내 낸다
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
  if (originalLocalStorage) Object.defineProperty(window, 'localStorage', originalLocalStorage)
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

/**
 * 시작 히스토리를 만들고 모듈을 새로 불러온다.
 * entries의 마지막이 현재 항목이다(앞 항목은 뒤로가기로 돌아갈 곳).
 */
async function start(entries: { hash: string; state: Record<string, unknown> | null }[]): Promise<void> {
  const [first, ...rest] = entries
  window.history.replaceState(first.state, '', first.hash)
  for (const entry of rest) window.history.pushState(entry.state, '', entry.hash)
  vi.resetModules()
  // 라우터 모듈 상태는 화면을 새로 불러오며 초기화되고, 저장소는 화면이 쓰는 것과 같은 인스턴스를 쓰도록 함께 불러온다
  const [pageModule, appModule, storageModule] = await Promise.all([
    import('../src/pages/SongViewerPage.tsx'),
    import('../src/App.tsx'),
    import('../src/storage/songStorage.ts'),
  ])
  Page = pageModule.default
  App = appModule.default
  storage = storageModule
}

async function render(element: ReturnType<typeof createElement>): Promise<void> {
  const host = document.createElement('div')
  document.body.append(host)
  container = host
  const created = createRoot(host)
  root = created
  await act(async () => {
    created.render(element)
  })
}

const songHash = (id: string) => '#/song/' + encodeURIComponent(id)

/** 목록에서 연 뷰어(앞 항목이 목록) */
async function openFromList(id: string): Promise<void> {
  await start([
    { hash: '#/', state: { idx: 0 } },
    { hash: songHash(id), state: { idx: 1, fromList: true } },
  ])
  await render(createElement(Page, { songId: id }))
}

/** 주소로 바로 연 뷰어 */
async function openDirect(id: string): Promise<void> {
  await start([{ hash: songHash(id), state: null }])
  await render(createElement(Page, { songId: id }))
}

function seed(songs: Song[]): string {
  const raw = JSON.stringify({ initialized: true, songs })
  localStorage.setItem(SONGS_KEY, raw)
  return raw
}

function rawSongs(): string | null {
  return localStorage.getItem(SONGS_KEY)
}

function storedSongs(): Song[] {
  const raw = rawSongs()
  if (raw === null) throw new Error('저장값 없음')
  return (JSON.parse(raw) as { songs: Song[] }).songs
}

function scope(): HTMLElement {
  if (!container) throw new Error('render() 먼저')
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

function alerts(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="alert"]'))
}

function lyricsMain(): HTMLElement {
  const main = scope().querySelector<HTMLElement>('main[aria-label="가사"]')
  if (!main) throw new Error('가사 본문 없음')
  return main
}

function openDialog(): HTMLDialogElement | null {
  return document.querySelector('dialog[open]')
}

/** 헤더의 버튼·제목을 문서 순서대로 */
function headerItems(): string[] {
  const header = scope().querySelector('header')
  if (!header) throw new Error('헤더 없음')
  return Array.from(header.querySelectorAll('button, h1')).map((el) =>
    el.tagName === 'H1' ? `h1:${el.textContent}` : (el.getAttribute('aria-label') ?? el.textContent?.trim() ?? ''),
  )
}

/** 실제 클릭처럼 포커스를 옮긴 뒤 누른다(jsdom의 click()은 포커스를 옮기지 않는다) */
async function click(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.focus()
    el.click()
  })
}

/** 포인터로 누른 것처럼 포커스를 옮기지 않고 누른다(Safari는 버튼을 눌러도 포커스를 주지 않는다) */
async function tap(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.click()
  })
}

function setItemSpy() {
  return vi.spyOn(Storage.prototype, 'setItem')
}

/** 이후 setItem이 모두 예외를 던지게 한다(용량 초과) */
function failWrites() {
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError')
  })
}

/** 이후의 localStorage 접근이 모두 예외를 던지게 한다(사생활 보호 모드 등) */
function blockLocalStorage(): void {
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    get() {
      throw new DOMException('denied', 'SecurityError')
    },
  })
}

async function confirmDelete(): Promise<void> {
  await click(button('곡 삭제'))
  expect(openDialog()).not.toBeNull()
  await click(button('삭제'))
}

// ---------------------------------------------------------------------------
// 들어올 때
// ---------------------------------------------------------------------------

describe('들어올 때', () => {
  it('헤더는 목록 복귀 → 제목 → 즐겨찾기 → 곡 수정 → 곡 삭제, 가사는 원문 그대로, 포커스는 가사 본문', async () => {
    seed([SONG_A, SONG_B])
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ fontSize: 30, showOriginal: true, autoStyleLyrics: true }))
    const write = setItemSpy()
    await openFromList('A')

    // 제목은 양끝 공백을 지워 보인다(목록 카드·문서 제목과 같다)
    expect(headerItems()).toEqual(['목록으로 돌아가기', 'h1:유리별', '즐겨찾기', '곡 수정', '곡 삭제'])
    expect(document.title).toBe('유리별 - 노래방 가사')
    const favorite = button('즐겨찾기')
    expect(favorite.getAttribute('aria-pressed')).toBe('true')
    for (const name of ['목록으로 돌아가기', '즐겨찾기', '곡 수정', '곡 삭제']) {
      const el = button(name)
      expect(el.type, name).toBe('button')
      // 아이콘만 있는 버튼: 이름은 aria-label, 아이콘은 보조기기에서 숨긴다
      expect(el.querySelector('svg')?.getAttribute('aria-hidden'), name).toBe('true')
    }

    // 가사 본문: 유일한 main, 키보드 포커스 가능, 각 줄이 텍스트만 담은 span, 저장된 글자 크기
    expect(scope().querySelectorAll('main')).toHaveLength(1)
    const main = lyricsMain()
    expect(main.tabIndex).toBe(0)
    const lyrics = main.querySelector('p')
    expect(lyrics?.textContent).toBe(SONG_A.lyrics)
    const lines = Array.from(lyrics!.children)
    expect(lines.map((line) => line.getAttribute('data-kind'))).toEqual([
      'original', 'pronunciation', 'blank', 'pronunciation',
    ])
    expect(lines.every((line) => line.tagName === 'SPAN' && line.childElementCount === 0)).toBe(true)
    expect(lyrics?.style.fontSize).toBe('30px')
    expect(document.activeElement).toBe(main)

    expect(alerts()).toHaveLength(0)
    expect(document.querySelector('dialog')).toBeNull()
    expect(write).not.toHaveBeenCalled()
  })

  it('없는 곡: 곡을 찾을 수 없어요와 목록 복귀 버튼 2개(헤더·본문)만, 즐겨찾기·수정·삭제 없음, 쓰기 0회', async () => {
    seed([SONG_B])
    const write = setItemSpy()
    await openDirect('no-such-song')

    expect(scope().querySelector('h1')?.textContent).toBe('곡을 찾을 수 없어요')
    expect(document.title).toBe('곡을 찾을 수 없어요 - 노래방 가사')
    expect(Array.from(scope().querySelectorAll('button')).map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([
      '목록으로 돌아가기',
      '목록으로 돌아가기',
    ])
    expect(scope().querySelector('header h1')).toBeNull()
    expect(scope().querySelector('main[aria-label="가사"]')).toBeNull()
    expect(alerts()).toHaveLength(0)

    // 본문 버튼: 주소로 바로 연 경우 현재 항목을 목록 주소로 바꾼다
    const length = window.history.length
    await click(buttons('목록으로 돌아가기')[1])
    expect(window.location.hash).toBe('#/')
    expect(window.history.length).toBe(length)
    expect(write).not.toHaveBeenCalled()
  })

  it.each<[string, () => string]>([
    ['깨진 JSON', () => '{"initialized":true,"songs":[{"id":"A"'],
    ['공백 가사 곡 포함', () => JSON.stringify({ initialized: true, songs: [SONG_A, { ...SONG_B, lyrics: ' \u{3000}\u{200B}\n' }] })],
  ])('손상(%s): 손상 안내가 첫 alert, 액션 버튼 없음, 원문 그대로', async (_label, makeRaw) => {
    const raw = makeRaw()
    localStorage.setItem(SONGS_KEY, raw)
    const write = setItemSpy()
    await openDirect('A')

    expect(scope().querySelector('h1')?.textContent).toBe('곡을 찾을 수 없어요')
    expect(alerts()[0]?.textContent).toContain('저장된 곡을 불러오지 못했어요')
    expect(alerts()[0]?.textContent).toContain('손상')
    for (const name of ['즐겨찾기', '곡 수정', '곡 삭제']) expect(buttons(name), name).toHaveLength(0)
    expect(buttons('목록으로 돌아가기')).toHaveLength(2)
    expect(rawSongs()).toBe(raw)
    expect(write).not.toHaveBeenCalled()
  })

  it('저장소에 접근할 수 없으면 접근 불가 안내만 보인다', async () => {
    seed([SONG_A])
    blockLocalStorage()
    await openDirect('A')

    expect(alerts()[0]?.textContent).toContain('저장소에 접근할 수 없어요')
    for (const name of ['즐겨찾기', '곡 수정', '곡 삭제']) expect(buttons(name), name).toHaveLength(0)
  })
})

// ---------------------------------------------------------------------------
// 즐겨찾기
// ---------------------------------------------------------------------------

describe('즐겨찾기', () => {
  it('성공하면 저장소가 돌려준 곡으로 별을 바꾸고, 같은 가사 본문·스크롤 위치·주소에 머문다', async () => {
    seed([SONG_A, SONG_B])
    await openFromList('B')
    const main = lyricsMain()
    main.scrollTop = 321
    const hash = window.location.hash
    const length = window.history.length
    const write = setItemSpy()

    await click(button('즐겨찾기'))

    expect(write).toHaveBeenCalledTimes(1)
    const saved = storedSongs().find((song) => song.id === 'B')
    expect(saved?.isFavorite).toBe(true)
    expect(saved?.updatedAt).toBeGreaterThan(SONG_B.updatedAt)
    // 별 외의 필드·다른 곡은 그대로(가사 원문의 CRLF 포함)
    expect(saved).toEqual({ ...SONG_B, isFavorite: true, updatedAt: saved?.updatedAt })
    expect(storedSongs().find((song) => song.id === 'A')).toEqual(SONG_A)

    expect(button('즐겨찾기').getAttribute('aria-pressed')).toBe('true')
    expect(lyricsMain()).toBe(main)
    expect(main.scrollTop).toBe(321)
    expect(document.activeElement).toBe(button('즐겨찾기'))
    expect(window.location.hash).toBe(hash)
    expect(window.history.length).toBe(length)
    expect(alerts()).toHaveLength(0)

    // 다시 누르면 끈다(누를 때마다 한 번씩 저장)
    await click(button('즐겨찾기'))
    expect(write).toHaveBeenCalledTimes(2)
    expect(button('즐겨찾기').getAttribute('aria-pressed')).toBe('false')
    expect(storedSongs().find((song) => song.id === 'B')?.isFavorite).toBe(false)
    expect(main.scrollTop).toBe(321)
  })

  it('write-failed: 별·원문·스크롤은 그대로, 이유를 알리고 별이 안내를 가리킨다. 원인을 없애고 다시 누르면 한 번 반영', async () => {
    const before = seed([SONG_A, SONG_B])
    await openFromList('A')
    const main = lyricsMain()
    main.scrollTop = 500
    const failing = failWrites()

    await click(button('즐겨찾기'))

    expect(failing).toHaveBeenCalledTimes(1)
    expect(rawSongs()).toBe(before)
    expect(button('즐겨찾기').getAttribute('aria-pressed')).toBe('true')
    const shown = alerts()
    expect(shown).toHaveLength(1)
    expect(shown[0].textContent).toContain('즐겨찾기를 바꾸지 못했어요')
    expect(shown[0].textContent).toContain('저장 공간이 부족하거나 저장하지 못했어요.')
    expect(shown[0].textContent).toContain('별 표시는 바뀌지 않았어요. 다시 시도해 주세요.')
    expect(button('즐겨찾기').getAttribute('aria-describedby')).toBe(shown[0].id)
    expect(button('곡 삭제').hasAttribute('aria-describedby')).toBe(false)
    // 안내는 가사 본문 밖에 그린다(가사 본문 요소·스크롤 위치 그대로)
    expect(main.contains(shown[0])).toBe(false)
    expect(lyricsMain()).toBe(main)
    expect(main.scrollTop).toBe(500)
    expect(window.location.hash).toBe(songHash('A'))

    // 같은 실패가 반복되면 안내를 새 요소로 다시 그린다(보조기기가 다시 읽는다)
    await click(button('즐겨찾기'))
    expect(alerts()).toHaveLength(1)
    expect(alerts()[0]).not.toBe(shown[0])

    failing.mockRestore()
    const write = setItemSpy()
    await click(button('즐겨찾기'))

    expect(write).toHaveBeenCalledTimes(1)
    expect(storedSongs().find((song) => song.id === 'A')?.isFavorite).toBe(false)
    expect(button('즐겨찾기').getAttribute('aria-pressed')).toBe('false')
    expect(button('즐겨찾기').hasAttribute('aria-describedby')).toBe(false)
    expect(alerts()).toHaveLength(0)
  })

  it.each<[string, () => string]>([
    ['깨진 JSON', () => '{"initialized":true,"songs":['],
    ['공백 제목 곡 추가', () => JSON.stringify({ initialized: true, songs: [SONG_A, SONG_B, { ...SONG_C, title: '\u{3164} ' }] })],
  ])('뷰어를 연 뒤 저장값 손상(%s): 쓰지 않고 손상 안내, 원문 문자열 그대로', async (_label, makeRaw) => {
    seed([SONG_A, SONG_B])
    await openFromList('B')
    const broken = makeRaw()
    localStorage.setItem(SONGS_KEY, broken)
    const write = setItemSpy()

    await click(button('즐겨찾기'))

    expect(write).not.toHaveBeenCalled()
    expect(rawSongs()).toBe(broken)
    expect(button('즐겨찾기').getAttribute('aria-pressed')).toBe('false')
    expect(alerts()[0]?.textContent).toContain('저장된 곡 데이터가 손상돼 변경 내용을 저장하지 않았어요.')
    expect(alerts()[0]?.textContent).toContain('원본 데이터는 지우지 않고 그대로 보존하고 있어요.')
  })

  it('다른 곳에서 지운 곡: not-found 안내, 새 곡을 만들지 않는다', async () => {
    seed([SONG_A, SONG_B])
    await openFromList('B')
    const without = seed([SONG_A])
    const write = setItemSpy()

    await click(button('즐겨찾기'))

    expect(write).not.toHaveBeenCalled()
    expect(rawSongs()).toBe(without)
    expect(alerts()[0]?.textContent).toContain('곡을 찾을 수 없어요. 다른 탭이나 창에서 삭제되었을 수 있어요.')
    expect(button('즐겨찾기').getAttribute('aria-pressed')).toBe('false')
  })

  it('뷰어를 연 뒤 저장소 접근이 막히면 접근 불가 안내', async () => {
    seed([SONG_A, SONG_B])
    await openFromList('B')
    blockLocalStorage()

    await click(button('즐겨찾기'))

    expect(alerts()[0]?.textContent).toContain('이 브라우저에서는 저장소를 사용할 수 없어요.')
    expect(alerts()[0]?.textContent).toContain('사생활 보호 모드')
    expect(button('즐겨찾기').getAttribute('aria-pressed')).toBe('false')
  })

  it('안내 닫기: 키보드로 닫으면 실패한 동작의 버튼으로 포커스가 돌아가고, 포인터로 닫으면 포커스를 옮기지 않는다', async () => {
    seed([SONG_A, SONG_B])
    await openFromList('B')
    failWrites()

    await click(button('즐겨찾기'))
    await click(button('안내 닫기'))
    expect(alerts()).toHaveLength(0)
    expect(buttons('안내 닫기')).toHaveLength(0)
    expect(document.activeElement).toBe(button('즐겨찾기'))
    expect(button('즐겨찾기').hasAttribute('aria-describedby')).toBe(false)

    await click(button('즐겨찾기'))
    lyricsMain().focus()
    await tap(button('안내 닫기'))
    expect(alerts()).toHaveLength(0)
    expect(document.activeElement).toBe(lyricsMain())
  })
})

// ---------------------------------------------------------------------------
// 삭제
// ---------------------------------------------------------------------------

describe('삭제', () => {
  it('확인 대화상자: 문구·버튼·처음 포커스 취소. 취소하면 쓰기 0회·뷰어 그대로·포커스는 곡 삭제', async () => {
    const before = seed([SONG_A, SONG_B])
    await openFromList('A')
    const main = lyricsMain()
    main.scrollTop = 200
    const write = setItemSpy()
    const removeSpy = vi.spyOn(Storage.prototype, 'removeItem')

    // Safari처럼 누른 버튼에 포커스가 가지 않아도 대화상자가 닫힐 때 '곡 삭제'로 돌아온다
    await tap(button('곡 삭제'))

    const dialog = openDialog()
    expect(dialog).not.toBeNull()
    expect(dialog?.getAttribute('role')).toBe('alertdialog')
    expect(dialog?.getAttribute('aria-modal')).toBe('true')
    const labelId = dialog?.getAttribute('aria-labelledby') ?? ''
    expect(document.getElementById(labelId)?.textContent).toBe(DELETE_MESSAGE)
    expect(Array.from(dialog?.querySelectorAll('button') ?? []).map((b) => b.textContent)).toEqual(['취소', '삭제'])
    expect(document.activeElement).toBe(button('취소'))
    // 대화상자는 role="alertdialog"라 role="alert"로 세지 않는다
    expect(alerts()).toHaveLength(0)

    await click(button('취소'))

    expect(openDialog()).toBeNull()
    expect(document.querySelector('dialog')).toBeNull()
    expect(write).not.toHaveBeenCalled()
    expect(removeSpy).not.toHaveBeenCalled()
    expect(rawSongs()).toBe(before)
    expect(document.activeElement).toBe(button('곡 삭제'))
    expect(lyricsMain()).toBe(main)
    expect(main.scrollTop).toBe(200)
    expect(window.location.hash).toBe(songHash('A'))
    expect(headerItems()[1]).toBe('h1:유리별')
  })

  it('Esc(대화상자 cancel 이벤트)는 취소와 같다', async () => {
    const before = seed([SONG_A, SONG_B])
    await openFromList('A')
    const write = setItemSpy()

    await click(button('곡 삭제'))
    const dialog = openDialog()
    if (!dialog) throw new Error('대화상자 없음')
    const cancel = new Event('cancel', { cancelable: true })
    await act(async () => {
      dialog.dispatchEvent(cancel)
    })

    // 브라우저가 바로 닫지 않게 막고(preventDefault) 취소로 처리한다
    expect(cancel.defaultPrevented).toBe(true)
    expect(openDialog()).toBeNull()
    expect(write).not.toHaveBeenCalled()
    expect(rawSongs()).toBe(before)
    expect(document.activeElement).toBe(button('곡 삭제'))
  })

  it('삭제: 연타해도 deleteSong은 한 번, 그 곡만 지우고 목록(history.back)으로 간다', async () => {
    seed([SONG_A, SONG_B, SONG_C])
    await openFromList('B')
    const length = window.history.length
    const backSpy = vi.spyOn(window.history, 'back')
    await click(button('곡 삭제'))
    const write = setItemSpy()
    // deleteSong은 부를 때마다 곡 키를 한 번 읽는다. 두 번째 호출은 곡이 이미 없어 쓰지 않고 not-found를 돌려주므로
    // 쓰기 횟수만으로는 알 수 없어 읽기 횟수와 실패 안내 유무로 함께 확인한다
    const read = vi.spyOn(Storage.prototype, 'getItem')
    const songReads = () => read.mock.calls.filter(([key]) => key === SONGS_KEY).length

    const confirm = button('삭제')
    // 다시 그리기 전에 연달아 온 누름(더블 탭)과, 다시 그린 뒤 이동이 도착하기 전의 누름
    await act(async () => {
      confirm.click()
      confirm.click()
    })
    await act(async () => {
      confirm.click()
    })

    expect(songReads()).toBe(1)
    expect(write).toHaveBeenCalledTimes(1)
    expect(alerts()).toHaveLength(0)
    expect(storedSongs()).toEqual([SONG_A, SONG_C])
    expect(backSpy).toHaveBeenCalledTimes(1)

    await settle()
    expect(window.location.hash).toBe('#/')
    expect(window.history.length).toBe(length)
  })

  it('주소로 바로 연 뷰어에서 삭제하면 현재 항목을 목록 주소로 바꾼다(히스토리 길이 그대로)', async () => {
    seed([SONG_A, SONG_B])
    await openDirect('A')
    const length = window.history.length
    const backSpy = vi.spyOn(window.history, 'back')

    await confirmDelete()

    expect(storedSongs()).toEqual([SONG_B])
    expect(backSpy).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('#/')
    expect(window.history.length).toBe(length)
  })

  it('마지막 곡을 지우면 빈 목록을 기록하고, 다시 읽어도 샘플을 넣지 않는다', async () => {
    seed([SONG_A])
    await openFromList('A')

    await confirmDelete()

    expect(rawSongs()).toBe('{"initialized":true,"songs":[]}')
    expect(storage.getSongs()).toEqual([])
    expect(storage.getSongLoadStatus()).toBe('ok')
    expect(rawSongs()).toBe('{"initialized":true,"songs":[]}')
  })

  it('write-failed: 대화상자를 닫고 이유를 알린다. 곡·주소·포커스 그대로, 원인을 없애고 다시 삭제하면 한 번 반영', async () => {
    const before = seed([SONG_A, SONG_B])
    await openFromList('A')
    const main = lyricsMain()
    main.scrollTop = 120
    const failing = failWrites()

    await confirmDelete()

    expect(failing).toHaveBeenCalledTimes(1)
    expect(openDialog()).toBeNull()
    expect(rawSongs()).toBe(before)
    const shown = alerts()
    expect(shown).toHaveLength(1)
    expect(shown[0].textContent).toContain('곡을 삭제하지 못했어요')
    expect(shown[0].textContent).toContain('저장 공간이 부족하거나 저장하지 못했어요.')
    expect(shown[0].textContent).toContain('곡은 삭제되지 않았어요. 다시 시도해 주세요.')
    expect(button('곡 삭제').getAttribute('aria-describedby')).toBe(shown[0].id)
    expect(button('즐겨찾기').hasAttribute('aria-describedby')).toBe(false)
    expect(document.activeElement).toBe(button('곡 삭제'))
    expect(window.location.hash).toBe(songHash('A'))
    expect(headerItems()[1]).toBe('h1:유리별')
    expect(lyricsMain()).toBe(main)
    expect(main.scrollTop).toBe(120)

    failing.mockRestore()
    const write = setItemSpy()
    const backSpy = vi.spyOn(window.history, 'back')
    await confirmDelete()

    expect(write).toHaveBeenCalledTimes(1)
    expect(storedSongs()).toEqual([SONG_B])
    expect(backSpy).toHaveBeenCalledTimes(1)
  })

  it('뷰어를 연 뒤 저장값이 손상되면 지우지 않고 손상 안내, 원문 문자열 그대로', async () => {
    seed([SONG_A, SONG_B])
    await openFromList('A')
    const broken = JSON.stringify({ initialized: true, songs: [SONG_A, { ...SONG_B, title: '   ' }] })
    localStorage.setItem(SONGS_KEY, broken)
    const write = setItemSpy()
    const backSpy = vi.spyOn(window.history, 'back')

    await confirmDelete()

    expect(write).not.toHaveBeenCalled()
    expect(backSpy).not.toHaveBeenCalled()
    expect(rawSongs()).toBe(broken)
    expect(alerts()).toHaveLength(1)
    expect(alerts()[0]?.textContent).toContain('곡을 삭제하지 못했어요')
    expect(alerts()[0]?.textContent).toContain('저장된 곡 데이터가 손상돼 변경 내용을 저장하지 않았어요.')
    expect(alerts()[0]?.textContent).toContain('곡은 삭제되지 않았어요. 원본 데이터는 지우지 않고 그대로 보존하고 있어요.')
    expect(window.location.hash).toBe(songHash('A'))
  })

  it('뷰어를 연 뒤 저장소 접근이 막히면 지우지 않고 접근 불가 안내(사생활 보호 모드 확인), 저장값 그대로', async () => {
    const before = seed([SONG_A, SONG_B])
    await openFromList('A')
    const backSpy = vi.spyOn(window.history, 'back')
    blockLocalStorage()

    await confirmDelete()

    expect(backSpy).not.toHaveBeenCalled()
    expect(openDialog()).toBeNull()
    const shown = alerts()
    expect(shown).toHaveLength(1)
    expect(shown[0].textContent).toContain('곡을 삭제하지 못했어요')
    expect(shown[0].textContent).toContain('이 브라우저에서는 저장소를 사용할 수 없어요.')
    expect(shown[0].textContent).toContain(
      '곡은 삭제되지 않았어요. 사생활 보호 모드이거나 사이트 데이터 저장이 차단돼 있는지 확인해 주세요.',
    )
    expect(window.location.hash).toBe(songHash('A'))
    expect(headerItems()[1]).toBe('h1:유리별')

    // 접근이 다시 되면 저장값은 그대로다
    if (originalLocalStorage) Object.defineProperty(window, 'localStorage', originalLocalStorage)
    expect(rawSongs()).toBe(before)
  })

  it('이미 다른 곳에서 지운 곡이면 not-found 안내, 다른 곡은 그대로', async () => {
    seed([SONG_A, SONG_B])
    await openFromList('A')
    const without = seed([SONG_B])
    const write = setItemSpy()

    await confirmDelete()

    expect(write).not.toHaveBeenCalled()
    expect(rawSongs()).toBe(without)
    expect(alerts()[0]?.textContent).toContain('곡을 찾을 수 없어요. 다른 탭이나 창에서 이미 삭제되었을 수 있어요.')
  })

  it('즐겨찾기 실패 안내가 있는 상태에서 다른 동작이 성공하면 안내가 사라진다', async () => {
    seed([SONG_A, SONG_B])
    await openFromList('A')
    const failing = failWrites()
    await click(button('즐겨찾기'))
    expect(alerts()).toHaveLength(1)
    failing.mockRestore()

    await click(button('즐겨찾기'))
    expect(alerts()).toHaveLength(0)
  })
})

// ---------------------------------------------------------------------------
// 배치: 헤더 줄바꿈 묶음과 쓰기 실패 안내의 자리
// ---------------------------------------------------------------------------

describe('배치', () => {
  /** class 속성의 토큰들(Tailwind 클래스) */
  function classes(el: Element | null | undefined): string[] {
    return (el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
  }

  function header(): HTMLElement {
    const found = scope().querySelector('header')
    if (!found) throw new Error('헤더 없음')
    return found
  }

  it('헤더: 목록 복귀·제목·버튼 묶음 순서, 즐겨찾기·수정·삭제는 한 묶음으로 함께 다음 줄로 내려가고 제목은 3rem보다 좁을 때만 줄바꿈시킨다', async () => {
    seed([SONG_A])
    await openFromList('A')

    const h1 = header().querySelector('h1')
    const group = button('즐겨찾기').parentElement
    expect(Array.from(header().children)).toEqual([button('목록으로 돌아가기'), h1, group])
    expect(Array.from(group?.children ?? []).map((el) => el.getAttribute('aria-label'))).toEqual(['즐겨찾기', '곡 수정', '곡 삭제'])
    // 폭이 모자라면 줄을 바꾸고(flex-wrap), 묶음은 다음 줄 오른쪽 끝에 줄어들지 않고 붙는다(ml-auto·shrink-0).
    // 제목은 기본 폭 3rem에서 남는 폭을 다 쓰며 말줄임한다. 3rem보다 좁아질 때만 묶음이 내려간다(6rem이면 280px 폭·글자 1.5배
    // 390px·글자 2배 가로 568px에서도 두 줄이 되어 가사 영역이 준다)
    expect(classes(header())).toContain('flex-wrap')
    expect(classes(h1)).toEqual(expect.arrayContaining(['min-w-0', 'flex-[1_1_3rem]', 'truncate']))
    expect(classes(group)).toEqual(expect.arrayContaining(['ml-auto', 'shrink-0']))
  })

  it.each<[string, () => Promise<void>]>([
    ['즐겨찾기', () => click(button('즐겨찾기'))],
    ['삭제', confirmDelete],
  ])(
    '쓰기 실패 안내(%s)는 헤더 밖, 가사 본문과 같은 가사 영역 상자 안에서 아래쪽에 상자 높이를 넘지 않게 겹치고 본문만 스크롤한다',
    async (_label, fail) => {
      seed([SONG_A, SONG_B])
      await openFromList('A')
      const main = lyricsMain()
      main.scrollTop = 250
      // 가사 영역 상자: 헤더의 형제(뷰어 바로 아래)이고, 실패 전에는 가사 본문만 담는다
      const area = main.parentElement
      if (!area) throw new Error('가사 영역 상자 없음')
      expect(area.parentElement).toBe(header().parentElement)
      expect(area).not.toBe(header().parentElement)
      expect(Array.from(area.children)).toEqual([main])
      // 가사 본문은 상자를 꽉 채우고 그 안에서만 스크롤한다
      expect(classes(main)).toEqual(expect.arrayContaining(['min-h-0', 'flex-1', 'overflow-y-auto']))
      failWrites()

      await fail()

      const shown = alerts()
      expect(shown).toHaveLength(1)
      const alert = shown[0]
      // 안내는 헤더·가사 본문 밖, 가사 영역 상자 안에서 가사 본문 다음(문서 순서 = Tab 순서: 헤더 → 가사 → 안내. 안내 본문이
      // 넘쳐 스크롤 상자가 되면 Chromium은 그 본문도 안내 닫기 앞에서 한 번 멈춘다)
      expect(header().contains(alert)).toBe(false)
      expect(main.contains(alert)).toBe(false)
      expect(area.children).toHaveLength(2)
      const notice = area.children[1]
      expect(area.children[0]).toBe(main)
      expect(notice.contains(alert)).toBe(true)
      // 닫기 버튼은 안내 상자 안, 알림 내용(role="alert") 밖
      const close = button('안내 닫기')
      const card = alert.closest('.pointer-events-auto')
      expect(card !== null && notice.contains(card) && card.contains(close)).toBe(true)
      expect(alert.contains(close)).toBe(false)
      // 배치 클래스: 가사 영역 상자가 기준(relative)이고, 안내는 그 아래쪽에 붙어(absolute·bottom-0) 상자 높이를 넘지 않으며
      // (max-h-full) 누름은 통과시킨다(pointer-events-none, 안내 상자만 누를 수 있음). 본문이 넘치면 알림 내용 안에서 스크롤한다
      expect(classes(area)).toEqual(expect.arrayContaining(['relative', 'flex', 'flex-col', 'flex-1', 'min-h-0']))
      expect(classes(notice)).toEqual(
        expect.arrayContaining(['pointer-events-none', 'absolute', 'bottom-0', 'max-h-full', 'flex', 'flex-col']),
      )
      expect(classes(alert)).toContain('overflow-y-auto')
      expect(classes(close)).toContain('shrink-0')
      // 높이 상한이 알림 내용까지 전해지는 사슬: 안내(max-h-full, 세로 flex) → 카드(min-h-0) → 빨간 테두리 줄(min-h-0) →
      // 알림 내용(줄 높이로 늘어나 overflow-y-auto). 하나라도 빠지면(카드·줄의 min-h-0, 줄의 items-start) 긴 문구가 상한을
      // 넘어 화면 아래로 넘치고 알림 내용이 스크롤되지 않아 끝을 읽을 수 없다. jsdom은 배치를 계산하지 않아 클래스로 고정한다
      const row = alert.parentElement
      expect(card?.parentElement).toBe(notice)
      expect(row?.parentElement).toBe(card)
      expect(classes(card)).toEqual(expect.arrayContaining(['flex', 'flex-col', 'min-h-0']))
      expect(classes(row)).toEqual(expect.arrayContaining(['flex', 'min-h-0']))
      expect(classes(row)).not.toContain('items-start')
      // 가사 본문 요소·스크롤 위치·포커스 가능 여부는 그대로
      expect(lyricsMain()).toBe(main)
      expect(main.scrollTop).toBe(250)
      expect(main.tabIndex).toBe(0)

      // 닫으면 가사 영역 상자에는 다시 가사 본문만 남는다
      await click(close)
      expect(alerts()).toHaveLength(0)
      expect(Array.from(area.children)).toEqual([main])
    },
  )
})

// ---------------------------------------------------------------------------
// 수정
// ---------------------------------------------------------------------------

describe('수정', () => {
  it("'곡 수정'은 그 곡의 수정 폼 주소를 쌓는다(인코딩한 ID, fromViewer), 쓰기 0회", async () => {
    seed([SONG_A, SONG_SPECIAL])
    await openFromList(SONG_SPECIAL.id)
    const length = window.history.length
    const write = setItemSpy()

    await click(button('곡 수정'))

    expect(window.location.hash).toBe('#/edit/' + encodeURIComponent(SONG_SPECIAL.id))
    expect(window.history.state).toEqual({ idx: 2, fromViewer: true })
    expect(window.history.length).toBe(length + 1)
    expect(write).not.toHaveBeenCalled()
  })
})

// ---------------------------------------------------------------------------
// App 통합: 목록 ↔ 뷰어
// ---------------------------------------------------------------------------

describe('App 통합', () => {
  /** 목록 카드 순서와 별(aria-pressed) */
  function listCards(): { id: string | undefined; pressed: string | null }[] {
    return Array.from(scope().querySelectorAll<HTMLAnchorElement>('a[data-song-id]')).map((card) => {
      const star = card.parentElement?.querySelector('button[aria-pressed]')
      return { id: card.dataset.songId, pressed: star?.getAttribute('aria-pressed') ?? null }
    })
  }

  function card(id: string): HTMLAnchorElement {
    const found = Array.from(scope().querySelectorAll<HTMLAnchorElement>('a[data-song-id]')).find(
      (el) => el.dataset.songId === id,
    )
    if (!found) throw new Error(`카드 ${id} 없음`)
    return found
  }

  async function mountApp(): Promise<void> {
    await start([{ hash: '#/', state: null }])
    await render(createElement(App))
  }

  it('뷰어에서 별을 켜고 목록으로 돌아오면 별과 정렬(즐겨찾기 먼저, 수정 시각 내림차순)이 저장값과 같다', async () => {
    seed([SONG_A, SONG_B, SONG_C, SONG_D])
    await mountApp()
    expect(listCards()).toEqual([
      { id: 'C', pressed: 'true' },
      { id: 'A', pressed: 'true' },
      { id: 'B', pressed: 'false' },
      { id: 'D', pressed: 'false' },
    ])

    await click(card('D'))
    expect(window.history.state).toEqual({ idx: 1, fromList: true })
    await click(button('즐겨찾기'))
    expect(button('즐겨찾기').getAttribute('aria-pressed')).toBe('true')
    await click(button('목록으로 돌아가기'))
    await settle()

    expect(scope().querySelector('h1')?.textContent).toBe('노래방 가사')
    // D가 가장 최근에 바뀐 즐겨찾기라 맨 앞
    expect(listCards()).toEqual([
      { id: 'D', pressed: 'true' },
      { id: 'C', pressed: 'true' },
      { id: 'A', pressed: 'true' },
      { id: 'B', pressed: 'false' },
    ])
    // 목록으로 돌아오면 방금 본 곡 카드에 포커스
    expect(document.activeElement).toBe(card('D'))
  })

  it('뷰어에서 삭제하면 목록에서 그 카드만 사라지고, 마지막 곡이면 첫 곡 등록 안내가 보인다', async () => {
    seed([SONG_A, SONG_B])
    await mountApp()

    await click(card('A'))
    await confirmDelete()
    await settle()
    expect(listCards().map((c) => c.id)).toEqual(['B'])
    expect(document.querySelector('dialog')).toBeNull()

    await click(card('B'))
    await confirmDelete()
    await settle()
    expect(listCards()).toEqual([])
    expect(scope().textContent).toContain('저장된 곡이 없어요')
    expect(buttons('첫 번째 곡 등록하기')).toHaveLength(1)
    expect(rawSongs()).toBe('{"initialized":true,"songs":[]}')
  })
})

describe('가사 보기 설정', () => {
  it('원문을 숨겨도 혼합 줄과 파트 표기를 그대로 보이고, HTML 모양의 내용은 실행하지 않는다', async () => {
    const visible = '愛してる (아이시테루)\r\n[후렴]\n<img src=x onerror="alert(1)">'
    const raw = seed([{ ...SONG_A, lyrics: '朝の光\r\n' + visible }])
    await openDirect('A')
    await click(button('원문 표시'))
    expect(lyricsMain().textContent).toBe(visible)
    expect(lyricsMain().querySelector('img')).toBeNull()
    expect(button('원문 표시').getAttribute('aria-pressed')).toBe('false')
    await click(button('발음 강조'))
    expect(lyricsMain().textContent).toBe(visible)
    expect(button('발음 강조').getAttribute('aria-pressed')).toBe('false')
    expect(rawSongs()).toBe(raw)
  })

  it('일본어와 공백만 남는 곡은 저장이 거부되어도 다시 볼 수 있고, 성공하면 경고가 사라진다', async () => {
    const lyrics = '星\n\n  \r\n夜'
    const raw = seed([{ ...SONG_A, lyrics }])
    const legacy = { fontSize: 28, showOriginal: false, autoStyleLyrics: false }
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(legacy))
    await openDirect('A')
    const write = failWrites()
    await click(button('원문 다시 보기'))
    expect(document.activeElement).toBe(lyricsMain())
    expect(lyricsMain().textContent).toBe(lyrics)
    expect(storage.getSettings()).toEqual(legacy)
    expect(scope().querySelector('[role=status]')?.textContent).toContain('저장하지 못')
    write.mockRestore()
    await click(button('다시 시도'))
    expect(scope().querySelector('[role=status]')).toBeNull()
    expect(storage.getSettings()).toEqual({ ...legacy, showOriginal: true })
    expect(rawSongs()).toBe(raw)
  })

  it('다른 탭이 끈 화면 유지와 원문 표시 설정은 글자 크기 변경 때 덮어쓰지 않는다', async () => {
    seed([SONG_A])
    await openDirect('A')
    storage.saveSettings({ showOriginal: false, keepScreenOn: false })
    await click(button('글자 크게'))
    expect(storage.getSettings()).toEqual({ fontSize: 24, showOriginal: false, autoStyleLyrics: true, keepScreenOn: false })
    expect(lyricsMain().querySelector('[data-kind=original]')).toBeNull()
  })
})
