/**
 * 곡 폼 화면(SongFormPage) 테스트 (vitest + jsdom).
 * - 실제 저장소(localStorage)와 라우터를 그대로 쓰고, 화면은 실제 입력 이벤트로 조작한다.
 *   App 없이 폼 화면만 마운트하므로 저장에 성공해도 화면이 바뀌지 않는다. 이동은 location·history로 확인하고,
 *   같은 폼에 연달아 제출하는 경우(중복 탭·Enter 연타가 다시 그려지기 전에 들어온 경우)를 그대로 재현할 수 있다.
 * - 라우터는 모듈 상태(확정 항목·차단)를 가지므로 테스트마다 시작 주소를 정한 뒤 모듈을 새로 불러온다(vi.resetModules).
 * - jsdom에 없는 <dialog>.showModal·close와 scrollIntoView·window.scrollBy는 최소 동작으로 채운다. 대화상자의 실제 모달 동작·포커스,
 *   브라우저 뒤로가기 차단, 레이아웃(320px·sticky 헤더)은 실제 Chromium 브라우저 확인으로 넘긴다.
 * - 제출 때 첫 오류 필드를 보이게 하는 스크롤은 화면 위치(getBoundingClientRect)와 보이는 영역(innerHeight·visualViewport)을
 *   흉내 내 어느 경우에 얼마나 스크롤하는지(window.scrollBy 호출)를 고정한다. scrollBy는 흉내 낸 위치를 그만큼 옮기고(문서 스크롤
 *   범위를 정하면 그 끝에서 막힌다), 확대·화면 키보드로 문서가 막혔을 때 보이는 영역을 옮기는 표지 scrollIntoView와 가사 칸 안
 *   스크롤(scrollTop)도 흉내 내 고정한다. 가사 칸의 커서 줄은 jsdom에서 복제 칸의 scrollHeight가
 *   0이라 줄바꿈 수 어림으로 정해지고, 실측 경로는 복제 칸의 scrollHeight만 흉내 내 따로 고정한다. jsdom은 배치를 계산하지 않으므로
 *   실제 위치(고정 헤더 아래 레이블·커서 줄·오류 문구, 낮은 화면·가로 화면·글자 200%·확대 200%, NBSP 줄의 자동 줄바꿈)는 빌드한
 *   앱을 Chromium에서 열어 확인한다.
 * - 보이지 않는 문자는 소스에 실제 문자 대신 \u{XXXX} 이스케이프로 적는다.
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Song } from '../src/types/song.ts'
import type { SongFormPageProps } from '../src/pages/SongFormPage.tsx'

type PageModule = typeof import('../src/pages/SongFormPage.tsx')
type StorageModule = typeof import('../src/storage/songStorage.ts')

const SONGS_KEY = 'karaoke.songs.v1'
const LEAVE_MESSAGE = '작성 중인 내용이 사라집니다. 나가시겠습니까?'

/** CRLF 가사·앞뒤 공백 제목을 가진 저장 곡(가사 외 필드만 고쳤을 때 원문 보존 확인용) */
const SONG_A: Song = {
  id: 'song-a',
  title: '  유리별 ',
  artist: 'Haru',
  tjNumber: '00123',
  kyNumber: '53001',
  lyrics: 'ガラスの星\r\n가라스노 호시\r\n\r\n  들여쓴 줄  ',
  isFavorite: true,
  createdAt: 1000,
  updatedAt: 2000,
}
const SONG_B: Song = {
  id: 'song-b',
  title: '새벽길',
  artist: '미오',
  tjNumber: '81128',
  lyrics: '새벽 길을 걸어',
  isFavorite: false,
  createdAt: 1500,
  updatedAt: 1500,
}

/** QA 02 신규 등록 값: 가수 없음, 앞자리 0 번호, 들여쓰기·빈 줄·일한 혼합·앞뒤 공백 가사 */
const NEW_LYRICS = '  夜に駆ける\n  요루니 카케루\n\n\n沈むように溶けてゆくように\n시즈무 요오니 토케테 유쿠 요오니  \n'

let Page: PageModule['default']
let storage: StorageModule
let root: Root | null = null
let container: HTMLElement | null = null

const originalLocalStorage = Object.getOwnPropertyDescriptor(window, 'localStorage')
const originalShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal')
const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close')
const originalScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')
const originalScrollBy = Object.getOwnPropertyDescriptor(window, 'scrollBy')

beforeAll(() => {
  // jsdom에는 없다. 대화상자가 열리고 닫히는 것(open 속성)만 흉내 낸다
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open')
  }
  Element.prototype.scrollIntoView = function scrollIntoView() {}
  // jsdom은 구현하지 않아 부르면 오류를 출력한다. 오류 필드 스크롤 시험은 spy로 호출만 본다
  window.scrollBy = function scrollBy() {}
})

afterAll(() => {
  for (const [target, key, descriptor] of [
    [HTMLDialogElement.prototype, 'showModal', originalShowModal],
    [HTMLDialogElement.prototype, 'close', originalClose],
    [Element.prototype, 'scrollIntoView', originalScrollIntoView],
    [window, 'scrollBy', originalScrollBy],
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
  // 라우터 모듈 상태는 폼을 새로 불러오며 초기화되고, 저장소는 폼이 쓰는 것과 같은 인스턴스를 쓰도록 함께 불러온다
  const [pageModule, storageModule] = await Promise.all([
    import('../src/pages/SongFormPage.tsx'),
    import('../src/storage/songStorage.ts'),
  ])
  Page = pageModule.default
  storage = storageModule
}

async function mount(props: SongFormPageProps): Promise<void> {
  const element = document.createElement('div')
  document.body.append(element)
  container = element
  const created = createRoot(element)
  root = created
  await act(async () => {
    created.render(createElement(Page, props))
  })
}

/** 주소로 바로 연 신규 폼 */
async function openNewDirect(): Promise<void> {
  await start([{ hash: '#/new', state: null }])
  await mount({ mode: 'new' })
}

/** 목록에서 연 신규 폼(앞 항목이 목록) */
async function openNewFromList(): Promise<void> {
  await start([
    { hash: '#/', state: { idx: 0 } },
    { hash: '#/new', state: { idx: 1, fromList: true } },
  ])
  await mount({ mode: 'new' })
}

/** 뷰어에서 연 수정 폼(앞 항목이 그 곡의 뷰어) */
async function openEditFromViewer(id: string): Promise<void> {
  await start([
    { hash: '#/song/' + encodeURIComponent(id), state: { idx: 0, fromList: true } },
    { hash: '#/edit/' + encodeURIComponent(id), state: { idx: 1, fromViewer: true } },
  ])
  await mount({ mode: 'edit', songId: id })
}

/** 주소로 바로 연 수정 폼 */
async function openEditDirect(id: string): Promise<void> {
  await start([{ hash: '#/edit/' + encodeURIComponent(id), state: null }])
  await mount({ mode: 'edit', songId: id })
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
  if (!container) throw new Error('mount() 먼저')
  return container
}

/** 레이블 문구가 정확히 같은 입력 요소 */
function field(label: string): HTMLInputElement | HTMLTextAreaElement {
  const labels = Array.from(scope().querySelectorAll('label')).filter((el) => el.textContent === label)
  expect(labels, `레이블 '${label}'`).toHaveLength(1)
  const control = labels[0].control
  if (!(control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement)) {
    throw new Error(`레이블 '${label}'에 연결된 입력 요소 없음`)
  }
  return control
}

/** 보이는 이름이 정확히 같은 버튼들(대화상자 포함, 문서 전체) */
function buttons(name: string): HTMLButtonElement[] {
  return Array.from(document.querySelectorAll('button')).filter((el) => el.textContent?.trim() === name)
}

function button(name: string): HTMLButtonElement {
  const found = buttons(name)
  expect(found, `버튼 '${name}'`).toHaveLength(1)
  return found[0]
}

function alerts(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="alert"]'))
}

function openDialog(): HTMLDialogElement | null {
  return document.querySelector('dialog[open]')
}

/** 실제 입력처럼 값을 넣는다(React가 보는 input 이벤트) */
async function type(label: string, value: string): Promise<void> {
  const el = field(label)
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  if (!setter) throw new Error('value setter 없음')
  await act(async () => {
    setter.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

/** 실제 클릭처럼 포커스를 옮긴 뒤 누른다(jsdom의 click()은 포커스를 옮기지 않는다) */
async function click(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.focus()
    el.click()
  })
}

async function save(): Promise<void> {
  await click(button('저장'))
}

/** 다섯 필드의 화면 값 */
function screenValues() {
  return {
    title: field('곡 제목').value,
    artist: field('가수').value,
    tjNumber: field('TJ 번호').value,
    kyNumber: field('금영(KY) 번호').value,
    lyrics: field('가사').value,
  }
}

function setItemSpy() {
  return vi.spyOn(Storage.prototype, 'setItem')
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

/** 화면 위치(뷰포트 기준 px): [위끝, 아래끝] */
type Span = readonly [number, number]

/** 폼 헤더(sticky): 최소 높이 56px(min-h-14) + 아래 테두리 1px, 위쪽 안전 영역 0 */
const HEADER_SPAN: Span = [0, 57]

/**
 * 폼 헤더와 오류 필드(레이블·입력·오류 문구)의 화면 위치를 흉내 낸다. 나머지 요소는 jsdom 기본값(모두 0)이다.
 * 오류 문구는 제출한 뒤에 그려지므로 그때의 aria-describedby로 찾는다.
 * pageScroll은 그 뒤 문서를 스크롤한 양(px)이다. 헤더(sticky)를 뺀 필드와 html(문서 원점)이 그만큼 위로 간다
 */
function placeInvalidField(
  control: HTMLElement,
  spans: { label: Span; control: Span; error: Span },
  pageScroll: () => number = () => 0,
) {
  return vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function getBoundingClientRect(
    this: Element,
  ) {
    if (this === document.documentElement) return new DOMRect(0, -pageScroll(), 390, 0)
    const errorId = control.getAttribute('aria-describedby')
    const span =
      this.tagName === 'HEADER'
        ? HEADER_SPAN
        : this instanceof HTMLLabelElement && this.control === control
          ? spans.label
          : this === control
            ? spans.control
            : errorId !== null && this.id === errorId
              ? spans.error
              : null
    if (span === null) return new DOMRect(0, 0, 0, 0)
    const offset = this.tagName === 'HEADER' ? 0 : pageScroll()
    return new DOMRect(16, span[0] - offset, 358, span[1] - span[0])
  })
}

/** layout viewport 높이(document.documentElement.clientHeight)와 boxes에 준 요소의 clientHeight. 나머지는 jsdom 기본값 0 */
function layOutClientHeights(layoutHeight: number, boxes: ReadonlyMap<Element, number> = new Map()) {
  return vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function clientHeight(this: Element) {
    return this === document.documentElement ? layoutHeight : (boxes.get(this) ?? 0)
  })
}

/** 시험 동안 body에 직접 붙은 노드(앱이 잠깐 붙이는 복제 칸·표지)를 모은다. 돌려준 함수가 지켜보기를 끝내고 목록을 준다 */
function watchBodyChildren(): () => Node[] {
  const added: Node[] = []
  const observer = new MutationObserver((records) => {
    for (const record of records) added.push(...record.addedNodes)
  })
  observer.observe(document.body, { childList: true })
  return () => {
    for (const record of observer.takeRecords()) added.push(...record.addedNodes)
    observer.disconnect()
    return added
  }
}

// ---------------------------------------------------------------------------
// 들어올 때
// ---------------------------------------------------------------------------

describe('들어올 때', () => {
  it('신규: 레이블이 있는 다섯 입력, 헤더의 취소·h1·저장, 문서 제목, 제목 입력에 포커스', async () => {
    await openNewDirect()

    const header = scope().querySelector('header')
    expect(header?.querySelector('h1')?.textContent).toBe('곡 추가')
    expect(document.title).toBe('곡 추가 - 노래방 가사')
    expect(screenValues()).toEqual({ title: '', artist: '', tjNumber: '', kyNumber: '', lyrics: '' })

    // 제목·가사만 필수(aria-required). 네이티브 required 대신 noValidate + 인라인 오류
    expect(field('곡 제목').getAttribute('aria-required')).toBe('true')
    expect(field('가사').getAttribute('aria-required')).toBe('true')
    for (const label of ['가수', 'TJ 번호', '금영(KY) 번호']) {
      expect(field(label).hasAttribute('aria-required')).toBe(false)
    }
    for (const label of ['곡 제목', '가수', 'TJ 번호', '금영(KY) 번호', '가사']) {
      expect(field(label).required).toBe(false)
    }
    const form = scope().querySelector('form')
    expect(form?.noValidate).toBe(true)

    // 번호: type="text" + 숫자 키패드, pattern 없음(값은 문자열 그대로)
    for (const label of ['TJ 번호', '금영(KY) 번호']) {
      const input = field(label)
      expect(input).toBeInstanceOf(HTMLInputElement)
      expect((input as HTMLInputElement).type).toBe('text')
      expect(input.inputMode).toBe('numeric')
      expect(input.hasAttribute('pattern')).toBe(false)
    }
    expect(field('가사')).toBeInstanceOf(HTMLTextAreaElement)

    // 헤더 버튼: 취소(type=button), 저장(type=submit, form 속성으로 폼과 연결)
    const cancel = button('취소')
    const submit = button('저장')
    expect(header?.contains(cancel) && header.contains(submit)).toBe(true)
    expect(cancel.type).toBe('button')
    expect(submit.type).toBe('submit')
    expect(submit.form).toBe(form)
    expect(submit.disabled).toBe(false)

    expect(alerts()).toHaveLength(0)
    expect(document.activeElement).toBe(field('곡 제목'))
  })

  it('수정: 저장된 원문으로 채운다(앞뒤 공백 그대로, CRLF 가사는 textarea가 LF로 보여 준다)', async () => {
    seed([SONG_A, SONG_B])
    await openEditFromViewer('song-a')

    expect(scope().querySelector('header h1')?.textContent).toBe('곡 수정')
    expect(document.title).toBe('곡 수정 - 노래방 가사')
    expect(screenValues()).toEqual({
      title: '  유리별 ',
      artist: 'Haru',
      tjNumber: '00123',
      kyNumber: '53001',
      lyrics: 'ガラスの星\n가라스노 호시\n\n  들여쓴 줄  ',
    })
    expect(alerts()).toHaveLength(0)
  })

  it('수정: 없는 곡이면 곡을 찾을 수 없어요와 목록 복귀 버튼 하나만(폼·취소·저장 없음), 누르면 목록', async () => {
    seed([SONG_B])
    const write = setItemSpy()
    await openEditDirect('gone')

    expect(scope().textContent).toContain('곡을 찾을 수 없어요')
    expect(scope().querySelector('form')).toBeNull()
    expect(buttons('저장')).toHaveLength(0)
    expect(buttons('취소')).toHaveLength(0)
    expect(scope().querySelector('header h1')?.textContent).toBe('곡 수정')
    expect(alerts()).toHaveLength(0)

    await click(button('목록으로 돌아가기'))
    expect(window.location.hash).toBe('#/')
    expect(write).not.toHaveBeenCalled()
  })

  it.each([
    ['신규', 'new', '깨진 JSON', '{"initialized":tr'],
    ['수정', 'edit', '깨진 JSON', '{"initialized":tr'],
    [
      '신규',
      'new',
      '정상 곡 + 공백 제목 곡',
      JSON.stringify({ initialized: true, songs: [SONG_A, { ...SONG_B, title: ' \u{3164} ' }] }),
    ],
    [
      '수정',
      'edit',
      '정상 곡 + 공백 가사 곡',
      JSON.stringify({ initialized: true, songs: [SONG_A, { ...SONG_B, lyrics: '\n\u{200B}\n' }] }),
    ],
  ])('%s 폼: 저장값이 손상(%s, %s)이면 손상 안내와 목록 복귀만 보이고 원문은 그대로다', async (_label, mode, _kind, raw) => {
    localStorage.setItem(SONGS_KEY, raw)
    const write = setItemSpy()
    if (mode === 'new') await openNewDirect()
    else await openEditDirect('song-a')

    const shown = alerts()
    expect(shown).toHaveLength(1)
    expect(shown[0].textContent).toContain('저장된 곡을 불러오지 못했어요')
    expect(shown[0].textContent).toContain('손상')
    expect(scope().querySelector('form')).toBeNull()
    expect(buttons('저장')).toHaveLength(0)
    expect(buttons('목록으로 돌아가기')).toHaveLength(1)
    expect(scope().querySelector('header h1')?.textContent).toBe(mode === 'new' ? '곡 추가' : '곡 수정')
    expect(rawSongs()).toBe(raw)
    expect(write).not.toHaveBeenCalled()
  })

  it('저장소에 접근할 수 없으면 접근 불가 안내만 보인다', async () => {
    blockLocalStorage()
    await openNewDirect()

    const shown = alerts()
    expect(shown).toHaveLength(1)
    expect(shown[0].textContent).toContain('저장소에 접근할 수 없어요')
    expect(scope().querySelector('form')).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// 필수값 검사
// ---------------------------------------------------------------------------

describe('필수값 검사(QA 03)', () => {
  it.each([
    { name: '제목만 비움', title: '', lyrics: '가사 한 줄', expectTitle: true, expectLyrics: false },
    { name: '가사만 공백', title: '제목', lyrics: '   \n\t\n\u{3000} ', expectTitle: false, expectLyrics: true },
    { name: '둘 다 비움', title: '', lyrics: '', expectTitle: true, expectLyrics: true },
    {
      name: '보이지 않는 문자만',
      title: '\u{200B}\u{3164}\u{FEFF}',
      lyrics: '\u{2060}\n\u{FFA0}\u{00AD}',
      expectTitle: true,
      expectLyrics: true,
    },
    {
      name: '가사만 보이지 않는 문자',
      title: '제목',
      lyrics: '\u{200B}\u{200D}',
      expectTitle: false,
      expectLyrics: true,
    },
  ])('$name: 해당 필드 아래 오류(aria-invalid·aria-describedby), 첫 오류로 포커스, 쓰기 0회', async (c) => {
    seed([SONG_B])
    await openNewDirect()
    await type('곡 제목', c.title)
    await type('가사', c.lyrics)
    const before = rawSongs()
    const write = setItemSpy()

    await save()

    const expectations = [
      ['곡 제목', c.expectTitle, '곡 제목을 입력해 주세요.'],
      ['가사', c.expectLyrics, '가사를 입력해 주세요.'],
    ] as const
    for (const [label, invalid, message] of expectations) {
      const input = field(label)
      if (invalid) {
        expect(input.getAttribute('aria-invalid')).toBe('true')
        const describedBy = input.getAttribute('aria-describedby')
        expect(describedBy).toBeTruthy()
        expect(document.getElementById(describedBy ?? '')?.textContent).toBe(message)
      } else {
        expect(input.hasAttribute('aria-invalid')).toBe(false)
        expect(input.hasAttribute('aria-describedby')).toBe(false)
        expect(scope().textContent).not.toContain(message)
      }
    }
    expect(document.activeElement).toBe(field(c.expectTitle ? '곡 제목' : '가사'))
    // 입력값은 고치지 않는다(트림한 값을 다시 써 넣지 않음)
    expect(field('곡 제목').value).toBe(c.title)
    expect(write).not.toHaveBeenCalled()
    expect(rawSongs()).toBe(before)
    expect(window.location.hash).toBe('#/new')
    // 필드 오류는 role=alert가 아니다(저장 실패 안내와 손상 안내만 alert)
    expect(alerts()).toHaveLength(0)
    expect(button('저장').disabled).toBe(false)
  })

  // 제출 때 첫 오류 필드를 보이게 하는 스크롤(SongFormPage의 revealInvalidField). 지킬 범위를 정하고 그 범위를 한 화면
  // (헤더 아래끝 + 8px ~ 보이는 영역 아래끝)에 넣는 가장 작은 스크롤 한 번으로 맞춘다.
  // - 위끝: 레이블~입력 위치(가사 칸은 커서 줄)가 한 화면에 들어가면 레이블, 아니면 입력 위치
  // - 아래끝: 입력 위치. 칸 아래 오류 문구는 위끝~문구가 한 화면에 들어갈 때만 넣는다
  // - 위끝이 가려져 있으면 위로, 아래끝이 보이는 영역 아래로 나가 있으면 아래로 스크롤한다. 범위가 한 화면보다 크면 위끝을 맞춘다
  // 브라우저 포커스 스크롤에 기대지 않으므로 커서 줄이 헤더 밑이거나 필드가 화면 아래에 있어도 같은 규칙이다.
  // 스크롤한 뒤에는 지킬 범위를 다시 재고, 문서가 끝에 막혀 아직 한 화면에 들지 않으면 보이는 영역(visualViewport) 자체를 옮긴다.
  // 화면 위치는 흉내 낸 값이다(placeInvalidField). 각 사례는 스크롤한 뒤 레이블·입력 위치·문구가 보이는지(shows)도 자료로 적어
  // 기대 스크롤 양이 뜻한 결과를 내는지 함께 확인한다. 실제 위치는 빌드한 앱을 Chromium에서 열어 확인한다(머리말 참고)
  describe('제출 때 첫 오류 필드 보이기: 지킬 범위를 헤더 아래끝 + 8px부터 보이는 영역 아래끝까지에 넣는 가장 작은 스크롤 한 번', () => {
    /** 가사 칸 위 여백·줄 높이(py-3 12px·leading-relaxed 26px) */
    const PADDING_TOP = 12
    const LINE_HEIGHT = 26

    interface RevealCase {
      name: string
      /** 제목 입력값. 비우면 제목이 첫 오류 필드다 */
      title: string
      /**
       * 가사 입력값과 선택(가사 칸은 커서 줄을 입력 위치로 본다). end·direction이 없으면 caret에 커서만 둔다.
       * 커서는 선택의 움직이는 끝이다(backward면 caret, 아니면 end)
       */
      lyrics?: { value: string; caret: number; end?: number; direction?: 'forward' | 'backward' }
      /** 가사 칸 안 스크롤(field-sizing을 지원하지 않는 브라우저에서 칸 안을 스크롤한 경우) */
      lyricsScrollTop?: number
      innerHeight: number
      /** 있으면 window.visualViewport(화면 키보드·확대로 줄거나 옮겨진 보이는 영역) */
      viewport?: { offsetTop: number; height: number }
      label: Span
      control: Span
      error: Span
      /** window.scrollBy의 top(px). null이면 스크롤하지 않는다 */
      scrollTop: number | null
      /** 스크롤한 뒤 보이는 영역(헤더 아래끝 ~ 보이는 영역 아래끝)에 온전히 들어 있는 부분 */
      shows: { label: boolean; input: boolean; error: boolean }
    }

    /** 흉내 낸 배치에서 입력 위치: 제목은 칸, 가사는 커서 줄(커서 앞 줄바꿈 수 × 줄 높이, 칸 안 스크롤만큼 위) */
    function inputSpan(c: Pick<RevealCase, 'title' | 'lyrics' | 'control' | 'lyricsScrollTop'>): Span {
      if (c.title === '') return c.control
      // 가사를 넣지 않은 사례는 빈 가사라 커서가 첫 줄이다
      const { value, caret, end = caret, direction } = c.lyrics ?? { value: '', caret: 0 }
      const position = direction === 'backward' ? caret : end
      const line = value.slice(0, position).split('\n').length
      const bottom = c.control[0] + PADDING_TOP + line * LINE_HEIGHT - (c.lyricsScrollTop ?? 0)
      return [bottom - LINE_HEIGHT, bottom]
    }

    it.each<RevealCase>([
      {
        name: '위로: 가사 레이블이 헤더에 가려 있고 레이블~커서 줄이 한 화면에 들어가면 레이블 위끝을 헤더 아래 8px에 맞춘다(소수점은 바깥쪽으로 반올림)',
        title: '제목만 있음',
        innerHeight: 568,
        label: [30.4, 50.4],
        control: [58.4, 313.4],
        error: [321.4, 340.6],
        scrollTop: -35,
        shows: { label: true, input: true, error: true },
      },
      {
        name: '위로: 둘 다 비움: 제목 레이블이 가려 있으면 제목 레이블 위끝을 헤더 아래 8px에 맞춘다',
        title: '',
        innerHeight: 568,
        label: [-20, 0],
        control: [8, 56],
        error: [64, 83.2],
        scrollTop: -85,
        shows: { label: true, input: true, error: true },
      },
      {
        // 빈 줄 40개 = 41줄(줄 높이 26px). 레이블~커서 줄(-728 ~ 378) 1106px > 한 화면 779px(65~844)이라 커서 줄(352~378)부터 지킨다.
        // 커서 줄~문구 아래끝 67.2px는 들어가고 이미 보인다
        name: '스크롤 없음: 레이블~커서 줄이 한 화면에 들어가지 않으면 커서 줄부터 지키고, 커서 줄·오류 문구가 이미 보이면 움직이지 않는다(빈 줄 40개 끝에 커서)',
        title: '제목',
        lyrics: { value: '\n'.repeat(40), caret: 40 },
        innerHeight: 844,
        label: [-728, -708],
        control: [-700, 392],
        error: [400, 419.2],
        scrollTop: null,
        shows: { label: false, input: true, error: true },
      },
      {
        // Chromium 320x568 실측과 같은 배치: 포커스 스크롤이 커서를 화면 아래끝에 맞춰 커서 줄(-507 + 12 + 40×26 = 545 ~ 571)이
        // 맨 아래에 있고 오류 문구(591~610.3)는 화면 밖이다. 레이블~커서 줄 1106px > 503px(65~568)이라 커서 줄부터 지킨다.
        // 커서 줄 위끝~문구 아래끝 65.3px ≤ 503px → 610.3 - 568 = 42.3 → 43
        name: '아래로: 레이블~커서 줄이 한 화면에 들어가지 않고 커서 줄~오류 문구는 들어가면 문구 아래끝까지 스크롤한다(빈 줄 40개 끝에 커서, 소수점은 바깥쪽으로 반올림)',
        title: '제목',
        lyrics: { value: '\n'.repeat(40), caret: 40 },
        innerHeight: 568,
        label: [-535, -515],
        control: [-507, 583],
        error: [591, 610.3],
        scrollTop: 43,
        shows: { label: false, input: true, error: true },
      },
      {
        // 화면 키보드로 보이는 높이가 120px(한 화면 55px). 커서 줄(-958 + 12 + 40×26 = 94 ~ 120)은 다 보이고, 커서 줄부터 문구
        // 아래끝(159.2)까지 65.2px > 55px라 문구를 보이면 커서 줄이 헤더 밑으로 간다(기준을 커서 줄 아래끝 120으로 잘못 잡으면
        // 39.2px라 스크롤한다). 커서 줄 일부가 가려진 경우는 아래 '그만큼만' 사례
        name: '스크롤 없음: 커서 줄~오류 문구가 한 화면에 들어가지 않으면 문구 때문에 스크롤하지 않는다(보이는 높이 120px, 커서 줄은 다 보임)',
        title: '제목',
        lyrics: { value: '\n'.repeat(40), caret: 40 },
        innerHeight: 568,
        viewport: { offsetTop: 0, height: 120 },
        label: [-986, -966],
        control: [-958, 132],
        error: [140, 159.2],
        scrollTop: null,
        shows: { label: false, input: true, error: false },
      },
      {
        name: '위로: 커서가 첫 줄이면(빈 줄 40개 앞에 커서) 레이블 위끝을 헤더 아래 8px에 맞춘다',
        title: '제목',
        lyrics: { value: '\n'.repeat(40), caret: 0 },
        innerHeight: 844,
        label: [-728, -708],
        control: [-700, 392],
        error: [400, 419.2],
        scrollTop: -793,
        shows: { label: true, input: true, error: false },
      },
      {
        // 레이블 위끝~문구 아래끝 333.4px ≤ 한 화면 503px(65~568)
        name: '아래로: 레이블~오류 문구가 한 화면에 들어가면 문구 아래끝이 보이는 영역 아래끝에 닿게 스크롤한다',
        title: '제목만 있음',
        innerHeight: 568,
        label: [257, 277],
        control: [285, 563.2],
        error: [571.2, 590.4],
        scrollTop: 23,
        shows: { label: true, input: true, error: true },
      },
      {
        // 가로 화면 등: 레이블 위끝~문구 아래끝 343.2px > 한 화면 255px(65~320). 문구를 보이면 레이블이 헤더 밑으로 간다
        name: '스크롤 없음: 레이블~오류 문구가 한 화면에 들어가지 않으면 문구 때문에 스크롤하지 않는다(레이블·커서 줄을 지킨다)',
        title: '제목만 있음',
        innerHeight: 320,
        label: [70, 90],
        control: [98, 386],
        error: [394, 413.2],
        scrollTop: null,
        shows: { label: true, input: true, error: false },
      },
      {
        name: '스크롤 없음: 이미 보이면(레이블 위끝이 헤더 아래 8px, 문구 아래끝이 보이는 영역 아래끝)',
        title: '제목만 있음',
        innerHeight: 568,
        label: [65, 85],
        control: [93, 540.8],
        error: [548.8, 568],
        scrollTop: null,
        shows: { label: true, input: true, error: true },
      },
      {
        // innerHeight(844) 기준이면 문구가 보이는 것으로 잘못 판단한다
        name: '아래로: 보이는 영역은 visualViewport 기준이다(화면 키보드로 높이 400): 문구가 그 아래로 나가면 스크롤한다',
        title: '제목만 있음',
        innerHeight: 844,
        viewport: { offsetTop: 0, height: 400 },
        label: [100, 120],
        control: [128, 383],
        error: [391, 410.2],
        scrollTop: 11,
        shows: { label: true, input: true, error: true },
      },
      {
        // 확대해 아래로 옮겨 본 경우: 고정 헤더(0~57)는 보이는 영역(200~600) 위에 있다
        name: '위로: visualViewport가 헤더 아래로 옮겨져 있으면 그 위끝 + 8px에 레이블 위끝을 맞춘다',
        title: '제목만 있음',
        innerHeight: 844,
        viewport: { offsetTop: 200, height: 400 },
        label: [190, 210],
        control: [218, 473],
        error: [481, 500.2],
        scrollTop: -18,
        shows: { label: true, input: true, error: true },
      },
      {
        // Chromium 320x568 실측(탭으로 21번째 줄에 커서를 두고 문서를 밀어 그 줄이 헤더 밑에 가린 뒤 저장): 커서 줄 29~55(헤더 0~57).
        // 포커스·커서 드러내기는 커서가 뷰포트 안이라 움직이지 않는다. 레이블~커서 줄 586px > 503px라 커서 줄부터 지키고,
        // 커서 줄~문구 585.3px > 503px라 문구는 넣지 않는다 → 29 - 65 = -36
        name: '위로: 커서 줄이 헤더 밑에 가려 있고 레이블~커서 줄이 한 화면에 들어가지 않으면 커서 줄 위끝을 헤더 아래 8px에 맞춘다(문구는 한 화면에 들어가지 않아 화면 밖에 둔다)',
        title: '제목',
        lyrics: { value: '\n'.repeat(40), caret: 20 },
        innerHeight: 568,
        label: [-531, -511],
        control: [-503, 587],
        error: [595, 614.3],
        scrollTop: -36,
        shows: { label: false, input: true, error: false },
      },
      {
        // 빈 줄 30개(31줄), 21번째 줄에 커서. 커서 줄 29~55가 헤더 밑이고 커서 줄~문구 아래끝 325.3px ≤ 503px라 문구까지 지킨다.
        // 위끝(커서 줄)을 맞추는 한 번의 스크롤 뒤 문구(371~390.3)도 보인다
        name: '위로: 커서 줄이 헤더 밑에 가려 있고 커서 줄~오류 문구가 한 화면에 들어가면 한 번의 스크롤로 커서 줄과 문구가 함께 보인다',
        title: '제목',
        lyrics: { value: '\n'.repeat(30), caret: 20 },
        innerHeight: 568,
        label: [-531, -511],
        control: [-503, 327],
        error: [335, 354.3],
        scrollTop: -36,
        shows: { label: false, input: true, error: true },
      },
      {
        // 가로 568x320에서 입력한 뒤 폼 맨 위로 올라가 저장(포커스 스크롤이 없거나 덜 된 경우): 가사 필드가 보이는 영역 아래에 있다.
        // 레이블~커서 줄(377~443) 66px는 한 화면 255px에 들어가고 문구까지(1145.3px)는 들어가지 않는다 → 443 - 320 = 123
        name: '아래로: 가사 필드가 보이는 영역 아래에 있으면 레이블~커서 줄이 보이게 스크롤한다(빈 줄 40개 앞에 커서, 문구는 한 화면에 들어가지 않음)',
        title: '제목',
        lyrics: { value: '\n'.repeat(40), caret: 0 },
        innerHeight: 320,
        label: [377, 397],
        control: [405, 1495],
        error: [1503, 1522.3],
        scrollTop: 123,
        shows: { label: true, input: true, error: false },
      },
      {
        // 레이블~문구 아래끝 310.2px ≤ 503px → 910.2 - 568 = 342.2 → 343
        name: '아래로: 가사 필드가 보이는 영역 아래에 있고 레이블~오류 문구가 한 화면에 들어가면 문구 아래끝까지 스크롤한다',
        title: '제목만 있음',
        innerHeight: 568,
        label: [600, 620],
        control: [628, 883],
        error: [891, 910.2],
        scrollTop: 343,
        shows: { label: true, input: true, error: true },
      },
      {
        // 빈 줄 40개 끝에 커서: 레이블~커서 줄(377~1483) 1106px > 255px라 커서 줄(1457~1483)부터 지키고, 커서 줄~문구 65.3px는
        // 들어간다 → 1522.3 - 320 = 1202.3 → 1203
        name: '아래로: 가사 필드가 보이는 영역 아래에 있고 레이블~커서 줄이 한 화면에 들어가지 않으면 커서 줄~오류 문구를 보인다(빈 줄 40개 끝에 커서)',
        title: '제목',
        lyrics: { value: '\n'.repeat(40), caret: 40 },
        innerHeight: 320,
        label: [377, 397],
        control: [405, 1495],
        error: [1503, 1522.3],
        scrollTop: 1203,
        shows: { label: false, input: true, error: true },
      },
      {
        // 둘 다 비움, 보이는 높이 160px(한 화면 95px): 레이블~칸(230~306) 76px는 들어가고 문구까지(103.2px)는 들어가지 않는다
        // → 306 - 160 = 146
        name: '아래로: 제목 필드가 보이는 영역 아래에 있어도 같은 규칙이다(레이블~칸은 들어가고 문구는 들어가지 않음)',
        title: '',
        innerHeight: 568,
        viewport: { offsetTop: 0, height: 160 },
        label: [230, 250],
        control: [258, 306],
        error: [314, 333.2],
        scrollTop: 146,
        shows: { label: true, input: true, error: false },
      },
      {
        // 화면 키보드로 보이는 높이 120px: 커서 줄(97~123) 아래 3px가 가려져 있다. 커서 줄~문구(65.2px)는 한 화면 55px에
        // 들어가지 않으므로 커서 줄이 다 보일 만큼만 스크롤한다
        name: '아래로: 커서 줄 일부가 보이는 영역 아래(화면 키보드)에 가려 있으면 그만큼만 스크롤한다(커서 줄~문구는 한 화면에 들어가지 않음)',
        title: '제목',
        lyrics: { value: '\n'.repeat(40), caret: 40 },
        innerHeight: 568,
        viewport: { offsetTop: 0, height: 120 },
        label: [-983, -963],
        control: [-955, 135],
        error: [143, 162.2],
        scrollTop: 3,
        shows: { label: false, input: true, error: false },
      },
      {
        // 보이는 높이 100px(한 화면 35px)에 높이 48px 제목 칸: 아래끝(148)에 맞추면 위끝이 헤더 밑(52)으로 간다.
        // 위끝(100)을 헤더 아래 8px(65)에 맞추고 칸 아래쪽은 잘린다(입력 위치를 온전히 보일 수 없는 극단적인 경우)
        name: '위끝 맞춤: 입력 위치가 한 화면보다 크면(보이는 높이 100px에 높이 48px 제목 칸) 칸 위끝을 헤더 아래 8px에 맞춘다',
        title: '',
        innerHeight: 568,
        viewport: { offsetTop: 0, height: 100 },
        label: [72, 92],
        control: [100, 148],
        error: [156, 175.2],
        scrollTop: 35,
        shows: { label: false, input: false, error: false },
      },
      {
        // 빈 줄 40개 전체를 앞쪽으로 선택: 커서(움직이는 끝)는 끝 줄이다. 첫 줄로 잘못 보면 레이블을 내린다(-793)
        name: '선택 방향: 앞쪽으로 넓힌 선택(forward)은 selectionEnd가 커서다(빈 줄 40개 전체 선택 → 끝 줄, 커서 줄·문구가 이미 보임)',
        title: '제목',
        lyrics: { value: '\n'.repeat(40), caret: 0, end: 40, direction: 'forward' },
        innerHeight: 844,
        label: [-728, -708],
        control: [-700, 392],
        error: [400, 419.2],
        scrollTop: null,
        shows: { label: false, input: true, error: true },
      },
      {
        // 같은 선택을 뒤쪽으로: 커서는 첫 줄이라 레이블~커서 줄이 한 화면에 들어간다
        name: '선택 방향: 뒤쪽으로 넓힌 선택(backward)은 selectionStart가 커서다(빈 줄 40개 전체 선택 → 첫 줄, 레이블을 헤더 아래 8px에)',
        title: '제목',
        lyrics: { value: '\n'.repeat(40), caret: 0, end: 40, direction: 'backward' },
        innerHeight: 844,
        label: [-728, -708],
        control: [-700, 392],
        error: [400, 419.2],
        scrollTop: -793,
        shows: { label: true, input: true, error: false },
      },
      {
        // field-sizing을 지원하지 않는 브라우저: 칸(128~383)이 늘어나지 않고 안에서 끝까지 스크롤(831px)해 끝 줄의 커서가 칸 안
        // 349~375에 보인다. 칸 안 스크롤을 빼지 않으면 커서 줄을 1180~1206으로 잘못 보고 아래로 크게 스크롤한다
        name: '스크롤 없음: 가사 칸 안을 스크롤한 경우 커서 줄은 칸 안 스크롤만큼 위에 있다(레이블·커서 줄·문구가 이미 보임)',
        title: '제목',
        lyrics: { value: '\n'.repeat(40), caret: 40 },
        lyricsScrollTop: 831,
        innerHeight: 568,
        label: [100, 120],
        control: [128, 383],
        error: [391, 410.2],
        scrollTop: null,
        shows: { label: true, input: true, error: true },
      },
      {
        // 경계: 레이블 위끝~커서 줄 아래끝이 한 화면 높이와 같으면(30 ~ 538 = 508px = 573 - 65) 들어가는 것으로 보고 레이블부터 지킨다.
        // 빈 줄 17개 끝에 커서(18번째 줄 58 + 12 + 17×26 = 512 ~ 538) → 30 - 65 = -35. 들어가지 않는다고 보면 커서 줄~문구(512 ~ 577.2)를
        // 지켜 아래로 5만큼 스크롤하고 레이블은 헤더 밑에 남는다
        name: '경계: 레이블~커서 줄이 한 화면 높이와 같으면 레이블 위끝을 헤더 아래 8px에 맞춘다',
        title: '제목',
        lyrics: { value: '\n'.repeat(17), caret: 17 },
        innerHeight: 573,
        label: [30, 50],
        control: [58, 550],
        error: [558, 577.2],
        scrollTop: -35,
        shows: { label: true, input: true, error: false },
      },
      {
        // 경계: 레이블 위끝~문구 아래끝이 한 화면 높이와 같으면(400 ~ 710 = 310px = 375 - 65) 문구도 넣는다 → 710 - 375 = 335.
        // 넣지 않으면 커서 줄 아래끝(466)에 맞춰 91만큼만 스크롤해 문구가 화면 밖에 남는다
        name: '경계: 레이블~오류 문구가 한 화면 높이와 같으면 문구 아래끝까지 스크롤한다',
        title: '제목만 있음',
        innerHeight: 375,
        label: [400, 420],
        control: [428, 683],
        error: [691, 710],
        scrollTop: 335,
        shows: { label: true, input: true, error: true },
      },
    ])('$name', async (c) => {
      seed([SONG_B])
      await openNewDirect()
      await type('곡 제목', c.title)
      if (c.lyrics) {
        await type('가사', c.lyrics.value)
        field('가사').setSelectionRange(c.lyrics.caret, c.lyrics.end ?? c.lyrics.caret, c.lyrics.direction)
      }
      // jsdom은 Tailwind CSS를 읽지 않으므로 가사 칸의 위 여백·줄 높이(py-3 12px·leading-relaxed 26px)를 인라인으로 준다.
      // 테두리는 실제 칸과 같이 0이다(Tailwind preflight가 테두리를 0으로 두고, 경계 ring은 box-shadow라 배치에 들어가지 않는다).
      // jsdom은 배치를 계산하지 않아 복제 칸의 scrollHeight가 0이므로 커서 줄은 줄바꿈 수로 어림하는 경로를 탄다(실측 경로는 아래 시험)
      Object.assign(field('가사').style, {
        borderTopWidth: '0px',
        paddingTop: `${PADDING_TOP}px`,
        lineHeight: `${LINE_HEIGHT}px`,
      })
      if (c.lyricsScrollTop !== undefined) {
        const scrolled = c.lyricsScrollTop
        Object.defineProperty(field('가사'), 'scrollTop', { configurable: true, get: () => scrolled })
      }
      const focused = c.title === '' ? '곡 제목' : '가사'
      const control = field(focused)
      vi.stubGlobal('innerHeight', c.innerHeight)
      if (c.viewport) vi.stubGlobal('visualViewport', c.viewport)
      // 문서 스크롤은 막히지 않는다(scrollBy만큼 필드가 움직인다). layout viewport 높이는 innerHeight다(스크롤바 없음)
      let pageScroll = 0
      placeInvalidField(control, c, () => pageScroll)
      layOutClientHeights(c.innerHeight)
      const focusedAtScroll: (Element | null)[] = []
      const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation((...args: unknown[]) => {
        focusedAtScroll.push(document.activeElement)
        pageScroll += (args[0] as ScrollToOptions).top ?? 0
      })
      const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView')
      const bodyChildren = watchBodyChildren()

      await save()

      expect(document.activeElement).toBe(control)
      // 스크롤한 뒤 다시 잰 지킬 범위가 한 화면에 들어 있거나(문서가 막히지 않음), 범위가 한 화면보다 커서 위끝을 이미 맞췄으므로
      // 보이는 영역을 옮기지 않는다: 표지를 붙이지 않고 scrollIntoView도 부르지 않는다(body에는 복제 칸만 잠깐 붙는다)
      expect(scrollIntoView).not.toHaveBeenCalled()
      expect(bodyChildren().filter((node) => node.nodeName !== 'TEXTAREA')).toEqual([])
      const message = document.getElementById(control.getAttribute('aria-describedby') ?? '')
      expect(message?.textContent).toBe(focused === '곡 제목' ? '곡 제목을 입력해 주세요.' : '가사를 입력해 주세요.')
      if (c.scrollTop === null) {
        expect(scrollBy).not.toHaveBeenCalled()
      } else {
        expect(scrollBy.mock.calls).toEqual([[{ top: c.scrollTop, behavior: 'instant' }]])
        // 포커스를 먼저 옮긴 뒤 맞춘다
        expect(focusedAtScroll).toEqual([control])
      }
      // 자료 확인: 기대 스크롤 뒤 각 부분이 보이는 영역(헤더 아래끝 ~ 보이는 영역 아래끝)에 온전히 들어 있는지
      const dy = c.scrollTop ?? 0
      const viewTop = Math.max(HEADER_SPAN[1], c.viewport?.offsetTop ?? 0)
      const viewBottom = c.viewport ? c.viewport.offsetTop + c.viewport.height : c.innerHeight
      const shown = (span: Span) => span[0] - dy >= viewTop && span[1] - dy <= viewBottom
      expect({ label: shown(c.label), input: shown(inputSpan(c)), error: shown(c.error) }).toEqual(c.shows)
    })

    // ── 커서 줄 실측(복제 칸) ──
    // 실제 브라우저에서는 커서 앞 글자만 넣은 보이지 않는 복제 textarea의 scrollHeight로 커서 줄을 잰다. jsdom은 배치를 계산하지
    // 않으므로 복제 칸(aria-hidden textarea)의 scrollHeight만 흉내 낸다: 값의 줄마다, 글자(NBSP 등)를 한 글자 8px로 놓아 복제 칸
    // 내용 폭(box-sizing·width·좌우 여백·테두리로 계산)에 넘치는 만큼 여러 줄로 센다. 실제 칸의 배치도 같은 규칙으로 정한다
    // (내용 폭 = clientWidth - 좌우 여백). 그래서 복제 칸이 실제 칸과 같은 폭으로 줄을 바꿔야 기대한 스크롤이 나온다

    /** 흉내 낸 글자 폭(px) */
    const GLYPH_WIDTH = 8

    /** text가 내용 폭 width에서 차지하는 줄 수(줄바꿈마다, 넘치는 줄은 여러 줄로) */
    function wrappedLines(text: string, width: number): number {
      return text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil((line.length * GLYPH_WIDTH) / width)), 0)
    }

    /** 복제 칸의 내용 폭: 인라인 스타일의 box-sizing·width·좌우 여백·좌우 테두리 */
    function probeContentWidth(probe: HTMLTextAreaElement): number {
      const style = probe.style
      const value = (name: string) => parseFloat(style.getPropertyValue(name)) || 0
      const width = value('width')
      if (style.getPropertyValue('box-sizing') !== 'border-box') return width
      return width - value('padding-left') - value('padding-right') - value('border-left-width') - value('border-right-width')
    }

    interface ProbeSnapshot {
      parent: Element | null
      ariaHidden: string | null
      tabIndex: number
      id: string
      name: string
      describedBy: string | null
      value: string
      style: Record<string, string>
    }

    /** 흉내 낸 가사 칸: 폭 280px(border-box), 좌우 여백 16px, 위아래 12px, 줄 높이 26px. scrollbar만큼 clientWidth가 좁다 */
    function layOutLyricsBox(lyrics: HTMLTextAreaElement, scrollbar: number) {
      Object.assign(lyrics.style, {
        boxSizing: 'border-box',
        width: '280px',
        paddingTop: `${PADDING_TOP}px`,
        paddingBottom: `${PADDING_TOP}px`,
        paddingLeft: '16px',
        paddingRight: '16px',
        borderTopWidth: '0px',
        borderLeftWidth: '0px',
        borderRightWidth: '0px',
        lineHeight: `${LINE_HEIGHT}px`,
        fontSize: '16px',
        fontFamily: 'sans-serif',
        whiteSpace: 'pre-wrap',
        wordBreak: 'keep-all',
        overflowWrap: 'anywhere',
        letterSpacing: '0.5px',
        tabSize: '4',
      })
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function offsetWidth(this: HTMLElement) {
        return this === lyrics ? 280 : 0
      })
      vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function clientWidth(this: Element) {
        return this === lyrics ? 280 - scrollbar : 0
      })
      const probes: ProbeSnapshot[] = []
      vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function scrollHeight(this: Element) {
        if (!(this instanceof HTMLTextAreaElement) || this.getAttribute('aria-hidden') !== 'true') return 0
        const style: Record<string, string> = {}
        for (let i = 0; i < this.style.length; i += 1) style[this.style[i]] = this.style.getPropertyValue(this.style[i])
        probes.push({
          parent: this.parentElement,
          ariaHidden: this.getAttribute('aria-hidden'),
          tabIndex: this.tabIndex,
          id: this.id,
          name: this.name,
          describedBy: this.getAttribute('aria-describedby'),
          value: this.value,
          style,
        })
        const padding = (parseFloat(this.style.paddingTop) || 0) + (parseFloat(this.style.paddingBottom) || 0)
        return padding + wrappedLines(this.value, probeContentWidth(this)) * LINE_HEIGHT
      })
      return probes
    }

    it.each([
      {
        // Chromium 320x568 WC2와 같은 경우: U+00A0 1200개 + 줄바꿈 10개, 커서는 끝. 줄바꿈 수로는 11번째 줄이지만 NBSP 줄이
        // 39줄로 나뉘어 커서는 49번째 줄이다. 포커스 스크롤이 커서 줄을 화면 아래끝(542~568)에 맞춘 배치에서, 어림으로는
        // 레이블~커서 줄(326px)이 한 화면에 들어가 레이블을 내리지만(-811, 커서 줄이 화면 아래로 나간다), 실측으로는
        // 1314px라 커서 줄부터 지키고 커서 줄~문구(65.3px)를 보인다 → 607.3 - 568 = 39.3 → 40
        name: 'NBSP만 있는 긴 줄이 칸 폭에서 여러 줄로 나뉘면 그 줄 수로 커서 줄을 잡는다(줄바꿈 수로 어림하면 레이블을 내려 커서 줄이 화면 아래로 나간다)',
        nbsp: 1200,
        newlines: 10,
        scrollbar: 0,
        scrollTop: 40,
      },
      {
        // 실제 칸에 세로 스크롤바 15px(내용 폭 233px): NBSP 300개가 11줄 + 줄바꿈 7개 = 18번째 줄. 레이블(60~80)~커서 줄(542~568)
        // 508px > 503px라 커서 줄부터 지키고 문구까지 보인다(40). 복제 칸 폭에서 스크롤바를 빼지 않거나(내용 248px → 10줄)
        // 좌우 여백을 옮기지 않으면(265px → 10줄) 17번째 줄로 잘못 잡아 레이블~커서 줄이 들어간다고 보고 위로 스크롤한다(-5)
        name: '복제 칸은 실제 칸과 같은 내용 폭으로 줄을 바꾼다(세로 스크롤바 폭을 빼고 좌우 여백을 옮긴다)',
        nbsp: 300,
        newlines: 7,
        scrollbar: 15,
        scrollTop: 40,
      },
    ])('실측: $name', async (c) => {
      seed([SONG_B])
      await openNewDirect()
      await type('곡 제목', '제목')
      const value = '\u{A0}'.repeat(c.nbsp) + '\n'.repeat(c.newlines)
      await type('가사', value)
      const lyrics = field('가사') as HTMLTextAreaElement
      lyrics.setSelectionRange(value.length, value.length)
      const probes = layOutLyricsBox(lyrics, c.scrollbar)
      // 포커스 스크롤이 커서 줄을 보이는 영역 아래끝(568)에 맞춘 배치. 실제 칸의 줄 수는 실제 내용 폭(clientWidth - 좌우 여백)으로 센다
      const lines = wrappedLines(value, 280 - c.scrollbar - 32)
      const controlTop = 568 - PADDING_TOP - lines * LINE_HEIGHT
      const controlBottom = controlTop + 2 * PADDING_TOP + lines * LINE_HEIGHT
      vi.stubGlobal('innerHeight', 568)
      placeInvalidField(lyrics, {
        label: [controlTop - 28, controlTop - 8],
        control: [controlTop, controlBottom],
        error: [controlBottom + 8, controlBottom + 27.3],
      })
      const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})

      await save()

      // 복제 칸을 실제로 재서 썼다(커서 앞 글자 전부)
      expect(probes.map((probe) => probe.value)).toEqual([value])
      expect(scrollBy.mock.calls).toEqual([[{ top: c.scrollTop, behavior: 'instant' }]])
    })

    it('실측: 복제 칸은 body 끝에 잠깐 붙여 재고 바로 지운다(보이지 않고 포커스·보조기기에 나타나지 않으며, 줄바꿈에 영향을 주는 스타일과 스크롤바를 뺀 폭만 옮긴다). 포커스·입력값·선택은 그대로다', async () => {
      seed([SONG_B])
      await openNewDirect()
      await type('곡 제목', '제목')
      const value = '\n\n' + '\u{A0}'.repeat(50) + '\n\u{3000}\n'
      await type('가사', value)
      const lyrics = field('가사') as HTMLTextAreaElement
      // 뒤쪽으로 넓힌 선택: 커서(움직이는 끝)는 2번 자리다
      lyrics.setSelectionRange(2, 40, 'backward')
      const probes = layOutLyricsBox(lyrics, 15)
      vi.stubGlobal('innerHeight', 568)
      placeInvalidField(lyrics, { label: [100, 120], control: [128, 383], error: [391, 410.2] })
      vi.spyOn(window, 'scrollBy').mockImplementation(() => {})

      await save()

      expect(probes).toHaveLength(1)
      const [probe] = probes
      expect(probe.parent).toBe(document.body)
      expect({
        ariaHidden: probe.ariaHidden,
        tabIndex: probe.tabIndex,
        id: probe.id,
        name: probe.name,
        describedBy: probe.describedBy,
        value: probe.value,
      }).toEqual({ ariaHidden: 'true', tabIndex: -1, id: '', name: '', describedBy: null, value: '\n\n' })
      expect(probe.style).toMatchObject({
        // 보이지 않고 누를 수 없으며 문서 흐름 밖(왼쪽 위)에 있다
        position: 'absolute',
        top: '0px',
        left: '0px',
        visibility: 'hidden',
        'pointer-events': 'none',
        resize: 'none',
        // 높이 0, 늘어나지 않음: 내용 높이가 scrollHeight로만 나온다. 위아래 여백·테두리 0
        height: '0px',
        'min-height': '0px',
        'max-height': 'none',
        'field-sizing': 'fixed',
        'overflow-y': 'hidden',
        'padding-top': '0px',
        'padding-bottom': '0px',
        'border-top-width': '0px',
        'border-bottom-width': '0px',
        // 실제 칸의 상자 기준과 내용 폭: 계산된 width 280px에서 세로 스크롤바 15px를 뺀다, 좌우 여백은 그대로
        'box-sizing': 'border-box',
        width: '265px',
        'padding-left': '16px',
        'padding-right': '16px',
        // 글꼴·줄 높이·공백과 줄바꿈 규칙·간격
        'font-size': '16px',
        'font-family': 'sans-serif',
        'line-height': '26px',
        'word-break': 'keep-all',
        'overflow-wrap': 'anywhere',
        'letter-spacing': '0.5px',
        'tab-size': '4',
      })
      // pre-wrap(jsdom은 white-space를 두 속성으로 나눠 둔다)
      expect([probe.style['white-space-collapse'], probe.style['text-wrap-mode']]).toEqual(['preserve', 'wrap'])
      // 잰 뒤에는 남지 않는다. 실제 칸의 포커스·입력값·선택은 그대로다
      expect(document.querySelectorAll('textarea')).toHaveLength(1)
      expect(document.activeElement).toBe(lyrics)
      expect(lyrics.value).toBe(value)
      expect([lyrics.selectionStart, lyrics.selectionEnd, lyrics.selectionDirection]).toEqual([2, 40, 'backward'])
    })

    // ── 보이는 영역 옮기기(확대·화면 키보드에서 문서가 스크롤 끝에 막힌 경우) ──
    // 확대(핀치)·화면 키보드로 보이는 영역(visualViewport)이 layout viewport보다 작을 때 window.scrollBy는 문서만 옮긴다. 문서가
    // 스크롤 끝에 막혀 지킬 범위가 아직 한 화면(헤더 아래끝 또는 보이는 영역 위끝 + 8px ~ 보이는 영역 아래끝)에 들지 않으면, 같은
    // 처리기 안에서 다시 재고 남은 만큼 보이는 영역 자체를 옮긴다: 보이는 영역 위끝이 갈 정수 자리(위끝 맞춤 floor(위끝 - 8),
    // 아래끝 맞춤 ceil(아래끝 - 보이는 영역 높이))에 보이지 않는 1px 표지를 body 끝에 붙여 scrollIntoView(block start)를 부르고 바로
    // 지운다. 여기서는 문서 스크롤 범위(막힘)와 보이는 영역, 브라우저의 scrollIntoView(표지를 보이는 영역의 위끝·아래끝 등에 맞추되
    // layout viewport 안에서만 움직임)를 흉내 낸다. 실제 동작은 빌드한 앱을 Chromium에서 확대해 확인한다(Emulation.setPageScaleFactor)

    interface ZoomCase {
      name: string
      title: string
      lyrics?: { value: string; caret: number }
      /** layout viewport 높이(innerHeight = document.documentElement.clientHeight) */
      layoutHeight: number
      /** 저장 전 보이는 영역. null이면 visualViewport가 없다 */
      viewport: { offsetTop: number; offsetLeft: number; width: number; height: number } | null
      /** 문서가 지금 자리에서 더 갈 수 있는 스크롤 양 [위로(0 이하), 아래로(0 이상)] */
      scrollRoom: readonly [number, number]
      label: Span
      control: Span
      error: Span
      /** window.scrollBy의 top. null이면 스크롤하지 않는다 */
      scrollTop: number | null
      /** 표지 위끝(화면 좌표) = 옮긴 뒤 보이는 영역 위끝. null이면 표지를 쓰지 않는다 */
      viewportTop: number | null
      /** 끝 상태에서 한 화면에 온전히 들어 있는 부분 */
      shows: { label: boolean; input: boolean; error: boolean }
    }

    /** 표지 스타일 중 확인하는 속성 */
    const MARKER_PROPERTIES = ['position', 'top', 'left', 'width', 'height', 'margin', 'visibility', 'pointer-events'] as const

    interface MarkerSnapshot {
      tag: string
      parentIsBody: boolean
      ariaHidden: string | null
      tabIndex: number
      style: Record<string, string>
      options: unknown
      /** 표지의 화면 좌표(문서 좌표 style.top·left - 문서 스크롤) */
      top: number
      left: number
    }

    it.each<ZoomCase>([
      {
        // Chromium 390x844 확대 2배(보이는 영역 0~422), 빈 가사라 문서 스크롤 범위 0: 레이블(377)~문구 아래끝(720.25)이 한 화면
        // 357px(65~422)에 들어가 문구 아래끝까지 298.25 → 299를 스크롤하지만 문서가 움직이지 않는다. 보이는 영역 위끝을
        // ceil(720.25 - 422) = 299로 옮긴다
        name: '아래로: 확대해 문서 스크롤 범위가 0이면 남은 만큼 보이는 영역을 내려 문구 아래끝까지 보인다',
        title: '제목',
        layoutHeight: 844,
        viewport: { offsetTop: 0, offsetLeft: 0, width: 195, height: 422 },
        scrollRoom: [0, 0],
        label: [377, 397],
        control: [405, 693],
        error: [701, 720.25],
        scrollTop: 299,
        viewportTop: 299,
        shows: { label: true, input: true, error: true },
      },
      {
        // 확대 2배, 빈 줄 40개 끝에 커서, 문서가 이미 맨 끝(칸에 포커스가 남아 포커스 스크롤이 없는 경우). 커서 줄(731~757)~문구
        // 아래끝(796.25)을 지킨다 → 374.25 → 375를 스크롤하지만 문서는 막혀 있다. 보이는 영역 위끝을 ceil(796.25 - 422) = 375로
        name: '아래로: 문서가 이미 맨 끝이면 보이는 영역만 내려 커서 줄·문구를 보인다(빈 줄 40개 끝에 커서)',
        title: '제목',
        lyrics: { value: '\n'.repeat(40), caret: 40 },
        layoutHeight: 844,
        viewport: { offsetTop: 0, offsetLeft: 0, width: 195, height: 422 },
        scrollRoom: [-726, 0],
        label: [-349, -329],
        control: [-321, 769],
        error: [777, 796.25],
        scrollTop: 375,
        viewportTop: 375,
        shows: { label: false, input: true, error: true },
      },
      {
        // 확대해 옆·아래로 옮겨 둔 보이는 영역(위끝 100, 왼끝 150): 문구 아래끝까지 388.2 → 389가 필요한데 문서는 120만 더 갈 수
        // 있다. 다시 재면 문구 아래끝이 790.2라 보이는 영역 위끝을 ceil(790.2 - 422) = 369로. 표지는 보이는 영역 가로 안에 둔다
        name: '아래로: 문서가 일부만 스크롤되면 다시 잰 위치로 나머지를 보이는 영역이 옮긴다(옆으로 옮겨 둔 보이는 영역의 가로 위치는 그대로)',
        title: '제목만 있음',
        layoutHeight: 844,
        viewport: { offsetTop: 100, offsetLeft: 150, width: 195, height: 422 },
        scrollRoom: [-50, 120],
        label: [600, 620],
        control: [628, 883],
        error: [891, 910.2],
        scrollTop: 389,
        viewportTop: 369,
        shows: { label: true, input: true, error: true },
      },
      {
        // 둘 다 비움, 확대해 아래로 옮겨 둔 보이는 영역(300~722), 문서는 맨 위: 제목 레이블(77)을 한 화면 위끝(308)에 맞추려면
        // -231인데 문서가 막혀 있다. 보이는 영역 위끝을 floor(77 - 8) = 69로 올리면 헤더(0~57)는 보이는 영역 위로 벗어난다
        name: '위로: 문서가 맨 위에 막혀 있으면 보이는 영역을 올려 제목 레이블 위끝을 보이는 영역 위끝 + 8px에 맞춘다',
        title: '',
        layoutHeight: 844,
        viewport: { offsetTop: 300, offsetLeft: 0, width: 195, height: 422 },
        scrollRoom: [0, 200],
        label: [77, 97],
        control: [105, 153],
        error: [161, 180.25],
        scrollTop: -231,
        viewportTop: 69,
        shows: { label: true, input: true, error: true },
      },
      {
        // 화면 키보드(보이는 영역 0~300, layout viewport 844)에서 문서가 맨 끝: 레이블(500)~문구 아래끝(653)이 한 화면 235px에
        // 들어간다 → 353을 스크롤하지만 막혀 있어 보이는 영역 위끝을 ceil(653 - 300) = 353으로
        name: '아래로: 화면 키보드로 보이는 영역이 줄었을 때 문서가 끝에 막혀 있으면 보이는 영역을 내린다',
        title: '제목만 있음',
        layoutHeight: 844,
        viewport: { offsetTop: 0, offsetLeft: 0, width: 390, height: 300 },
        scrollRoom: [-400, 0],
        label: [500, 520],
        control: [528, 626],
        error: [634, 653],
        scrollTop: 353,
        viewportTop: 353,
        shows: { label: true, input: true, error: true },
      },
      {
        // 확대해 아래로 옮겨 둔 보이는 영역(300~722), 빈 줄 40개 중 21번째 줄에 커서(132~158). 레이블~커서 줄 586px > 한 화면
        // 414px라 커서 줄부터 지킨다(문구도 멀다) → 132 - 308 = -176인데 문서는 100만 올라간다. 칸과 함께 100 내려온 커서 줄(232)에
        // 맞춰 보이는 영역 위끝을 floor(232 - 8) = 224로. 스크롤 전 위치(132)로 맞추면 124로 지나치게 올라간다
        name: '위로: 문서가 일부만 올라가면 칸과 함께 움직인 커서 줄 위치로 나머지를 보이는 영역이 옮긴다(레이블은 한 화면에 들지 않는다)',
        title: '제목',
        lyrics: { value: '\n'.repeat(40), caret: 20 },
        layoutHeight: 844,
        viewport: { offsetTop: 300, offsetLeft: 0, width: 195, height: 422 },
        scrollRoom: [-100, 0],
        label: [-428, -408],
        control: [-400, 690],
        error: [698, 717.25],
        scrollTop: -176,
        viewportTop: 224,
        shows: { label: false, input: true, error: false },
      },
      {
        // 둘 다 비움, 보이는 영역 300~722, 문서는 60만 더 올라갈 수 있다: 제목 레이블(17)을 308에 맞추려면 -291 → 문서가 60 올라
        // 레이블이 77로 내려온다. 다시 잰 레이블에 맞춰 보이는 영역 위끝을 floor(77 - 8) = 69로(스크롤 전 위치 17로 맞추면 9)
        name: '위로: 문서가 일부만 올라가면 다시 잰 레이블 위치로 나머지를 보이는 영역이 옮긴다(둘 다 비움)',
        title: '',
        layoutHeight: 844,
        viewport: { offsetTop: 300, offsetLeft: 0, width: 195, height: 422 },
        scrollRoom: [-60, 200],
        label: [17, 37],
        control: [45, 93],
        error: [101, 120.25],
        scrollTop: -291,
        viewportTop: 69,
        shows: { label: true, input: true, error: true },
      },
      {
        // 사용자가 확대·이동해 둔 보이는 영역 위끝이 소수 자리(298.5~720.5)이고 문구 아래끝(720.75)이 0.25px 밖: 문서 스크롤 1(바깥쪽
        // 반올림)은 막혀 있다. 보이는 영역 위끝을 ceil(720.75 - 422) = 299로 0.5px 옮긴다. 옮기지 않으면 문구 아래끝이 잘린 채
        // 남고, 다시 저장할 때마다 막힌 문서 스크롤을 또 부른다
        name: '아래로: 보이는 영역 위끝이 소수 자리면 1px 미만이라도 정수 자리로 옮겨 문구 아래끝까지 보인다',
        title: '제목',
        layoutHeight: 844,
        viewport: { offsetTop: 298.5, offsetLeft: 0, width: 195, height: 422 },
        scrollRoom: [0, 0],
        label: [377, 397],
        control: [405, 693],
        error: [701, 720.75],
        scrollTop: 1,
        viewportTop: 299,
        shows: { label: true, input: true, error: true },
      },
      {
        // 일반 경로: 보이는 영역이 layout viewport와 같으면(확대·화면 키보드 없음) 문서가 막혀도 옮길 곳이 없다. 표지 없음
        name: '일반 경로: 보이는 영역이 layout viewport와 같으면 문서가 끝에 막혀도 표지를 쓰지 않는다',
        title: '제목만 있음',
        layoutHeight: 844,
        viewport: { offsetTop: 0, offsetLeft: 0, width: 390, height: 844 },
        scrollRoom: [0, 0],
        label: [800, 820],
        control: [828, 900],
        error: [908, 927],
        scrollTop: 83,
        viewportTop: null,
        shows: { label: true, input: false, error: false },
      },
      {
        // visualViewport가 없는 브라우저도 일반 경로다(innerHeight 기준으로 스크롤만 한다)
        name: '일반 경로: visualViewport가 없으면 문서가 끝에 막혀도 표지를 쓰지 않는다',
        title: '제목만 있음',
        layoutHeight: 844,
        viewport: null,
        scrollRoom: [0, 0],
        label: [800, 820],
        control: [828, 900],
        error: [908, 927],
        scrollTop: 83,
        viewportTop: null,
        shows: { label: true, input: false, error: false },
      },
      {
        // 일반 경로 방어: 문서가 맨 위에 막혔는데 레이블(60)이 헤더 아래 여백(57~65)에 걸려 있어도 옮길 곳이 없다. 보이는 영역이
        // layout viewport와 같아 움직일 수 없으므로, 표지를 쓰면 남는 몫(52)이 막히지 않은 아래쪽으로 문서를 스크롤해 레이블이
        // 헤더 밑으로 들어간다. 표지 없음
        name: '일반 경로: 문서가 맨 위에 막혀 레이블이 헤더 아래 여백에 걸려 있어도 표지를 쓰지 않는다',
        title: '',
        layoutHeight: 844,
        viewport: { offsetTop: 0, offsetLeft: 0, width: 390, height: 844 },
        scrollRoom: [0, 300],
        label: [60, 80],
        control: [88, 136],
        error: [144, 163.25],
        scrollTop: -5,
        viewportTop: null,
        shows: { label: false, input: true, error: true },
      },
      {
        // 방어: 문서가 끝에 막혔는데 지킬 범위(1000~1343.25)가 layout viewport(0~844) 아래 밖이면 보이는 영역으로는 보일 수 없다.
        // 지킬 범위를 layout viewport 안으로 자르면 남는 것이 없어 표지를 붙이지 않는다. 자르지 않으면 표지를 ceil(1343.25 - 422) =
        // 922(layout viewport 밖)에 붙여 문서의 스크롤 범위를 늘린다
        name: '방어: 지킬 범위가 layout viewport 아래 밖이면 표지를 붙이지 않는다(문서 스크롤 범위를 늘리지 않는다)',
        title: '제목만 있음',
        layoutHeight: 844,
        viewport: { offsetTop: 0, offsetLeft: 0, width: 195, height: 422 },
        scrollRoom: [0, 0],
        label: [1000, 1020],
        control: [1028, 1316],
        error: [1324, 1343.25],
        scrollTop: 922,
        viewportTop: null,
        shows: { label: false, input: false, error: false },
      },
    ])('보이는 영역 옮기기: $name', async (c) => {
      seed([SONG_B])
      await openNewDirect()
      await type('곡 제목', c.title)
      if (c.lyrics) {
        await type('가사', c.lyrics.value)
        field('가사').setSelectionRange(c.lyrics.caret, c.lyrics.caret)
      }
      Object.assign(field('가사').style, {
        borderTopWidth: '0px',
        paddingTop: `${PADDING_TOP}px`,
        lineHeight: `${LINE_HEIGHT}px`,
      })
      const focused = c.title === '' ? '곡 제목' : '가사'
      const control = field(focused)
      vi.stubGlobal('innerHeight', c.layoutHeight)
      const viewport = c.viewport === null ? null : { ...c.viewport }
      if (viewport !== null) vi.stubGlobal('visualViewport', viewport)
      // 문서 스크롤: 지금 자리에서 scrollRoom 안에서만 움직인다(끝에 막힘)
      let pageScroll = 0
      placeInvalidField(control, c, () => pageScroll)
      layOutClientHeights(c.layoutHeight)
      const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation((...args: unknown[]) => {
        const top = (args[0] as ScrollToOptions).top ?? 0
        pageScroll = Math.min(Math.max(pageScroll + top, c.scrollRoom[0]), c.scrollRoom[1])
      })
      // 브라우저 흉내: 표지를 보이는 영역의 위끝(start)·아래끝(end)·가운데(center)·가까운 쪽(nearest)에 맞추도록 보이는 영역을 옮기되
      // layout viewport 안(0 ~ layout viewport 높이 - 보이는 영역 높이)에서만. 문서 스크롤로 넘기는 몫은 문서가 막혀 있어 없다
      const markers: MarkerSnapshot[] = []
      const scrollIntoView = vi
        .spyOn(Element.prototype, 'scrollIntoView')
        .mockImplementation(function scrollIntoView(this: Element, arg?: boolean | ScrollIntoViewOptions) {
          if (!(this instanceof HTMLElement) || viewport === null) throw new Error('보이는 영역이 없는데 불렀다')
          const style: Record<string, string> = {}
          for (const name of MARKER_PROPERTIES) style[name] = this.style.getPropertyValue(name)
          const top = parseFloat(this.style.top) - pageScroll
          const bottom = top + parseFloat(this.style.height)
          markers.push({
            tag: this.tagName,
            parentIsBody: this.parentElement === document.body,
            ariaHidden: this.getAttribute('aria-hidden'),
            tabIndex: this.tabIndex,
            style,
            options: arg,
            top,
            left: parseFloat(this.style.left),
          })
          const block = typeof arg === 'object' ? (arg.block ?? 'start') : arg === false ? 'end' : 'start'
          let next = viewport.offsetTop
          if (block === 'start') next = top
          else if (block === 'end') next = bottom - viewport.height
          else if (block === 'center') next = (top + bottom - viewport.height) / 2
          else if (top < viewport.offsetTop) next = top
          else if (bottom > viewport.offsetTop + viewport.height) next = bottom - viewport.height
          viewport.offsetTop = Math.min(Math.max(next, 0), c.layoutHeight - viewport.height)
        })
      const bodyChildren = watchBodyChildren()
      const bodyBefore = Array.from(document.body.children)
      const inputEvents: string[] = []
      const onInput = (event: Event) => inputEvents.push(event.type)
      document.addEventListener('input', onInput, true)
      document.addEventListener('beforeinput', onInput, true)
      const selectionBefore = [control.selectionStart, control.selectionEnd, control.selectionDirection]

      try {
        await save()

        expect(document.activeElement).toBe(control)
        expect(scrollBy.mock.calls).toEqual(c.scrollTop === null ? [] : [[{ top: c.scrollTop, behavior: 'instant' }]])
        const added = bodyChildren().filter((node) => node.nodeName !== 'TEXTAREA')
        if (c.viewportTop === null) {
          expect(scrollIntoView).not.toHaveBeenCalled()
          expect(added).toEqual([])
        } else {
          if (viewport === null || c.viewport === null) throw new Error('사례 오류')
          // 표지: body 끝의 div, 보이지 않고(visibility hidden) 누를 수 없으며(pointer-events none) 보조기기·포커스 순서에 없다.
          // 폭·높이 1px, 위끝은 보이는 영역 위끝이 갈 정수 자리. block start, 가로는 기본값(nearest), 즉시
          expect(markers).toHaveLength(1)
          const [marker] = markers
          expect({ ...marker, left: undefined }).toEqual({
            tag: 'DIV',
            parentIsBody: true,
            ariaHidden: 'true',
            tabIndex: -1,
            style: {
              position: 'absolute',
              top: `${c.viewportTop + pageScroll}px`,
              left: marker.style.left,
              width: '1px',
              height: '1px',
              margin: '0px',
              visibility: 'hidden',
              'pointer-events': 'none',
            },
            options: { block: 'start', behavior: 'instant' },
            top: c.viewportTop,
            left: undefined,
          })
          // 가로: 보이는 영역 안(가로 정렬로 옮기지 않는다). 세로: layout viewport 안(문서 스크롤 범위를 늘리지 않는다)
          expect(marker.left).toBeGreaterThanOrEqual(c.viewport.offsetLeft)
          expect(marker.left + 1).toBeLessThanOrEqual(c.viewport.offsetLeft + c.viewport.width)
          expect(marker.top).toBeGreaterThanOrEqual(0)
          expect(marker.top + 1).toBeLessThanOrEqual(c.layoutHeight)
          // 같은 처리기 안에서 지웠다
          expect(added).toHaveLength(1)
          expect(added[0].isConnected).toBe(false)
          expect(viewport.offsetTop).toBe(c.viewportTop)
          expect(viewport.offsetLeft).toBe(c.viewport.offsetLeft)
        }
        // 남는 것 없음: body 자식·포커스·선택 그대로, input 이벤트 없음
        expect(Array.from(document.body.children)).toEqual(bodyBefore)
        expect([control.selectionStart, control.selectionEnd, control.selectionDirection]).toEqual(selectionBefore)
        expect(inputEvents).toEqual([])
        // 끝 상태: 한 화면(헤더 아래끝과 보이는 영역 위끝 중 아래 + 8px ~ 보이는 영역 아래끝)에 온전히 든 부분
        const viewTop = Math.max(HEADER_SPAN[1], viewport?.offsetTop ?? 0) + 8
        const viewBottom = viewport === null ? c.layoutHeight : viewport.offsetTop + viewport.height
        const shown = (span: Span) => span[0] - pageScroll >= viewTop && span[1] - pageScroll <= viewBottom
        expect({ label: shown(c.label), input: shown(inputSpan(c)), error: shown(c.error) }).toEqual(c.shows)

        // 같은 상태에서 다시 저장: 이미 한 화면 안이면 아무것도 하지 않는다(헛도는 scrollBy·표지 없음)
        if (c.viewportTop !== null) {
          scrollBy.mockClear()
          scrollIntoView.mockClear()
          const viewportTop = viewport?.offsetTop
          await save()
          expect(document.activeElement).toBe(control)
          expect(scrollBy).not.toHaveBeenCalled()
          expect(scrollIntoView).not.toHaveBeenCalled()
          expect(viewport?.offsetTop).toBe(viewportTop)
        }
      } finally {
        document.removeEventListener('input', onInput, true)
        document.removeEventListener('beforeinput', onInput, true)
      }
    })

    // ── 칸 안 커서 드러내기(가사 칸이 안에서 넘칠 때) ──
    // field-sizing을 지원하지 않는 브라우저나 손잡이로 높이를 정한 칸은 안에서 스크롤한다. 칸에 포커스가 남아 있으면 focus()가 칸 안을
    // 스크롤하지 않아 커서 줄이 칸 안에서 잘린 채일 수 있으므로, 앱이 먼저 칸 안 스크롤(scrollTop)을 가장 적게 옮겨 커서 줄을 보이고
    // (칸 위아래 여백 12px까지 함께), 그 위치로 페이지 규칙을 적용한다. 칸의 scrollHeight·clientHeight·scrollTop을 흉내 낸다.
    // 칸(128~383, 내용 영역 높이 255px)에 빈 줄 40개(41줄, 칸 안 스크롤 좌표로 n번째 줄은 12 + (n-1)×26 ~ 12 + n×26)

    interface BoxCase {
      name: string
      /** 커서 앞 줄바꿈 수(커서 줄 = caret + 1번째 줄) */
      caret: number
      /** 칸 안 스크롤 처음 값 */
      scrollTop: number
      /** 칸 내용 영역 높이·전체 높이(넘치지 않으면 같다) */
      clientHeight: number
      scrollHeight: number
      control: Span
      error: Span
      /** 앱이 쓴 칸 안 스크롤 값. 비면 쓰지 않는다 */
      writes: number[]
      /** window.scrollBy의 top. null이면 스크롤하지 않는다 */
      pageScrollTop: number | null
    }

    it.each<BoxCase>([
      {
        // 끝 줄(1052~1078)이 칸 안 보이는 영역(0~255) 아래: 끝 줄 아래 여백까지(1090) 보이게 1090 - 255 = 835(최대). 커서 줄은
        // 화면 345~371이 되어 레이블~문구가 한 화면에 들어간다. 칸 안 스크롤을 쓰지 않으면 커서 줄을 1180~1206으로 보고 678을 스크롤한다
        name: '끝 줄에 커서, 칸 안 스크롤 0: 칸 안을 끝까지(835) 내리고 페이지는 움직이지 않는다',
        caret: 40,
        scrollTop: 0,
        clientHeight: 255,
        scrollHeight: 1090,
        control: [128, 383],
        error: [391, 410.2],
        writes: [835],
        pageScrollTop: null,
      },
      {
        // 첫 줄(12~38)이 보이는 영역(835~1090) 위: 첫 줄 위 여백까지(0) 보이게 0으로
        name: '첫 줄에 커서, 칸 안을 끝까지 내려 둠: 칸 안을 맨 위(0)로 올린다',
        caret: 0,
        scrollTop: 835,
        clientHeight: 255,
        scrollHeight: 1090,
        control: [128, 383],
        error: [391, 410.2],
        writes: [0],
        pageScrollTop: null,
      },
      {
        // 21번째 줄(532~558) 아래로 여백까지(570) → 570 - 255 = 315(가장 적게, 가운데로 옮기지 않는다)
        name: '가운데 줄에 커서: 커서 줄 아래 여백이 칸 아래끝에 닿을 만큼만 내린다',
        caret: 20,
        scrollTop: 0,
        clientHeight: 255,
        scrollHeight: 1090,
        control: [128, 383],
        error: [391, 410.2],
        writes: [315],
        pageScrollTop: null,
      },
      {
        // 10번째 줄(246~272)이 보이는 영역(7~262)에 걸쳐 아래 10px가 잘림: 여백까지(284) → 284 - 255 = 29
        name: '커서 줄 일부가 칸 아래에 잘려 있으면 여백까지 보이게 그만큼만 내린다',
        caret: 9,
        scrollTop: 7,
        clientHeight: 255,
        scrollHeight: 1090,
        control: [128, 383],
        error: [391, 410.2],
        writes: [29],
        pageScrollTop: null,
      },
      {
        // 경계: 10번째 줄 아래끝(272)이 보이는 영역 아래끝(17 + 255)과 같으면 다 보인다
        name: '경계: 커서 줄 아래끝이 칸 안 보이는 영역 아래끝과 같으면 칸 안을 옮기지 않는다',
        caret: 9,
        scrollTop: 17,
        clientHeight: 255,
        scrollHeight: 1090,
        control: [128, 383],
        error: [391, 410.2],
        writes: [],
        pageScrollTop: null,
      },
      {
        // 경계: 10번째 줄 위끝(246)이 보이는 영역 위끝과 같으면 다 보인다
        name: '경계: 커서 줄 위끝이 칸 안 보이는 영역 위끝과 같으면 칸 안을 옮기지 않는다',
        caret: 9,
        scrollTop: 246,
        clientHeight: 255,
        scrollHeight: 1090,
        control: [128, 383],
        error: [391, 410.2],
        writes: [],
        pageScrollTop: null,
      },
      {
        // 칸이 내용만큼 늘어난 경우(field-sizing content, 1090px): 넘치지 않으므로 칸 안을 건드리지 않는다. 커서 줄 1180~1206부터
        // 문구 아래끝(1245.2)까지 보이게 1245.2 - 568 = 677.2 → 678
        name: '칸이 내용만큼 늘어나 넘치지 않으면(field-sizing content) 칸 안 스크롤을 쓰지 않는다',
        caret: 40,
        scrollTop: 0,
        clientHeight: 1090,
        scrollHeight: 1090,
        control: [128, 1218],
        error: [1226, 1245.2],
        writes: [],
        pageScrollTop: 678,
      },
    ])('칸 안 커서: $name', async (c) => {
      seed([SONG_B])
      await openNewDirect()
      await type('곡 제목', '제목')
      await type('가사', '\n'.repeat(40))
      const lyrics = field('가사') as HTMLTextAreaElement
      lyrics.setSelectionRange(c.caret, c.caret)
      Object.assign(lyrics.style, {
        borderTopWidth: '0px',
        paddingTop: `${PADDING_TOP}px`,
        paddingBottom: `${PADDING_TOP}px`,
        lineHeight: `${LINE_HEIGHT}px`,
      })
      // 칸 안 스크롤: 0 ~ scrollHeight - clientHeight로 묶인다. 쓴 값을 모은다
      let boxScroll = c.scrollTop
      const writes: number[] = []
      Object.defineProperty(lyrics, 'scrollTop', {
        configurable: true,
        get: () => boxScroll,
        set: (value: number) => {
          writes.push(value)
          boxScroll = Math.min(Math.max(value, 0), c.scrollHeight - c.clientHeight)
        },
      })
      // 실제 칸의 scrollHeight만 준다(복제 칸은 0이라 줄바꿈 수 어림 경로)
      vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function scrollHeight(this: Element) {
        return this === lyrics ? c.scrollHeight : 0
      })
      layOutClientHeights(568, new Map([[lyrics, c.clientHeight]]))
      vi.stubGlobal('innerHeight', 568)
      placeInvalidField(lyrics, { label: [100, 120], control: c.control, error: c.error })
      const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})

      await save()

      expect(document.activeElement).toBe(lyrics)
      expect(writes).toEqual(c.writes)
      expect(scrollBy.mock.calls).toEqual(c.pageScrollTop === null ? [] : [[{ top: c.pageScrollTop, behavior: 'instant' }]])
      // 커서 줄이 칸 안 보이는 영역에 온전히 든다
      const lineTop = PADDING_TOP + c.caret * LINE_HEIGHT
      expect(lineTop).toBeGreaterThanOrEqual(boxScroll)
      expect(lineTop + LINE_HEIGHT).toBeLessThanOrEqual(boxScroll + c.clientHeight)

      // 같은 상태에서 다시 저장: 커서 줄이 이미 칸 안에 보이므로 칸 안 스크롤을 다시 쓰지 않는다
      writes.length = 0
      await save()
      expect(writes).toEqual([])
    })

    it('커서 줄이 폼 피드(U+000C)뿐이면 복제 칸은 그 줄을 높이 0으로 재지만(줄바꿈으로 끝나지 않는 마지막 줄), 커서 앞 줄바꿈 수 + 1줄보다 낮게 잡지 않는다', async () => {
      seed([SONG_B])
      await openNewDirect()
      await type('곡 제목', '제목')
      // 빈 줄 20개, 폼 피드만 있는 21번째 줄, 그 뒤 빈 줄 31개(52줄). 커서는 폼 피드 바로 뒤
      const value = '\n'.repeat(20) + '\u{C}' + '\n'.repeat(31)
      await type('가사', value)
      const lyrics = field('가사') as HTMLTextAreaElement
      lyrics.setSelectionRange(21, 21)
      Object.assign(lyrics.style, {
        borderTopWidth: '0px',
        paddingTop: `${PADDING_TOP}px`,
        lineHeight: `${LINE_HEIGHT}px`,
      })
      // 복제 칸: 줄마다 26px. 단 폼 피드만 있는 마지막 줄은 높이 0인 줄이 된다(Chromium 실측: 커서 줄이 1줄 짧게 잡혔다)
      const probes: string[] = []
      vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function scrollHeight(this: Element) {
        if (!(this instanceof HTMLTextAreaElement) || this.getAttribute('aria-hidden') !== 'true') return 0
        probes.push(this.value)
        const lines = this.value.split('\n')
        const last = lines[lines.length - 1]
        const zeroHeight = last !== '' && [...last].every((char) => char === '\u{C}')
        return (lines.length - (zeroHeight ? 1 : 0)) * LINE_HEIGHT
      })
      vi.stubGlobal('innerHeight', 568)
      placeInvalidField(lyrics, { label: [-8, 12], control: [20, 1396], error: [1404, 1423.3] })
      const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})

      await save()

      expect(probes).toEqual(['\n'.repeat(20) + '\u{C}'])
      // 커서 줄은 21번째 줄(20 + 12 + 20×26 = 552 ~ 578): 아래 10px가 보이는 영역(568) 밖이라 그만큼 스크롤한다(레이블~커서 줄
      // 586px는 한 화면 503px보다 크고, 문구는 멀다). 잰 값(20줄)을 그대로 쓰면 20번째 줄(526~552)로 보고 움직이지 않는다
      expect(scrollBy.mock.calls).toEqual([[{ top: 10, behavior: 'instant' }]])
    })
  })

  it('오류가 난 필드는 값을 채우면 오류가 사라지고, 일본어·이모지 입력은 저장된다', async () => {
    seed([SONG_B])
    await openNewDirect()
    await save()
    expect(scope().textContent).toContain('곡 제목을 입력해 주세요.')
    expect(scope().textContent).toContain('가사를 입력해 주세요.')

    await type('곡 제목', '夜に駆ける 🌙')
    expect(scope().textContent).not.toContain('곡 제목을 입력해 주세요.')
    expect(field('곡 제목').hasAttribute('aria-invalid')).toBe(false)
    expect(scope().textContent).toContain('가사를 입력해 주세요.')

    await type('가사', '沈むように🎤\n시즈무 요오니')
    expect(scope().textContent).not.toContain('가사를 입력해 주세요.')

    await save()
    const created = storedSongs().find((song) => song.title === '夜に駆ける 🌙')
    expect(created?.lyrics).toBe('沈むように🎤\n시즈무 요오니')
  })
})

// ---------------------------------------------------------------------------
// 저장
// ---------------------------------------------------------------------------

describe('저장', () => {
  it('QA 02 신규 등록: 원문 그대로(가수 없음, 00123·00541, 들여쓰기·빈 줄·일한 혼합) 저장하고 반환된 ID의 뷰어로 간다', async () => {
    seed([SONG_B])
    await openNewFromList()
    const lengthBefore = window.history.length
    await type('곡 제목', ' 夜に駆ける ')
    await type('TJ 번호', '00123')
    await type('금영(KY) 번호', '00541')
    await type('가사', NEW_LYRICS)
    const write = setItemSpy()

    await save()

    expect(write).toHaveBeenCalledTimes(1)
    const songs = storedSongs()
    expect(songs).toHaveLength(2)
    expect(songs[0]).toEqual(SONG_B)
    const created = songs[1]
    expect(created).toMatchObject({
      title: ' 夜に駆ける ',
      artist: '',
      tjNumber: '00123',
      kyNumber: '00541',
      lyrics: NEW_LYRICS,
      isFavorite: false,
    })
    expect(created.createdAt).toBe(created.updatedAt)
    // 반환된 ID의 뷰어. 폼 항목을 바꿔 쓰므로(히스토리 길이 그대로) 뒤로가기는 폼이 아니라 목록으로 간다
    expect(window.location.hash).toBe('#/song/' + encodeURIComponent(created.id))
    expect(window.history.state).toEqual({ idx: 1, fromList: true })
    expect(window.history.length).toBe(lengthBefore)
    expect(alerts()).toHaveLength(0)
  })

  it('첫 실행(저장값 없음)에서 신규 저장하면 샘플 두 곡과 함께 한 번에 기록한다', async () => {
    await openNewDirect()
    await type('곡 제목', '첫 곡')
    await type('가사', '첫 가사')
    const write = setItemSpy()

    await save()

    expect(write).toHaveBeenCalledTimes(1)
    const songs = storedSongs()
    expect(songs.map((song) => song.title)).toEqual(['종이달 산책', '파란 우산', '첫 곡'])
  })

  it('연속 제출(저장 연타·Enter 연타가 다시 그려지기 전에 들어와도)은 신규 1건', async () => {
    seed([SONG_B])
    await openNewDirect()
    await type('곡 제목', '한 번만')
    await type('가사', '한 번만 저장')
    const write = setItemSpy()
    const submit = button('저장')
    const form = scope().querySelector('form')
    if (!form) throw new Error('form 없음')

    // 한 작업 안에서 연달아(다시 그리기 전에) 들어온 제출
    await act(async () => {
      submit.click()
      submit.click()
      form.requestSubmit()
    })
    // 다시 그린 뒤에 들어온 제출(화면이 아직 남아 있는 경우)
    await save()
    await act(async () => {
      form.requestSubmit()
    })

    expect(write).toHaveBeenCalledTimes(1)
    expect(storedSongs().filter((song) => song.title === '한 번만')).toHaveLength(1)
  })

  it('수정: 가수·번호를 지우면 가수 ""·번호 속성 없음, 같은 ID·생성 시각·별 유지, 수정 시각 증가, 원래 뷰어로 돌아간다', async () => {
    seed([SONG_A, SONG_B])
    await openEditFromViewer('song-a')
    await type('가수', '')
    await type('TJ 번호', '')
    await type('금영(KY) 번호', '')
    const write = setItemSpy()

    await save()

    expect(write).toHaveBeenCalledTimes(1)
    const songs = storedSongs()
    expect(songs).toHaveLength(2)
    const edited = songs[0]
    expect(edited.id).toBe('song-a')
    expect(edited.artist).toBe('')
    expect('tjNumber' in edited).toBe(false)
    expect('kyNumber' in edited).toBe(false)
    expect(edited.createdAt).toBe(1000)
    expect(edited.isFavorite).toBe(true)
    expect(edited.updatedAt).toBeGreaterThan(2000)
    // 바꾸지 않은 제목·가사는 원문 그대로(앞뒤 공백·CRLF)
    expect(edited.title).toBe(SONG_A.title)
    expect(edited.lyrics).toBe(SONG_A.lyrics)
    expect(songs[1]).toEqual(SONG_B)

    // 뷰어에서 연 폼이므로 history.back()으로 원래 뷰어 항목에 돌아간다(뒤로가기로 폼에 다시 들어가지 않는다)
    await settle()
    expect(window.location.hash).toBe('#/song/song-a')
    expect(window.history.state).toEqual({ idx: 0, fromList: true })
  })

  // 키보드로 뷰어 '곡 수정'을 누른 Enter가 한 번 더 들어와(연타·자동 반복) 제목 입력에서 암묵적 제출이 되는 경우 등.
  // 쓰면 내용은 같은데 수정 시각만 바뀌어 목록 순서가 달라진다.
  // 같은 제출이 한 번 더 와도 결과가 같은 것은 바꾼 것 없는 분기와 라우터의 history.back 중복 방지 덕이기도 해서, 이 시험만으로는
  // 그 분기의 savingRef·disarm을 확인하지 못한다. 두 줄은 tests/appIntegration.test.tsx의 '이동 도착 전 값 변경' 시험이 고정한다
  it('수정: 바꾼 것이 없으면(바꿨다가 원래대로 되돌림 포함) 저장해도 쓰지 않고 원래 뷰어로 돌아간다. 이동 도착 전 같은 제출이 한 번 더 와도 쓰기 0회·이동 요청 1회', async () => {
    const before = seed([SONG_A, SONG_B])
    await openEditFromViewer('song-a')
    await type('곡 제목', '잠깐 바꿈')
    await type('곡 제목', '  유리별 ')
    // CRLF 원문 가사를 화면에 보이는 그대로(LF) 다시 입력: 화면상 같으므로 바뀐 것이 아니다
    await type('가사', 'ガラスの星\n가라스노 호시\n\n  들여쓴 줄  ')
    const write = setItemSpy()
    const back = vi.spyOn(window.history, 'back')

    await save()
    // 이동(history.back())이 도착하기 전에 다시 들어온 제출
    await act(async () => {
      scope().querySelector('form')?.requestSubmit()
    })

    expect(write).not.toHaveBeenCalled()
    expect(rawSongs()).toBe(before)
    expect(alerts()).toHaveLength(0)
    expect(openDialog()).toBeNull()
    expect(back).toHaveBeenCalledTimes(1)
    await settle()
    expect(window.location.hash).toBe('#/song/song-a')
    expect(window.history.state).toEqual({ idx: 0, fromList: true })
  })

  it('수정: 폼을 연 뒤 다른 곳(다른 탭)에서 제목이 바뀌었어도 곡이 있으면 바꾼 것 없는 저장은 쓰지 않고 원래 뷰어로 간다(다른 곳의 변경을 덮지 않는다)', async () => {
    seed([SONG_A, SONG_B])
    await openEditFromViewer('song-a')
    const otherTab = seed([{ ...SONG_A, title: '다른 탭에서 바꾼 제목', updatedAt: 3000 }, SONG_B])
    const write = setItemSpy()

    await save()

    expect(write).not.toHaveBeenCalled()
    expect(alerts()).toHaveLength(0)
    await settle()
    expect(window.location.hash).toBe('#/song/song-a')
    expect(rawSongs()).toBe(otherTab)
    expect(storedSongs()[0].title).toBe('다른 탭에서 바꾼 제목')
  })

  it('주소로 바로 연 수정 폼도 바꾼 것 없이 저장하면 쓰지 않고 현재 항목을 그 곡의 뷰어로 바꾼다', async () => {
    const before = seed([SONG_A])
    await openEditDirect('song-a')
    const lengthBefore = window.history.length
    const write = setItemSpy()

    await save()

    expect(write).not.toHaveBeenCalled()
    expect(rawSongs()).toBe(before)
    expect(window.location.hash).toBe('#/song/song-a')
    expect(window.history.length).toBe(lengthBefore)
  })

  it('주소로 바로 연 수정 폼의 저장은 현재 항목을 그 곡의 뷰어로 바꾼다', async () => {
    seed([SONG_A])
    await openEditDirect('song-a')
    const lengthBefore = window.history.length
    await type('곡 제목', '바뀐 제목')

    await save()

    expect(window.location.hash).toBe('#/song/song-a')
    expect(window.history.length).toBe(lengthBefore)
    expect(storedSongs()[0].title).toBe('바뀐 제목')
  })

  it('가사 외 필드만 고치면 CRLF가 든 가사 원문을 그대로 저장한다', async () => {
    const before = seed([SONG_A])
    await openEditDirect('song-a')
    await type('곡 제목', '유리별 (리마스터)')

    await save()

    const raw = rawSongs() ?? ''
    // JSON 문자열 안의 가사 이스케이프(\r\n 포함)가 저장 전과 같다
    const escapedLyrics = JSON.stringify(SONG_A.lyrics)
    expect(before).toContain(escapedLyrics)
    expect(raw).toContain(escapedLyrics)
    expect(storedSongs()[0]).toMatchObject({ title: '유리별 (리마스터)', lyrics: SONG_A.lyrics })
  })

  it('가사를 고쳤다가 화면상 원래대로 되돌리면 CRLF 원문을 그대로 저장한다', async () => {
    seed([SONG_A])
    await openEditDirect('song-a')
    await type('가사', 'ガラスの星\n가라스노 호시\n\n  들여쓴 줄  x')
    await type('가사', 'ガラスの星\n가라스노 호시\n\n  들여쓴 줄  ')
    await type('가수', 'Haru2')

    await save()

    expect(storedSongs()[0]).toMatchObject({ artist: 'Haru2', lyrics: SONG_A.lyrics })
  })

  it('폼을 연 뒤 다른 곳에서 바꾼 즐겨찾기를 수정 저장이 덮어쓰지 않는다', async () => {
    seed([SONG_A])
    await openEditDirect('song-a')
    const toggled = storage.toggleFavorite('song-a')
    expect(toggled.ok && toggled.value.isFavorite).toBe(false)
    await type('곡 제목', '별은 그대로')

    await save()

    expect(storedSongs()[0]).toMatchObject({ title: '별은 그대로', isFavorite: false })
  })

  it('수정 폼에서 다른 필드를 입력해도 CRLF 가사·줄바꿈 든 제목 입력의 커서가 그대로다(상태는 원문 그대로)', async () => {
    seed([{ ...SONG_A, title: '줄\r\n바꿈 제목' }])
    await openEditDirect('song-a')
    const lyrics = field('가사') as HTMLTextAreaElement
    const title = field('곡 제목') as HTMLInputElement
    expect(title.value).toBe('줄바꿈 제목')
    lyrics.setSelectionRange(3, 3)
    title.setSelectionRange(1, 1)

    await type('가수', 'Haru 2')
    await type('TJ 번호', '001234')

    expect(lyrics.selectionStart).toBe(3)
    expect(title.selectionStart).toBe(1)

    // 고치지 않은 제목(입력 요소는 줄바꿈을 지워 보여 준다)과 CRLF 가사는 원문 그대로 저장된다
    await save()
    expect(storedSongs()[0]).toMatchObject({
      title: '줄\r\n바꿈 제목',
      artist: 'Haru 2',
      tjNumber: '001234',
      lyrics: SONG_A.lyrics,
    })
  })
})

// ---------------------------------------------------------------------------
// 저장 실패
// ---------------------------------------------------------------------------

describe('저장 실패(QA 06·07)', () => {
  it('write-failed: 안내(role=alert)에 저장소 문구와 맥락, 입력·주소 유지, 원인 해제 후 재시도는 한 번만 반영', async () => {
    const before = seed([SONG_B])
    await openNewFromList()
    await type('곡 제목', '다시 시도할 곡')
    await type('가수', 'Haru')
    await type('TJ 번호', '00123')
    await type('가사', NEW_LYRICS)
    const lengthBefore = window.history.length
    const failing = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })

    await save()

    expect(failing).toHaveBeenCalledTimes(1)
    const shown = alerts()
    expect(shown).toHaveLength(1)
    expect(shown[0].textContent).toContain('저장하지 못했어요')
    expect(shown[0].textContent).toContain('저장 공간이 부족하거나 저장하지 못했어요.')
    expect(shown[0].textContent).toContain('입력한 내용은 화면에 그대로 있어요.')
    expect(screenValues()).toEqual({
      title: '다시 시도할 곡',
      artist: 'Haru',
      tjNumber: '00123',
      kyNumber: '',
      lyrics: NEW_LYRICS,
    })
    expect(window.location.hash).toBe('#/new')
    expect(window.history.length).toBe(lengthBefore)
    expect(rawSongs()).toBe(before)

    // 실패한 뒤에도 경고는 켜져 있다(작성 중인 내용이 남아 있으므로)
    const unload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(unload)
    expect(unload.defaultPrevented).toBe(true)

    failing.mockRestore()
    const write = setItemSpy()
    await save()

    expect(write).toHaveBeenCalledTimes(1)
    expect(storedSongs().filter((song) => song.title === '다시 시도할 곡')).toHaveLength(1)
    expect(alerts()).toHaveLength(0)
    expect(window.location.hash).toMatch(/^#\/song\//)
  })

  it('같은 실패가 반복되면 안내를 새로 그린다(보조기기가 다시 읽는다)', async () => {
    seed([SONG_B])
    await openNewDirect()
    await type('곡 제목', '반복 실패')
    await type('가사', '가사')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })

    await save()
    const first = alerts()
    await save()
    const second = alerts()

    expect(first).toHaveLength(1)
    expect(second).toHaveLength(1)
    expect(second[0]).not.toBe(first[0])
    expect(first[0].isConnected).toBe(false)
  })

  it('not-found: 열린 수정 폼의 곡이 지워졌으면 안내하고 새 곡을 만들지 않는다', async () => {
    seed([SONG_A, SONG_B])
    await openEditFromViewer('song-a')
    const deleted = storage.deleteSong('song-a')
    expect(deleted.ok).toBe(true)
    const afterDelete = rawSongs()
    await type('곡 제목', '사라진 곡 수정')
    const write = setItemSpy()

    await save()

    const shown = alerts()
    expect(shown).toHaveLength(1)
    expect(shown[0].textContent).toContain('곡을 찾을 수 없어요.')
    expect(shown[0].textContent).toContain('새 곡으로 저장하지 않았')
    expect(write).not.toHaveBeenCalled()
    expect(rawSongs()).toBe(afterDelete)
    expect(storedSongs().map((song) => song.id)).toEqual(['song-b'])
    expect(field('곡 제목').value).toBe('사라진 곡 수정')
    await settle()
    expect(window.location.hash).toBe('#/edit/song-a')
  })

  it.each([
    ['깨진 JSON', '{"initialized":tr'],
    ['정상 곡 + 공백 제목 곡', JSON.stringify({ initialized: true, songs: [SONG_B, { ...SONG_A, title: '  ' }] })],
  ])('corrupted: 폼을 연 뒤 저장값이 손상(%s)되면 안내하고 원문은 문자열 그대로', async (_kind, raw) => {
    seed([SONG_A, SONG_B])
    await openEditDirect('song-a')
    localStorage.setItem(SONGS_KEY, raw)
    await type('곡 제목', '손상 뒤 수정')
    const write = setItemSpy()

    await save()

    const shown = alerts()
    expect(shown).toHaveLength(1)
    expect(shown[0].textContent).toContain('저장된 곡 데이터가 손상돼 변경 내용을 저장하지 않았어요.')
    expect(write).not.toHaveBeenCalled()
    expect(rawSongs()).toBe(raw)
    expect(field('곡 제목').value).toBe('손상 뒤 수정')
    expect(window.location.hash).toBe('#/edit/song-a')
  })

  // 바꾼 것 없는 수정 저장은 곡이 저장소에 그대로 있을 때만 쓰지 않고 뷰어로 간다. 폼을 연 뒤 다른 곳에서 곡이 지워졌거나
  // 저장값이 손상·접근 불가가 됐으면 저장 경로로 보내 안내한다. 그냥 뷰어로 가면 폼에 남은 그 곡의 마지막 사본이 안내 없이 닫힌다
  it.each([
    {
      name: '(a) 저장값에서 그 곡이 삭제됨',
      change: () => seed([SONG_B]),
      blockRead: false,
      message: '곡을 찾을 수 없어요.',
      nextStep: '수정하던 곡이 다른 곳에서 삭제됐을 수 있어요. 새 곡으로 저장하지 않았고',
    },
    {
      name: '(b) 곡 키가 깨진 JSON',
      change: () => localStorage.setItem(SONGS_KEY, '{"initialized":tr'),
      blockRead: false,
      message: '저장된 곡 데이터가 손상돼 변경 내용을 저장하지 않았어요.',
      nextStep: '원본 데이터는 지우지 않고 그대로 보존하고 있어요.',
    },
    {
      name: '(c) 곡 키 읽기(getItem)가 예외',
      change: () => undefined,
      blockRead: true,
      message: '이 브라우저에서는 저장소를 사용할 수 없어요.',
      nextStep: '사생활 보호 모드이거나 사이트 데이터 저장이 차단돼 있는지 확인한 뒤 다시 저장해 주세요.',
    },
  ])('바꾼 것 없이 저장, 폼을 연 뒤 $name: 뷰어로 가지 않고 안내한다(주소·입력 그대로, 곡 키 쓰기 0회, 원문 그대로)', async (c) => {
    seed([SONG_A, SONG_B])
    await openEditFromViewer('song-a')
    const shownBefore = screenValues()
    c.change()
    const raw = rawSongs()
    const write = setItemSpy()
    const getItem = c.blockRead
      ? vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
          throw new DOMException('denied', 'SecurityError')
        })
      : null

    await save()

    const shown = alerts()
    expect(shown).toHaveLength(1)
    expect(shown[0].textContent).toContain('저장하지 못했어요')
    expect(shown[0].textContent).toContain(c.message)
    expect(shown[0].textContent).toContain(c.nextStep)
    expect(screenValues()).toEqual(shownBefore)
    expect(write.mock.calls.filter(([key]) => key === SONGS_KEY)).toHaveLength(0)
    expect(openDialog()).toBeNull()
    await settle()
    expect(window.location.hash).toBe('#/edit/song-a')
    getItem?.mockRestore()
    expect(rawSongs()).toBe(raw)
  })

  it('unavailable: 폼을 연 뒤 저장소 접근이 막히면 안내하고 입력은 그대로', async () => {
    seed([SONG_B])
    await openNewDirect()
    await type('곡 제목', '막힌 저장소')
    await type('가사', '가사')
    blockLocalStorage()

    await save()

    const shown = alerts()
    expect(shown).toHaveLength(1)
    expect(shown[0].textContent).toContain('이 브라우저에서는 저장소를 사용할 수 없어요.')
    expect(field('곡 제목').value).toBe('막힌 저장소')
    expect(window.location.hash).toBe('#/new')
  })
})

// ---------------------------------------------------------------------------
// 이탈 확인
// ---------------------------------------------------------------------------

describe('이탈 확인(앱 버튼)', () => {
  it('변경이 없으면 취소는 묻지 않고 떠난다: 주소로 바로 연 신규는 목록, 수정은 그 곡의 뷰어', async () => {
    await openNewDirect()
    await click(button('취소'))
    expect(openDialog()).toBeNull()
    expect(window.location.hash).toBe('#/')

    await act(async () => {
      root?.unmount()
    })
    root = null
    seed([SONG_A])
    await openEditDirect('song-a')
    await click(button('취소'))
    expect(openDialog()).toBeNull()
    expect(window.location.hash).toBe('#/song/song-a')
  })

  it('입력했다가 원래대로 되돌리면 묻지 않는다(CRLF 가사를 LF로 다시 입력한 경우 포함)', async () => {
    seed([SONG_A])
    await openEditFromViewer('song-a')
    await type('곡 제목', '잠깐 바꿈')
    await type('곡 제목', '  유리별 ')
    await type('가사', 'ガラスの星\n가라스노 호시\n\n  들여쓴 줄  ')
    const write = setItemSpy()

    const unload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(unload)
    expect(unload.defaultPrevented).toBe(false)

    await click(button('취소'))
    expect(openDialog()).toBeNull()
    await settle()
    expect(window.location.hash).toBe('#/song/song-a')
    expect(write).not.toHaveBeenCalled()
  })

  it('변경이 있으면 취소는 확인 대화상자를 연다: 머무르기는 입력·주소 그대로, 나가기는 저장 없이 목록으로', async () => {
    const before = seed([SONG_B])
    await openNewFromList()
    await type('곡 제목', '작성 중')
    await type('가사', '작성 중인 가사')
    const write = setItemSpy()

    await click(button('취소'))
    const dialog = openDialog()
    expect(dialog?.getAttribute('role')).toBe('alertdialog')
    expect(dialog?.textContent).toContain(LEAVE_MESSAGE)
    expect(document.activeElement).toBe(button('머무르기'))

    await click(button('머무르기'))
    expect(openDialog()).toBeNull()
    expect(screenValues()).toMatchObject({ title: '작성 중', lyrics: '작성 중인 가사' })
    expect(window.location.hash).toBe('#/new')
    expect(document.activeElement).toBe(button('취소'))

    await click(button('취소'))
    expect(openDialog()).not.toBeNull()
    await click(button('나가기'))
    expect(openDialog()).toBeNull()
    await settle()
    expect(window.location.hash).toBe('#/')
    expect(write).not.toHaveBeenCalled()
    expect(rawSongs()).toBe(before)
  })

  it('수정 폼에서 나가기를 고르면 저장 없이 원래 뷰어로 돌아간다', async () => {
    const before = seed([SONG_A])
    await openEditFromViewer('song-a')
    await type('가사', '전부 바꾼 가사')

    await click(button('취소'))
    await click(button('나가기'))
    await settle()

    expect(window.location.hash).toBe('#/song/song-a')
    expect(rawSongs()).toBe(before)
  })

  it('변경이 있는 동안만 새로고침·탭 닫기를 막고(beforeunload), 저장에 성공하면 더 묻지 않는다', async () => {
    seed([SONG_B])
    await openNewDirect()
    const clean = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(clean)
    expect(clean.defaultPrevented).toBe(false)

    await type('곡 제목', '저장할 곡')
    await type('가사', '저장할 가사')
    const dirty = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(dirty)
    expect(dirty.defaultPrevented).toBe(true)

    await save()
    const saved = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(saved)
    expect(saved.defaultPrevented).toBe(false)
    // 저장 뒤에는 취소를 눌러도 대화상자를 띄우지 않는다
    await click(button('취소'))
    expect(openDialog()).toBeNull()
  })
})
