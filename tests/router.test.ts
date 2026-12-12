/**
 * 라우터 테스트 (vitest + jsdom).
 * - 해시 만들기·해석은 순수 함수로 확인한다.
 * - 히스토리 동작(state·idx, back/replace 선택, 이탈 차단)은 jsdom의 history로 확인한다. jsdom의 history.go()는
 *   작업 두 번 뒤에 이동하고 popstate·hashchange를 함께 보내며, location.hash 대입은 state 없는 새 항목을 쌓는다
 *   (주소창에서 해시를 고친 것과 같은 모양).
 * - jsdom으로 확인할 수 없는 것(실제 뒤로가기 버튼·주소창 입력, Chrome의 사용자 활성화 규칙, bfcache,
 *   beforeunload 확인 창, <dialog> 표시·포커스)은 실제 Chromium 브라우저 확인으로 넘긴다.
 * - 라우터는 모듈 상태(확정 항목·차단)를 가지므로 히스토리 테스트마다 모듈을 새로 불러온다(vi.resetModules).
 *   jsdom의 세션 히스토리는 테스트 사이에 이어지므로 각 테스트는 표지 항목과 state 없는 목록 항목을 쌓고 시작한다.
 */
import { Fragment, act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LIST_HASH, NEW_HASH, editHash, parseHash, songHash } from '../src/router.ts'
import type { Route } from '../src/router.ts'

type RouterModule = typeof import('../src/router.ts')

describe('해시 만들기·해석', () => {
  it('목록·곡 추가 해시', () => {
    expect(LIST_HASH).toBe('#/')
    expect(NEW_HASH).toBe('#/new')
    expect(parseHash(LIST_HASH)).toEqual({ name: 'list' })
    expect(parseHash(NEW_HASH)).toEqual({ name: 'new' })
  })

  it("'/'·'#'·'%'·공백·한글이 든 ID는 경로 한 조각이 되도록 인코딩한다", () => {
    expect(songHash('a/b#c%d e')).toBe('#/song/a%2Fb%23c%25d%20e')
    expect(editHash('a/b#c%d e')).toBe('#/edit/a%2Fb%23c%25d%20e')
    expect(songHash('노래')).toBe('#/song/%EB%85%B8%EB%9E%98')
    expect(editHash('노래')).toBe('#/edit/%EB%85%B8%EB%9E%98')
  })

  it.each(['/', '#', '%', ' ', '한글 노래', 'a/b#c%d e?f&g=1', '%E0%A4%A', 'sample-blue-umbrella', '😀 ♪'])(
    'ID %j: 뷰어·수정 해시를 해석하면 같은 ID로 돌아온다',
    (id) => {
      expect(parseHash(songHash(id))).toEqual({ name: 'song', songId: id })
      expect(parseHash(editHash(id))).toEqual({ name: 'edit', songId: id })
    },
  )

  it('잘못 인코딩된 주소는 멈추지 않고 원문을 ID로 쓴다', () => {
    expect(parseHash('#/song/%E0%A4%A')).toEqual({ name: 'song', songId: '%E0%A4%A' })
    expect(parseHash('#/edit/%E0%A4%A')).toEqual({ name: 'edit', songId: '%E0%A4%A' })
    expect(parseHash('#/edit/%')).toEqual({ name: 'edit', songId: '%' })
  })

  it("ID가 빈 '#/song/'·'#/edit/'는 그 화면의 '곡을 찾을 수 없음'으로 이어지도록 빈 ID로 해석한다", () => {
    expect(parseHash('#/song/')).toEqual({ name: 'song', songId: '' })
    expect(parseHash('#/edit/')).toEqual({ name: 'edit', songId: '' })
  })

  it.each([
    '',
    '#',
    '#/',
    '#/unknown',
    '#/new/',
    '#/newx',
    '#/NEW',
    '#new',
    '#/edit',
    '#/song',
    '#/songs/a',
    '#/Edit/a',
  ])('알 수 없는 해시 %j는 목록', (hash) => {
    expect(parseHash(hash)).toEqual({ name: 'list' })
  })
})

describe('히스토리 이동', () => {
  let router: RouterModule
  let root: Root | null = null
  let container: HTMLElement | null = null
  /** useRoute가 렌더링한 경로(렌더링할 때마다 하나씩 쌓인다) */
  let renders: Route[] = []

  /** jsdom의 남은 작업(history.go 이동·되돌리기·이벤트)을 처리한다. React 갱신은 act로 감싼다 */
  async function settle(ticks = 12): Promise<void> {
    await act(async () => {
      for (let i = 0; i < ticks; i += 1) await new Promise<void>((resolve) => setImmediate(resolve))
    })
  }

  /** useRoute로 경로를 구독하는 컴포넌트. pass를 바꿔 다시 렌더링하면 그때의 스냅샷을 다시 읽는다 */
  function Probe(props: { pass: number }) {
    void props.pass
    renders.push(router.useRoute())
    return null
  }

  /** Probe를 마운트한다(앱의 App처럼 경로를 구독한다) */
  async function mount(): Promise<void> {
    const element = document.createElement('div')
    document.body.append(element)
    container = element
    const created = createRoot(element)
    root = created
    await act(async () => {
      created.render(createElement(Probe, { pass: 0 }))
    })
  }

  /** 경로 알림 없이 Probe를 강제로 다시 렌더링한다(부모가 다시 렌더링된 경우처럼) */
  async function rerender(pass: number): Promise<void> {
    const mounted = root
    if (!mounted) throw new Error('mount() 먼저')
    await act(async () => {
      mounted.render(createElement(Probe, { pass }))
    })
  }

  /** 앱 이동 함수·이벤트 발생을 act 안에서 실행한다 */
  async function run(action: () => void): Promise<void> {
    await act(async () => {
      action()
    })
  }

  /** 늘 막는(끌 수 있는) 차단을 걸고, 받은 proceed를 모은다 */
  function installBlocker(): { proceeds: (() => void)[]; setBlocking(value: boolean): void } {
    const proceeds: (() => void)[] = []
    let blocking = true
    router.setNavigationBlocker({
      shouldBlock: () => blocking,
      onBlocked: (proceed) => {
        proceeds.push(proceed)
      },
    })
    return {
      proceeds,
      setBlocking: (value) => {
        blocking = value
      },
    }
  }

  const lastRoute = (): Route | undefined => renders.at(-1)
  const snapshot = () => ({
    hash: window.location.hash,
    state: window.history.state as unknown,
    length: window.history.length,
  })

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    renders = []
    // 앱이 실수로 한 칸 더 뒤로 가면 표지 항목에 도착해 드러나게 하고, 그 뒤에 첫 로드처럼 state 없는 목록 항목을 쌓는다
    window.history.pushState({ sentinel: true }, '', '#/sentinel')
    window.history.pushState(null, '', LIST_HASH)
    vi.resetModules()
    router = await import('../src/router.ts')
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
    // 남은 이동 이벤트를 흘려보낸다(구독을 끊었으므로 다음 테스트의 모듈에 닿지 않는다)
    await settle()
    vi.unstubAllGlobals()
  })

  describe('첫 로드·앱 이동 함수', () => {
    it('state 없는 첫 항목에 순번 0을 붙이고 기존 state 필드는 유지한다', async () => {
      window.history.replaceState({ keep: 'yes' }, '', songHash('a'))
      await mount()
      expect(window.history.state).toEqual({ keep: 'yes', idx: 0 })
      expect(lastRoute()).toEqual({ name: 'song', songId: 'a' })
    })

    it('순번이 있는 항목(새로고침)에서 시작하면 그 순번과 표시를 이어 쓴다', async () => {
      window.history.replaceState({ idx: 7, fromList: true }, '', songHash('a'))
      await mount()
      expect(window.history.state).toEqual({ idx: 7, fromList: true })
      await run(() => router.openEditFromViewer('a'))
      expect(snapshot()).toMatchObject({ hash: editHash('a'), state: { idx: 8, fromViewer: true } })
    })

    it('openSongFromList·openEditFromViewer·openNewSong은 항목을 쌓고 fromList·fromViewer와 순번을 단다', async () => {
      await mount()
      const start = window.history.length

      await run(() => router.openSongFromList('a/b'))
      expect(snapshot()).toEqual({ hash: '#/song/a%2Fb', state: { idx: 1, fromList: true }, length: start + 1 })
      expect(lastRoute()).toEqual({ name: 'song', songId: 'a/b' })

      await run(() => router.openEditFromViewer('a/b'))
      expect(snapshot()).toEqual({ hash: '#/edit/a%2Fb', state: { idx: 2, fromViewer: true }, length: start + 2 })
      expect(lastRoute()).toEqual({ name: 'edit', songId: 'a/b' })

      window.history.go(-2)
      await settle()
      expect(lastRoute()).toEqual({ name: 'list' })

      await run(() => router.openNewSong())
      // 뒤쪽 항목은 버리고 목록 다음에 쌓는다
      expect(snapshot()).toEqual({ hash: NEW_HASH, state: { idx: 1, fromList: true }, length: start + 1 })
      expect(lastRoute()).toEqual({ name: 'new' })

      // 이미 그 주소면 같은 항목을 또 쌓지 않는다(연타)
      await run(() => router.openNewSong())
      expect(window.history.length).toBe(start + 1)
    })

    it('leaveForm(신규): 목록에서 열었으면 history.back()으로 목록 항목(순번 0)에 돌아간다', async () => {
      await mount()
      await run(() => router.openNewSong())
      await run(() => router.leaveForm({ name: 'new' }))
      await settle()
      expect(window.location.hash).toBe(LIST_HASH)
      expect(window.history.state).toEqual({ idx: 0 })
      expect(lastRoute()).toEqual({ name: 'list' })
    })

    it('leaveForm(신규): 주소로 바로 연 폼이면 현재 항목을 목록 주소로 바꾼다(히스토리 길이 그대로)', async () => {
      window.history.replaceState(null, '', NEW_HASH)
      await mount()
      const before = window.history.length
      await run(() => router.leaveForm({ name: 'new' }))
      expect(snapshot()).toEqual({ hash: LIST_HASH, state: { idx: 0 }, length: before })
      expect(lastRoute()).toEqual({ name: 'list' })
    })

    it('leaveForm(수정): 뷰어에서 열었으면 history.back()으로 원래 뷰어 항목에 돌아간다', async () => {
      await mount()
      await run(() => router.openSongFromList('a'))
      await run(() => router.openEditFromViewer('a'))
      await run(() => router.leaveForm({ name: 'edit', songId: 'a' }))
      await settle()
      expect(snapshot()).toMatchObject({ hash: songHash('a'), state: { idx: 1, fromList: true } })
      expect(lastRoute()).toEqual({ name: 'song', songId: 'a' })
    })

    it('leaveForm(수정): 주소로 바로 연 폼이면 현재 항목을 그 곡의 뷰어 주소로 바꾼다', async () => {
      window.history.replaceState(null, '', editHash('a'))
      await mount()
      const before = window.history.length
      await run(() => router.leaveForm({ name: 'edit', songId: 'a' }))
      expect(snapshot()).toEqual({ hash: songHash('a'), state: { idx: 0 }, length: before })
      expect(lastRoute()).toEqual({ name: 'song', songId: 'a' })
    })

    it('finishNewSave: 폼 항목을 새 곡 뷰어로 바꾸고(fromList 유지), 뒤로가면 폼이 아니라 목록으로 간다', async () => {
      await mount()
      await run(() => router.openNewSong())
      const before = window.history.length
      await run(() => router.finishNewSave('new-id'))
      expect(snapshot()).toEqual({ hash: songHash('new-id'), state: { idx: 1, fromList: true }, length: before })
      expect(lastRoute()).toEqual({ name: 'song', songId: 'new-id' })

      window.history.back()
      await settle()
      expect(snapshot()).toMatchObject({ hash: LIST_HASH, state: { idx: 0 } })
      expect(lastRoute()).toEqual({ name: 'list' })

      // 앞으로가기도 제출한 폼이 아니라 저장한 곡의 뷰어다
      window.history.forward()
      await settle()
      expect(lastRoute()).toEqual({ name: 'song', songId: 'new-id' })
    })

    it('finishNewSave: 주소로 바로 연 폼이면 fromList 없이 바꾸고, 그 뷰어의 목록 복귀는 replace다', async () => {
      window.history.replaceState(null, '', NEW_HASH)
      await mount()
      const before = window.history.length
      await run(() => router.finishNewSave('x'))
      expect(snapshot()).toEqual({ hash: songHash('x'), state: { idx: 0 }, length: before })
      await run(() => router.goBackToList())
      expect(snapshot()).toEqual({ hash: LIST_HASH, state: { idx: 0 }, length: before })
      expect(lastRoute()).toEqual({ name: 'list' })
    })

    it('finishEditSave: 뷰어에서 연 수정 폼이면 원래 뷰어 항목으로 돌아가고, 이어서 목록 복귀도 back이다', async () => {
      await mount()
      await run(() => router.openSongFromList('a'))
      await run(() => router.openEditFromViewer('a'))
      await run(() => router.finishEditSave('a'))
      await settle()
      expect(snapshot()).toMatchObject({ hash: songHash('a'), state: { idx: 1, fromList: true } })
      expect(lastRoute()).toEqual({ name: 'song', songId: 'a' })

      await run(() => router.goBackToList())
      await settle()
      expect(snapshot()).toMatchObject({ hash: LIST_HASH, state: { idx: 0 } })
    })

    it('finishEditSave: 주소로 바로 연 수정 폼이면 현재 항목을 뷰어 주소로 바꾼다', async () => {
      window.history.replaceState(null, '', editHash('a'))
      await mount()
      const before = window.history.length
      await run(() => router.finishEditSave('a'))
      expect(snapshot()).toEqual({ hash: songHash('a'), state: { idx: 0 }, length: before })
      expect(lastRoute()).toEqual({ name: 'song', songId: 'a' })
    })

    it('그 폼이 아닌 화면에서 부른 leaveForm·finishNewSave·finishEditSave는 아무것도 하지 않는다', async () => {
      await mount()
      await run(() => router.openSongFromList('a'))
      const before = snapshot()
      await run(() => {
        router.leaveForm({ name: 'new' })
        router.leaveForm({ name: 'edit', songId: 'a' })
        router.finishNewSave('x')
        router.finishEditSave('a')
      })
      await settle()
      expect(snapshot()).toEqual(before)

      // 다른 곡의 수정 폼에서 부른 finishEditSave도 무시한다
      await run(() => router.openEditFromViewer('a'))
      const onForm = snapshot()
      await run(() => router.finishEditSave('b'))
      await settle()
      expect(snapshot()).toEqual(onForm)
    })

    it('goBackToList: 목록에서 연 뷰어는 history.back()이고, 이동 전에 다시 눌러도 한 번만 부른다', async () => {
      await mount()
      await run(() => router.openSongFromList('a'))
      // jsdom은 이동 전에 쌓인 back() 두 번을 같은 항목으로 합치므로 호출 횟수로 확인한다
      const back = vi.spyOn(window.history, 'back')
      await run(() => {
        router.goBackToList()
        router.goBackToList()
      })
      expect(back).toHaveBeenCalledTimes(1)
      await settle()
      expect(snapshot()).toMatchObject({ hash: LIST_HASH, state: { idx: 0 } })
      expect(lastRoute()).toEqual({ name: 'list' })
      back.mockRestore()
    })

    it('goBackToList: 주소로 바로 연 뷰어는 현재 항목을 목록 주소로 바꾼다', async () => {
      window.history.replaceState(null, '', songHash('a'))
      await mount()
      const before = window.history.length
      await run(() => router.goBackToList())
      expect(snapshot()).toEqual({ hash: LIST_HASH, state: { idx: 0 }, length: before })
      expect(lastRoute()).toEqual({ name: 'list' })
    })
  })

  describe('이탈 차단(setNavigationBlocker)', () => {
    it('브라우저 뒤로가기를 막으면 구독자에게 알리지 않고 주소·state·길이를 되돌린 뒤 onBlocked를 한 번 부른다', async () => {
      await mount()
      await run(() => router.openNewSong())
      const before = snapshot()
      const { proceeds } = installBlocker()
      const renderCount = renders.length

      window.history.back()
      await settle()

      expect(proceeds).toHaveLength(1)
      expect(renders).toHaveLength(renderCount)
      expect(lastRoute()).toEqual({ name: 'new' })
      expect(snapshot()).toEqual(before)
    })

    it('되돌리는 동안 화면 경로는 확정 항목 그대로다(location.hash를 따르지 않는다)', async () => {
      await mount()
      await run(() => router.openNewSong())
      installBlocker()
      window.history.back()
      // 뒤로가기가 도착해 되돌리기를 시작한 순간까지만 진행한다
      for (let i = 0; i < 6 && window.location.hash !== LIST_HASH; i += 1) {
        await act(async () => {
          await new Promise<void>((resolve) => setImmediate(resolve))
        })
      }
      expect(window.location.hash).toBe(LIST_HASH)
      // 이 순간 다른 이유로 다시 렌더링돼도 폼 경로를 유지한다
      await rerender(1)
      expect(lastRoute()).toEqual({ name: 'new' })
      await settle()
      expect(window.location.hash).toBe(NEW_HASH)
      expect(lastRoute()).toEqual({ name: 'new' })
    })

    it('proceed()는 한 번만 차단을 건너뛰고 원래 가려던 곳으로 간다(두 번 불러도 한 번 이동)', async () => {
      await mount()
      await run(() => router.openNewSong())
      const { proceeds } = installBlocker()
      window.history.back()
      await settle()

      // jsdom은 이동 전에 쌓인 go() 두 번을 같은 항목으로 합치므로 호출 횟수로도 확인한다
      const go = vi.spyOn(window.history, 'go')
      await run(() => {
        proceeds[0]()
        proceeds[0]()
      })
      expect(go.mock.calls).toEqual([[-1]])
      go.mockRestore()
      await settle()
      // 두 번 이동했다면 표지 항목에 도착했을 것이다. 차단이 켜져 있어도 proceed 이동은 다시 막지 않는다
      expect(snapshot()).toMatchObject({ hash: LIST_HASH, state: { idx: 0 } })
      expect(lastRoute()).toEqual({ name: 'list' })
      expect(proceeds).toHaveLength(1)
    })

    it('막힌 채로 다시 뒤로가기해도 그때마다 되돌리고 알린다(주소·state·길이는 처음과 같다)', async () => {
      await mount()
      await run(() => router.openNewSong())
      const before = snapshot()
      const { proceeds } = installBlocker()

      window.history.back()
      await settle()
      window.history.back()
      await settle()

      expect(proceeds).toHaveLength(2)
      expect(snapshot()).toEqual(before)
      expect(lastRoute()).toEqual({ name: 'new' })
    })

    it('여러 칸 이동(history.go(-2))도 같은 거리만큼 되돌리고, proceed는 그 거리만큼 간다', async () => {
      await mount()
      await run(() => router.openSongFromList('a'))
      await run(() => router.openEditFromViewer('a'))
      const before = snapshot()
      const { proceeds } = installBlocker()

      window.history.go(-2)
      await settle()
      expect(proceeds).toHaveLength(1)
      expect(snapshot()).toEqual(before)
      expect(lastRoute()).toEqual({ name: 'edit', songId: 'a' })

      await run(() => proceeds[0]())
      await settle()
      expect(snapshot()).toMatchObject({ hash: LIST_HASH, state: { idx: 0 } })
      expect(lastRoute()).toEqual({ name: 'list' })
    })

    it('앞으로가기도 막고 되돌린다', async () => {
      await mount()
      await run(() => router.openSongFromList('a'))
      window.history.back()
      await settle()
      expect(lastRoute()).toEqual({ name: 'list' })
      const before = snapshot()
      const { proceeds } = installBlocker()

      window.history.forward()
      await settle()
      expect(proceeds).toHaveLength(1)
      expect(snapshot()).toEqual(before)
      expect(lastRoute()).toEqual({ name: 'list' })

      await run(() => proceeds[0]())
      await settle()
      expect(snapshot()).toMatchObject({ hash: songHash('a'), state: { idx: 1, fromList: true } })
      expect(lastRoute()).toEqual({ name: 'song', songId: 'a' })
    })

    it('주소창 해시 수정(순번 없는 새 항목)은 한 칸 뒤로 되돌리고, proceed하면 그 항목(폼 순번 + 1)으로 간다', async () => {
      await mount()
      await run(() => router.openNewSong())
      const before = snapshot()
      const { proceeds } = installBlocker()

      window.location.hash = songHash('b')
      await settle()
      expect(proceeds).toHaveLength(1)
      // 새로 생긴 항목은 앞으로가기 항목으로 남는다(pushState로 다시 쌓지 않으므로 그 밖에는 그대로)
      expect(snapshot()).toEqual({ ...before, length: before.length + 1 })
      expect(lastRoute()).toEqual({ name: 'new' })

      // 원래 항목(폼)으로 돌아왔는지: 앞으로가기하면 새 항목이 다시 막히고, 그대로 원래 항목에 남는다
      window.history.forward()
      await settle()
      expect(proceeds).toHaveLength(2)
      expect(snapshot()).toEqual({ ...before, length: before.length + 1 })

      await run(() => proceeds[1]())
      await settle()
      expect(snapshot()).toMatchObject({ hash: songHash('b'), state: { idx: 2 } })
      expect(lastRoute()).toEqual({ name: 'song', songId: 'b' })

      // 뒤로가기 한 번이면 폼 항목(순번 1)이다(같은 폼 항목이 두 개 생기지 않았다)
      installBlocker().setBlocking(false)
      window.history.back()
      await settle()
      expect(snapshot()).toMatchObject({ hash: NEW_HASH, state: { idx: 1, fromList: true } })
    })

    it('주소창으로 생긴 항목은 막아도 순번을 붙여 두어, 나중에 여러 칸을 건너 다시 와도 거리를 맞게 계산한다', async () => {
      await mount()
      await run(() => router.openSongFromList('a'))
      await run(() => router.openEditFromViewer('a'))
      const { proceeds, setBlocking } = installBlocker()

      // 수정 폼(순번 2)에서 주소를 고치면 막혀 폼으로 돌아오고, 새 항목은 앞으로가기 항목으로 남는다
      window.location.hash = '#/x'
      await settle()
      expect(proceeds).toHaveLength(1)
      expect(snapshot()).toMatchObject({ hash: editHash('a'), state: { idx: 2, fromViewer: true } })

      // 목록(순번 0)으로 두 칸 갔다가, 남은 그 항목까지 세 칸을 한 번에 건너온다(히스토리 목록에서 고른 경우)
      setBlocking(false)
      window.history.go(-2)
      await settle()
      expect(lastRoute()).toEqual({ name: 'list' })
      window.history.go(3)
      await settle()
      expect(snapshot()).toMatchObject({ hash: '#/x', state: { idx: 3 } })

      // 순번이 위치와 맞으므로, 여기서 막은 뒤로가기도 반대 방향이 아니라 정확히 한 칸 되돌린다
      setBlocking(true)
      window.history.back()
      await settle()
      expect(proceeds).toHaveLength(2)
      expect(snapshot()).toMatchObject({ hash: '#/x', state: { idx: 3 } })
    })

    it('되돌리는 중에 부른 앱 이동은 되돌리기가 끝난 뒤 확정 항목에 적용한다(다른 항목을 바꾸지 않는다)', async () => {
      await mount()
      await run(() => router.openNewSong())
      const blocker = installBlocker()
      window.history.back()
      for (let i = 0; i < 6 && window.location.hash !== LIST_HASH; i += 1) {
        await act(async () => {
          await new Promise<void>((resolve) => setImmediate(resolve))
        })
      }
      // 지금 브라우저는 목록 항목(순번 0)에 있다. 여기서 바로 replaceState하면 목록 항목이 바뀐다
      expect(window.location.hash).toBe(LIST_HASH)
      await run(() => router.finishNewSave('x'))
      await settle()
      expect(snapshot()).toMatchObject({ hash: songHash('x'), state: { idx: 1, fromList: true } })
      expect(lastRoute()).toEqual({ name: 'song', songId: 'x' })

      blocker.setBlocking(false)
      window.history.back()
      await settle()
      expect(snapshot()).toMatchObject({ hash: LIST_HASH, state: { idx: 0 } })
    })

    it('앱이 부른 뒤로가기(leaveForm·finishEditSave)는 차단을 묻지 않는다', async () => {
      await mount()
      await run(() => router.openNewSong())
      const { proceeds } = installBlocker()
      await run(() => router.leaveForm({ name: 'new' }))
      await settle()
      expect(proceeds).toHaveLength(0)
      expect(lastRoute()).toEqual({ name: 'list' })

      await run(() => router.openSongFromList('a'))
      await run(() => router.openEditFromViewer('a'))
      await run(() => router.finishEditSave('a'))
      await settle()
      expect(proceeds).toHaveLength(0)
      expect(lastRoute()).toEqual({ name: 'song', songId: 'a' })
    })

    it('shouldBlock이 false이거나 차단을 해제하면 브라우저 이동을 그대로 받아들인다', async () => {
      await mount()
      await run(() => router.openNewSong())
      const { proceeds, setBlocking } = installBlocker()
      setBlocking(false)

      window.history.back()
      await settle()
      expect(lastRoute()).toEqual({ name: 'list' })
      window.history.forward()
      await settle()
      expect(lastRoute()).toEqual({ name: 'new' })

      setBlocking(true)
      router.setNavigationBlocker(null)
      window.history.back()
      await settle()
      expect(lastRoute()).toEqual({ name: 'list' })
      expect(proceeds).toHaveLength(0)
    })

    it('막은 뒤 다른 이동(저장 후 이동)이 확정되면 오래된 proceed는 아무것도 하지 않는다', async () => {
      await mount()
      await run(() => router.openNewSong())
      const { proceeds, setBlocking } = installBlocker()
      window.history.back()
      await settle()
      expect(proceeds).toHaveLength(1)

      setBlocking(false)
      await run(() => router.finishNewSave('x'))
      const afterSave = snapshot()
      await run(() => proceeds[0]())
      await settle()
      expect(snapshot()).toEqual(afterSave)
      expect(lastRoute()).toEqual({ name: 'song', songId: 'x' })
    })

    it('현재 항목이 같은 해시의 state 없는 항목으로 바뀌면(같은 주소 다시 열기) 이동으로 보지 않고 표시만 다시 붙인다', async () => {
      await mount()
      await run(() => router.openNewSong())
      const { proceeds } = installBlocker()
      const renderCount = renders.length

      window.history.replaceState(null, '')
      await run(() => window.dispatchEvent(new PopStateEvent('popstate', { state: null })))
      await settle()

      expect(window.history.state).toEqual({ idx: 1, fromList: true })
      expect(window.location.hash).toBe(NEW_HASH)
      expect(proceeds).toHaveLength(0)
      expect(renders).toHaveLength(renderCount)
    })
  })

  describe('되돌리는 중 다른 항목에 도착: 막는 동안은 다시 막고, 돌아오지 못하면 멈춘다', () => {
    // 막은 이동을 되돌리는 history.go()가 끝나기 전에 사용자의 다음 이동이 다른 항목에 도착하는 경우(주 스레드가 바쁜 동안
    // 두 번 누른 뒤로가기, 순번이 겹친 기록에서 되돌리기가 다른 항목에 닿은 경우). 폼이 막는 동안은 확정 항목을 바꾸지 않는다.
    // 헤드리스 Chromium 실측(큰 가사 입력을 처리하는 동안 툴바 뒤로 두 번)에서는 첫 되돌리기 go(+1)가 도착을 만들지 않고
    // 둘째 뒤로가기만 도착했다. jsdom은 이 경쟁을 만들지 못하므로 라우터의 첫 go를 삼켜(spyGo(true)) 그 순서를 흉내 낸다.

    /** src/router.ts의 MAX_REBLOCKS(한 차단에서 다시 막는 한도). 넘으면 멈춘다 */
    const REBLOCK_LIMIT = 6

    afterEach(() => {
      vi.restoreAllMocks()
    })

    /** history.go 호출을 기록한다. dropFirst면 첫 호출 하나를 삼킨다(그 되돌리기가 도착을 만들지 못한 경우) */
    function spyGo(dropFirst: boolean) {
      const go = vi.spyOn(window.history, 'go')
      if (dropFirst) go.mockImplementationOnce(() => {})
      return go
    }

    /** 목록(0) → 뷰어(1) → 수정 폼(2)을 쌓는다 */
    async function openEditFromList(): Promise<void> {
      await run(() => router.openSongFromList('a'))
      await run(() => router.openEditFromViewer('a'))
    }

    /**
     * 순번이 위치와 어긋난 기록을 직접 쌓고 '#/new'(순번 2) 항목을 받아들인 상태로 만든다(막지 않는 동안의 이동).
     * 목록(0) 다음 위치에 '#/new'(순번 2), 그다음 두 항목은 인수로 받는다.
     */
    async function acceptMisnumberedForm(next: { hash: string; idx: number }[]): Promise<void> {
      window.history.pushState({ idx: 2, fromList: true }, '', NEW_HASH)
      for (const entry of next) window.history.pushState({ idx: entry.idx }, '', entry.hash)
      window.history.go(-next.length)
      await settle()
      expect(lastRoute()).toEqual({ name: 'new' })
      expect(snapshot()).toMatchObject({ hash: NEW_HASH, state: { idx: 2, fromList: true } })
    }

    /** 첫 차단 go(+1) 뒤 다시 막을 때마다 반대 방향으로 한 칸씩 되돌리는 호출 목록 */
    const pingPongCalls = Array.from({ length: 1 + REBLOCK_LIMIT }, (_, i) => [i % 2 === 0 ? 1 : -1])

    it('막는 동안 되돌리기보다 먼저 둘째 뒤로가기가 다른 항목에 도착하면 다시 막는다: 확정 항목·화면 그대로, 다시 묻고, 주소는 폼 항목으로 돌아온다', async () => {
      await mount()
      await openEditFromList()
      const before = snapshot()
      const { proceeds } = installBlocker()
      const renderCount = renders.length
      const go = spyGo(true)

      window.history.back()
      await settle()
      // 뷰어(순번 1) 도착을 막았지만 되돌리기(go(+1))는 도착하지 않았다
      expect(proceeds).toHaveLength(1)
      expect(snapshot()).toMatchObject({ hash: songHash('a'), state: { idx: 1, fromList: true } })

      window.history.back()
      await settle()
      // 목록(순번 0) 도착도 받아들이지 않고 두 칸 되돌린 뒤 다시 묻는다
      expect(proceeds).toHaveLength(2)
      expect(renders).toHaveLength(renderCount)
      expect(lastRoute()).toEqual({ name: 'edit', songId: 'a' })
      expect(snapshot()).toEqual(before)
      expect(go.mock.calls).toEqual([[1], [2]])
    })

    it('다시 막은 뒤 받은 proceed는 가장 최근 도착 항목(두 칸 뒤 목록)으로 가고, 그 뒤에 먼저 받은 proceed를 불러도 아무것도 하지 않는다', async () => {
      await mount()
      await openEditFromList()
      const { proceeds } = installBlocker()
      const go = spyGo(true)
      window.history.back()
      await settle()
      window.history.back()
      await settle()
      expect(proceeds).toHaveLength(2)

      await run(() => proceeds[1]())
      await settle()
      expect(snapshot()).toMatchObject({ hash: LIST_HASH, state: { idx: 0 } })
      expect(lastRoute()).toEqual({ name: 'list' })

      await run(() => proceeds[0]())
      await settle()
      expect(go.mock.calls).toEqual([[1], [2], [-2]])
      expect(lastRoute()).toEqual({ name: 'list' })
      expect(proceeds).toHaveLength(2)
    })

    it('jsdom 순서(둘째 이동이 먼저 처리되고 첫 되돌리기가 뒤에 도착)에서도 확정 항목·화면 그대로이고 주소는 폼 항목으로 돌아온다', async () => {
      // 라우터보다 먼저 등록한 popstate 리스너가 첫 도착에서 뒤로가기를 한 번 더 보낸다(라우터가 되돌리기 go를 부르기 전에
      // 사용자의 둘째 뒤로가기가 쌓인 것). jsdom은 첫 되돌리기 go(+1)를 둘째 도착 위치에서 계산해 폼 항목에 도착시킨다
      let armed = false
      const pressBackAgain = () => {
        if (!armed) return
        armed = false
        window.history.back()
      }
      window.addEventListener('popstate', pressBackAgain)
      try {
        await mount()
        await openEditFromList()
        const before = snapshot()
        const { proceeds } = installBlocker()
        const renderCount = renders.length
        const go = spyGo(false)

        armed = true
        window.history.back()
        await settle()
        expect(proceeds).toHaveLength(2)
        expect(renders).toHaveLength(renderCount)
        expect(lastRoute()).toEqual({ name: 'edit', songId: 'a' })
        expect(snapshot()).toEqual(before)
        expect(go.mock.calls).toEqual([[1], [2]])
      } finally {
        window.removeEventListener('popstate', pressBackAgain)
      }
    })

    it("되돌리는 중이라도 막지 않게 됐으면('나가기'·저장 뒤) 다른 항목 도착을 그대로 받아들인다", async () => {
      await mount()
      await openEditFromList()
      const { proceeds, setBlocking } = installBlocker()
      const go = spyGo(true)
      window.history.back()
      await settle()
      expect(proceeds).toHaveLength(1)
      setBlocking(false)

      window.history.back()
      await settle()
      expect(go.mock.calls).toEqual([[1]])
      expect(proceeds).toHaveLength(1)
      expect(lastRoute()).toEqual({ name: 'list' })
      expect(snapshot()).toMatchObject({ hash: LIST_HASH, state: { idx: 0 } })
    })

    it('막지 않게 된 뒤 다른 항목 도착을 받아들이면 되돌리는 동안 미룬 앱 이동은 버린다: 나중에 다른 되돌리기가 끝날 때 뒤늦게 실행되지 않는다', async () => {
      await mount()
      await openEditFromList()
      const { proceeds, setBlocking } = installBlocker()
      const go = spyGo(true)
      window.history.back()
      await settle()
      expect(proceeds).toHaveLength(1)
      // 되돌리는 중에 부른 앱 이동은 되돌리기가 끝날 때까지 미룬다
      await run(() => router.openSongFromList('r'))
      expect(lastRoute()).toEqual({ name: 'edit', songId: 'a' })

      setBlocking(false)
      window.history.back()
      await settle()
      expect(lastRoute()).toEqual({ name: 'list' })

      // 다시 막는 동안 다음 이동을 막고 그 되돌리기가 확정 항목(목록)에 닿아 끝나도, 미룬 이동(곡 r 열기)은 하지 않는다
      setBlocking(true)
      window.history.forward()
      await settle()
      expect(go.mock.calls).toEqual([[1], [-1]])
      expect(proceeds).toHaveLength(2)
      expect(lastRoute()).toEqual({ name: 'list' })
      expect(snapshot()).toMatchObject({ hash: LIST_HASH, state: { idx: 0 } })
    })

    it('다시 막아도 되돌리는 중에 미룬 앱 이동은 버리지 않고, 확정 항목에 돌아온 뒤 실행한다', async () => {
      await mount()
      await openEditFromList()
      installBlocker()
      spyGo(true)
      window.history.back()
      await settle()
      // 되돌리는 중(브라우저는 뷰어 항목)에 부른 앱 이동(수정 저장 뒤 뷰어로)은 되돌리기가 끝날 때까지 미룬다
      await run(() => router.finishEditSave('a'))
      expect(lastRoute()).toEqual({ name: 'edit', songId: 'a' })

      window.history.back()
      await settle()
      // 수정 폼 항목에 돌아온 뒤 미룬 이동이 실행돼 원래 뷰어 항목(순번 1)으로 돌아간다
      expect(lastRoute()).toEqual({ name: 'song', songId: 'a' })
      expect(snapshot()).toMatchObject({ hash: songHash('a'), state: { idx: 1, fromList: true } })
    })

    it('되돌리는 중 같은 순번·다른 주소 항목에 도착하면(순번이 겹친 기록) 그 항목을 고쳐 쓰지 않고 멈춘다: 확정 항목·화면 그대로, 다시 묻는다', async () => {
      await mount()
      // '#/new'(순번 2) 다음에 곡 x(순번 1), 곡 z(순번 2). x를 막고 go(+1)로 되돌리면 순번이 어긋나 z에 닿는다
      await acceptMisnumberedForm([
        { hash: songHash('x'), idx: 1 },
        { hash: songHash('z'), idx: 2 },
      ])
      const { proceeds } = installBlocker()
      const renderCount = renders.length
      const go = spyGo(false)

      window.history.forward()
      await settle()
      expect(proceeds).toHaveLength(2)
      expect(renders).toHaveLength(renderCount)
      expect(lastRoute()).toEqual({ name: 'new' })
      // 곡 z 항목의 주소·state는 그대로다(폼 주소로 덮어쓰지 않는다)
      expect(snapshot()).toMatchObject({ hash: songHash('z'), state: { idx: 2 } })
      expect(go.mock.calls).toEqual([[1]])

      // 더 기다려도 기록을 움직이지 않는다
      await settle()
      expect(go.mock.calls).toEqual([[1]])
      expect(snapshot()).toMatchObject({ hash: songHash('z'), state: { idx: 2 } })
    })

    it(`다시 막아도 두 항목을 오가며 확정 항목에 돌아오지 못하면 ${REBLOCK_LIMIT}번에서 멈춘다: go 호출이 더 늘지 않고, 같은 도착의 짝 이벤트(hashchange)에는 다시 묻지 않으며, 새 도착(popstate)에는 기록을 움직이지 않고 다시 묻는다`, async () => {
      await mount()
      // '#/new'(순번 2) 다음에 곡 x(순번 1), 곡 y(순번 3): x에서 되돌리면 y, y에서 되돌리면 x에 닿는다
      await acceptMisnumberedForm([
        { hash: songHash('x'), idx: 1 },
        { hash: songHash('y'), idx: 3 },
      ])
      const { proceeds } = installBlocker()
      const renderCount = renders.length
      const go = spyGo(false)

      window.history.forward()
      await settle(80)
      // 첫 차단 한 번 + 다시 막기 한도만큼 되돌린 뒤 멈췄다(첫 차단·다시 막기·멈춤마다 한 번씩 알린다)
      expect(renders).toHaveLength(renderCount)
      expect(lastRoute()).toEqual({ name: 'new' })
      expect(proceeds).toHaveLength(1 + REBLOCK_LIMIT + 1)
      expect(snapshot()).toMatchObject({ hash: songHash('y'), state: { idx: 3 } })
      expect(go.mock.calls).toEqual(pingPongCalls)

      // 더 기다려도 기록을 움직이지 않고, 같은 도착의 짝 이벤트가 다시 와도 묻지 않는다. 실제 브라우저는 기록 항목에
      // 도착할 때마다 popstate를 한 번만 보내고 hashchange는 조각이 바뀐 경우에만 그 뒤에 따로 보내므로(HTML 표준, 헤드리스
      // Chromium 실측) 같은 도착의 짝 이벤트는 hashchange뿐이다
      await settle(40)
      await run(() => window.dispatchEvent(new HashChangeEvent('hashchange')))
      expect(go.mock.calls).toEqual(pingPongCalls)
      expect(proceeds).toHaveLength(1 + REBLOCK_LIMIT + 1)
      expect(renders).toHaveLength(renderCount)

      // popstate는 위치가 같아도 새 도착이다(해시·순번이 같은 다른 항목일 수 있다): 기록은 움직이지 않은 채 다시 묻는다
      await run(() => window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state as unknown })))
      await settle()
      expect(go.mock.calls).toEqual(pingPongCalls)
      expect(proceeds).toHaveLength(1 + REBLOCK_LIMIT + 2)
      expect(renders).toHaveLength(renderCount)
      expect(snapshot()).toMatchObject({ hash: songHash('y'), state: { idx: 3 } })
    })

    it('멈춤은 확정 항목에 돌아오면 묻지 않고 풀리고, 그 뒤 이동은 새 차단으로 다시 막은 횟수를 처음부터 센다', async () => {
      await mount()
      await acceptMisnumberedForm([
        { hash: songHash('x'), idx: 1 },
        { hash: songHash('y'), idx: 3 },
      ])
      const { proceeds } = installBlocker()
      const renderCount = renders.length
      const go = spyGo(false)
      window.history.forward()
      await settle(80)
      expect(proceeds).toHaveLength(1 + REBLOCK_LIMIT + 1)

      // 기록 목록 등으로 확정 항목('#/new', 두 칸 앞)에 돌아온다
      window.history.go(-2)
      await settle()
      expect(proceeds).toHaveLength(1 + REBLOCK_LIMIT + 1)
      expect(snapshot()).toMatchObject({ hash: NEW_HASH, state: { idx: 2, fromList: true } })
      expect(renders).toHaveLength(renderCount)

      // 다음 앞으로가기는 새 차단이다: 다시 되돌리고 한도까지 다시 막은 뒤 다시 멈춘다
      const callsBefore = go.mock.calls.length
      window.history.forward()
      await settle(80)
      expect(go.mock.calls.slice(callsBefore)).toEqual(pingPongCalls)
      expect(proceeds).toHaveLength(2 * (1 + REBLOCK_LIMIT + 1))
      expect(renders).toHaveLength(renderCount)
    })

    it("멈춤 중 받은 proceed('나가기')는 그때 브라우저가 가리키는 항목을 기록 이동 없이 받아들인다(두 번 불러도 화면은 한 번 바뀐다)", async () => {
      await mount()
      await acceptMisnumberedForm([
        { hash: songHash('x'), idx: 1 },
        { hash: songHash('z'), idx: 2 },
      ])
      const { proceeds } = installBlocker()
      const go = spyGo(false)
      window.history.forward()
      await settle()
      expect(proceeds).toHaveLength(2)
      const renderCount = renders.length

      await run(() => {
        proceeds[1]()
        proceeds[1]()
      })
      await settle()
      expect(lastRoute()).toEqual({ name: 'song', songId: 'z' })
      expect(renders).toHaveLength(renderCount + 1)
      expect(snapshot()).toMatchObject({ hash: songHash('z'), state: { idx: 2 } })
      expect(go.mock.calls).toEqual([[1]])
    })

    it("멈춤이 풀린 뒤(확정 항목에 돌아옴) 받은 proceed('나가기')는 멈출 때 도착했던 항목도, 확정 항목도 받아들이지 않고 앱의 '취소'처럼 폼을 떠난다: 목록에서 연 신규 폼이면 history.back()으로 목록에 간다", async () => {
      await mount()
      await acceptMisnumberedForm([
        { hash: songHash('x'), idx: 1 },
        { hash: songHash('z'), idx: 2 },
      ])
      const { proceeds, setBlocking } = installBlocker()
      const go = spyGo(false)
      window.history.forward()
      await settle()
      expect(proceeds).toHaveLength(2)
      expect(snapshot()).toMatchObject({ hash: songHash('z'), state: { idx: 2 } })
      const renderCount = renders.length

      // 대화상자가 열린 채 기록 목록 등으로 확정 항목('#/new', 두 칸 앞)에 돌아온다: 멈춤이 풀린다(묻지 않는다)
      window.history.go(-2)
      await settle()
      expect(proceeds).toHaveLength(2)

      // 열려 있던 대화상자에서 '나가기'. useLeaveGuard는 이탈 확인을 끈 뒤 proceed를 부른다(setBlocking(false)로 흉내 낸다).
      // 확정 항목을 다시 받아들이면 해시·순번이 그대로라 폼이 초안과 함께 남고 이탈 확인만 꺼진다(10b 이전 동작). 그래서
      // 폼을 떠난다. 이 기록에서 바로 앞 항목은 목록(순번 0)이라 두 칸 거리로 보이지만, 이탈 확인을 껐으므로 받아들인다
      setBlocking(false)
      await run(() => proceeds[1]())
      await settle()
      expect(lastRoute()).toEqual({ name: 'list' })
      expect(renders).toHaveLength(renderCount + 1)
      expect(snapshot()).toMatchObject({ hash: LIST_HASH, state: { idx: 0 } })
      expect(go.mock.calls).toEqual([[1], [-2]])
    })

    it('멈춤 중 막는 동안 다른 항목에 도착하면 기록은 움직이지 않고 다시 묻는다. 그때 받은 proceed는 그 항목을 받아들인다', async () => {
      await mount()
      await acceptMisnumberedForm([
        { hash: songHash('x'), idx: 1 },
        { hash: songHash('z'), idx: 2 },
      ])
      const { proceeds } = installBlocker()
      const go = spyGo(false)
      window.history.forward()
      await settle()
      const renderCount = renders.length

      window.history.back()
      await settle()
      expect(go.mock.calls).toEqual([[1]])
      expect(proceeds).toHaveLength(3)
      expect(renders).toHaveLength(renderCount)
      expect(lastRoute()).toEqual({ name: 'new' })
      expect(snapshot()).toMatchObject({ hash: songHash('x'), state: { idx: 1 } })

      await run(() => proceeds[2]())
      await settle()
      expect(lastRoute()).toEqual({ name: 'song', songId: 'x' })
      expect(go.mock.calls).toEqual([[1]])
    })

    it('멈춤 중 막지 않게 되면(나가기·저장 뒤) 다음 도착을 묻지 않고 받아들인다', async () => {
      await mount()
      await acceptMisnumberedForm([
        { hash: songHash('x'), idx: 1 },
        { hash: songHash('z'), idx: 2 },
      ])
      const { proceeds, setBlocking } = installBlocker()
      const go = spyGo(false)
      window.history.forward()
      await settle()
      expect(proceeds).toHaveLength(2)

      setBlocking(false)
      window.history.back()
      await settle()
      expect(lastRoute()).toEqual({ name: 'song', songId: 'x' })
      expect(proceeds).toHaveLength(2)
      expect(go.mock.calls).toEqual([[1]])
    })

    it('멈춤 중 앱 이동은 미루지 않고 바로 하며 멈춤을 푼다(다음 브라우저 이동은 새 차단으로 되돌린다)', async () => {
      await mount()
      await acceptMisnumberedForm([
        { hash: songHash('x'), idx: 1 },
        { hash: songHash('z'), idx: 2 },
      ])
      const { proceeds } = installBlocker()
      const go = spyGo(false)
      window.history.forward()
      await settle()
      expect(proceeds).toHaveLength(2)

      // 저장 완료 뒤 새 곡 뷰어로: 브라우저가 지금 가리키는 항목(곡 z 자리)을 확정 항목 순번으로 바꾼다
      await run(() => router.finishNewSave('q'))
      expect(lastRoute()).toEqual({ name: 'song', songId: 'q' })
      expect(snapshot()).toMatchObject({ hash: songHash('q'), state: { idx: 2, fromList: true } })

      window.history.back()
      await settle()
      expect(go.mock.calls).toEqual([[1], [1]])
      expect(proceeds).toHaveLength(3)
      expect(lastRoute()).toEqual({ name: 'song', songId: 'q' })
      expect(snapshot()).toMatchObject({ hash: songHash('q'), state: { idx: 2, fromList: true } })
    })

    it('멈춤 중 받은 proceed는 그사이 다른 이동이 확정되면(저장 후 이동) 아무것도 하지 않는다: 나중에 새로 멈춘 동안 불러도 그 도착 항목을 받아들이지 않고, 새 멈춤에서 받은 proceed만 받아들인다', async () => {
      await mount()
      await acceptMisnumberedForm([
        { hash: songHash('x'), idx: 1 },
        { hash: songHash('z'), idx: 2 },
      ])
      const { proceeds } = installBlocker()
      const go = spyGo(false)
      // 곡 x 도착을 막고, 되돌리기(go(+1))가 곡 z(같은 순번 2)에 닿아 멈춘다
      window.history.forward()
      await settle()
      expect(proceeds).toHaveLength(2)
      const staleProceed = proceeds[1]

      // 멈춤 중 저장 완료 뒤 새 곡 뷰어로: 멈춤이 풀리고 확정 항목이 바뀐다
      await run(() => router.finishNewSave('q'))
      expect(lastRoute()).toEqual({ name: 'song', songId: 'q' })

      // 새 차단: 곡 x 도착을 막지만 그 되돌리기(go(+1))는 도착하지 않고, 다음 뒤로가기가 '#/new'(같은 순번 2)에 닿아 다시 멈춘다
      go.mockImplementationOnce(() => {})
      window.history.back()
      await settle()
      window.history.back()
      await settle()
      expect(proceeds).toHaveLength(4)
      expect(go.mock.calls).toEqual([[1], [1]])
      expect(lastRoute()).toEqual({ name: 'song', songId: 'q' })
      expect(snapshot()).toMatchObject({ hash: NEW_HASH, state: { idx: 2, fromList: true } })
      const renderCount = renders.length

      // 앞선 멈춤에서 받은 proceed는 오래된 요청이라 아무것도 하지 않는다
      await run(() => staleProceed())
      await settle()
      expect(lastRoute()).toEqual({ name: 'song', songId: 'q' })
      expect(renders).toHaveLength(renderCount)

      // 새 멈춤에서 받은 proceed('나가기')는 지금 브라우저가 가리키는 항목을 받아들인다
      await run(() => proceeds[3]())
      await settle()
      expect(lastRoute()).toEqual({ name: 'new' })
      expect(go.mock.calls).toEqual([[1], [1]])
    })

    it('멈추면 되돌리는 동안 미룬 앱 이동은 버린다: 나중에 다른 되돌리기가 끝날 때 뒤늦게 실행되지 않는다', async () => {
      await mount()
      await acceptMisnumberedForm([
        { hash: songHash('x'), idx: 1 },
        { hash: songHash('z'), idx: 2 },
      ])
      const { proceeds } = installBlocker()
      const go = spyGo(true)
      // 곡 x 도착을 막았지만 되돌리기(go(+1))는 도착하지 않았다(되돌리는 중)
      window.history.forward()
      await settle()
      expect(proceeds).toHaveLength(1)
      // 되돌리는 중에 부른 앱 이동은 되돌리기가 끝날 때까지 미룬다
      await run(() => router.openSongFromList('r'))
      expect(lastRoute()).toEqual({ name: 'new' })

      // 곡 z(같은 순번 2) 도착: 고쳐 쓰지 않고 멈춘다
      window.history.forward()
      await settle()
      expect(proceeds).toHaveLength(2)
      expect(lastRoute()).toEqual({ name: 'new' })

      // 멈춤 중 앱 이동(저장 완료 뒤 새 곡 뷰어로)은 바로 하고 멈춤을 푼다
      await run(() => router.finishNewSave('q'))
      expect(lastRoute()).toEqual({ name: 'song', songId: 'q' })

      // 다음 뒤로가기는 새 차단이다. 그 되돌리기가 확정 항목(곡 q)에 닿아 끝나도, 멈추기 전에 미룬 이동(곡 r 열기)은 하지 않는다
      window.history.back()
      await settle()
      expect(go.mock.calls).toEqual([[1], [1]])
      expect(proceeds).toHaveLength(3)
      expect(lastRoute()).toEqual({ name: 'song', songId: 'q' })
      expect(snapshot()).toMatchObject({ hash: songHash('q'), state: { idx: 2, fromList: true } })
    })

    describe('popstate는 위치가 같아도 새 도착이고, 같은 도착의 짝 이벤트로 넘기는 것은 hashchange뿐이다', () => {
      // 실제 브라우저는 기록 항목에 도착할 때마다 popstate를 한 번 보내고(처리기에서 location·history.state는 이미 도착 항목),
      // hashchange는 조각이 바뀐 경우에만 그 뒤에 따로 보낸다(HTML 표준. 헤드리스 Chromium에서 CDP 기록 이동·page.goBack·
      // history.go로 확인했다). 같은 주소를 주소창에서 두 번 열면 같은 해시·순번의 항목이 둘 생겨, 되돌리기가 막은 항목과
      // 해시·순번이 같은 다른 항목에 닿을 수 있다. 그 도착(popstate)을 짝 이벤트로 버리면 되돌리기가 끝나지 않는다(10차 V2-NF4 h4)

      /**
       * 주소창에서 해시를 고쳐 연 것: state 없는 새 항목을 쌓고 popstate를 보낸다. 조각이 바뀌었으면 hashchange도 보낸다
       * (같은 주소를 다시 연 경우에는 hashchange가 없다. 헤드리스 Chromium에서 CDP 주소 입력(typed)으로 확인한 모양)
       */
      async function typeAddress(hash: string): Promise<void> {
        const fragmentChanged = window.location.hash !== hash
        await run(() => {
          window.history.pushState(null, '', hash)
          window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
          if (fragmentChanged) window.dispatchEvent(new HashChangeEvent('hashchange'))
        })
        await settle()
      }

      it("목록 → 곡 추가 → 주소 '#/' 두 번(A·B, 같은 순번 2) → 기록 목록으로 '#/new'(순번 1) → 초안 → 기록 목록으로 B: B를 막고 되돌리기가 A에 닿으면 다시 막아 폼 항목으로 돌아온다. 가장 최근 proceed는 A(목록)로 간다", async () => {
        await mount()
        await run(() => router.openNewSong())
        await typeAddress(LIST_HASH)
        expect(snapshot()).toMatchObject({ hash: LIST_HASH, state: { idx: 2 } })
        // 같은 주소를 다시 열면 확정 항목(A)의 순번을 붙이므로 같은 해시·순번의 항목이 둘이 된다
        await typeAddress(LIST_HASH)
        expect(snapshot()).toMatchObject({ hash: LIST_HASH, state: { idx: 2 } })
        window.history.go(-2)
        await settle()
        expect(lastRoute()).toEqual({ name: 'new' })
        const onForm = snapshot()
        expect(onForm).toMatchObject({ hash: NEW_HASH, state: { idx: 1, fromList: true } })
        const { proceeds } = installBlocker()
        const renderCount = renders.length

        // 기록 목록에서 B(두 칸 앞)를 고른다. 시험이 부른 go는 세지 않도록 그 뒤에 기록을 시작한다
        window.history.go(2)
        const go = spyGo(false)
        await settle()
        // B 도착을 막아 한 칸 되돌리면 A(B와 해시·순번이 같다)에 닿는다. 그 도착을 다시 막아 한 칸 더 되돌린다
        expect(go.mock.calls).toEqual([[-1], [-1]])
        expect(proceeds).toHaveLength(2)
        expect(renders).toHaveLength(renderCount)
        expect(lastRoute()).toEqual({ name: 'new' })
        expect(snapshot()).toEqual(onForm)

        // 더 기다려도 기록을 움직이지 않는다
        await settle()
        expect(go.mock.calls).toEqual([[-1], [-1]])

        // 가장 최근 proceed('나가기')는 가장 최근 도착 항목 A(목록, 순번 2)로 간다
        await run(() => proceeds[1]())
        await settle()
        expect(lastRoute()).toEqual({ name: 'list' })
        expect(snapshot()).toMatchObject({ hash: LIST_HASH, state: { idx: 2 } })
        expect(go.mock.calls).toEqual([[-1], [-1], [1]])
      })

      it('되돌리는 중(되돌리기가 아직 도착하지 않음) 막은 항목과 위치가 같은 hashchange·pageshow는 넘기고, 같은 위치의 popstate는 새 도착으로 보고 다시 막는다', async () => {
        await mount()
        await run(() => router.openNewSong())
        const { proceeds } = installBlocker()
        const renderCount = renders.length
        const go = spyGo(true)
        window.history.back()
        await settle()
        // 목록(순번 0) 도착을 막았고, 되돌리기 go(+1)는 삼켜 아직 되돌리는 중이다
        expect(proceeds).toHaveLength(1)
        expect(go.mock.calls).toEqual([[1]])
        expect(snapshot()).toMatchObject({ hash: LIST_HASH, state: { idx: 0 } })

        await run(() => {
          window.dispatchEvent(new HashChangeEvent('hashchange'))
          window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
        })
        await settle()
        expect(proceeds).toHaveLength(1)
        expect(go.mock.calls).toEqual([[1]])

        // 같은 위치의 popstate는 해시·순번이 같은 다른 항목에 새로 도착한 것일 수 있다: 다시 막고 되돌린다
        await run(() => window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state as unknown })))
        await settle()
        expect(proceeds).toHaveLength(2)
        expect(go.mock.calls).toEqual([[1], [1]])
        expect(renders).toHaveLength(renderCount)
        expect(lastRoute()).toEqual({ name: 'new' })
        expect(snapshot()).toMatchObject({ hash: NEW_HASH, state: { idx: 1, fromList: true } })
      })

      it('멈춤 중 멈춘 항목과 위치가 같은 hashchange·pageshow에는 다시 묻지 않고, 해시·순번이 같은 다른 항목에 도착한 popstate에는 기록을 움직이지 않고 다시 묻는다', async () => {
        await mount()
        // '#/new'(순번 2) 다음에 곡 x(순번 1), 곡 z(순번 2) 둘: x를 막고 되돌리면 첫 z(같은 순번·다른 주소)에 닿아 멈춘다
        await acceptMisnumberedForm([
          { hash: songHash('x'), idx: 1 },
          { hash: songHash('z'), idx: 2 },
          { hash: songHash('z'), idx: 2 },
        ])
        const { proceeds } = installBlocker()
        const renderCount = renders.length
        const go = spyGo(false)
        window.history.forward()
        await settle()
        expect(proceeds).toHaveLength(2)
        expect(go.mock.calls).toEqual([[1]])
        expect(snapshot()).toMatchObject({ hash: songHash('z'), state: { idx: 2 } })

        await run(() => {
          window.dispatchEvent(new HashChangeEvent('hashchange'))
          window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
        })
        await settle()
        expect(proceeds).toHaveLength(2)

        // 둘째 z로 앞으로: 같은 조각이라 popstate만 온다. 새 도착이므로 기록은 움직이지 않은 채 다시 묻는다
        window.history.forward()
        await settle()
        expect(proceeds).toHaveLength(3)
        expect(go.mock.calls).toEqual([[1]])
        expect(renders).toHaveLength(renderCount)
        expect(lastRoute()).toEqual({ name: 'new' })
        expect(snapshot()).toMatchObject({ hash: songHash('z'), state: { idx: 2 } })
      })
    })

    describe("멈춤이 풀린 뒤(폼 항목에 돌아옴) 받은 proceed('나가기')는 받아들이지 않고 앱의 '취소'처럼 폼을 떠난다", () => {
      // 멈춘 채 대화상자가 열려 있는 동안 사용자가 폼 항목으로 돌아오면 멈춤만 풀리고 대화상자는 멈춤의 proceed를 가진 채
      // 남는다. 그 proceed가 확정 항목을 다시 받아들이면 해시·순번이 그대로라 폼이 초안과 함께 남고, '나가기'가 이탈 확인을
      // 껐으므로 그 뒤 입력이 묻지 않고 사라진다(10b 이전 동작). 그래서 앱의 '취소'(leaveForm)와 같은 길로 떠난다.
      // 아래에서 setBlocking(false)는 useLeaveGuard가 proceed 전에 부르는 disarm을 흉내 낸다

      /**
       * 지금 확정된 폼 항목(순번 n) 뒤에 순번이 어긋난 두 항목(곡 x 순번 n-1, 곡 y 순번 n)을 쌓고 폼 항목으로 돌아온 뒤
       * 차단을 건다. x로 앞으로 가면 막고 go(+1)로 되돌리는데 y(같은 순번·다른 주소)에 닿아 멈춘다. 그다음 기록 목록 등으로
       * 폼 항목(두 칸 뒤)에 돌아와 멈춤이 풀린 상태를 만든다
       */
      async function holdThenReturnToForm() {
        const n = (snapshot().state as { idx: number }).idx
        window.history.pushState({ idx: n - 1 }, '', songHash('x'))
        window.history.pushState({ idx: n }, '', songHash('y'))
        window.history.go(-2)
        await settle()
        // 폼 항목(주소·state)과 두 항목을 쌓은 뒤의 기록 길이
        const form = snapshot()
        const blocker = installBlocker()
        const go = spyGo(false)
        window.history.forward()
        await settle()
        expect(blocker.proceeds).toHaveLength(2)
        expect(snapshot()).toMatchObject({ hash: songHash('y'), state: { idx: n } })
        window.history.go(-2)
        await settle()
        expect(blocker.proceeds).toHaveLength(2)
        expect(snapshot()).toEqual(form)
        return { ...blocker, go, form }
      }

      it('목록에서 연 신규 폼: history.back()으로 목록 항목(순번 0)에 간다', async () => {
        await mount()
        await run(() => router.openNewSong())
        const { proceeds, setBlocking, go, form } = await holdThenReturnToForm()
        const renderCount = renders.length

        setBlocking(false)
        await run(() => proceeds[1]())
        await settle()
        expect(lastRoute()).toEqual({ name: 'list' })
        expect(renders).toHaveLength(renderCount + 1)
        expect(snapshot()).toEqual({ hash: LIST_HASH, state: { idx: 0 }, length: form.length })
        // 되돌리기 go(+1)와 시험이 폼 항목으로 돌아온 go(-2)뿐이다(떠나는 이동은 history.back())
        expect(go.mock.calls).toEqual([[1], [-2]])
      })

      it('뷰어에서 연 수정 폼: history.back()으로 원래 뷰어 항목(순번 1)에 간다', async () => {
        await mount()
        await openEditFromList()
        const { proceeds, setBlocking, go, form } = await holdThenReturnToForm()

        setBlocking(false)
        await run(() => proceeds[1]())
        await settle()
        expect(lastRoute()).toEqual({ name: 'song', songId: 'a' })
        expect(snapshot()).toEqual({ hash: songHash('a'), state: { idx: 1, fromList: true }, length: form.length })
        expect(go.mock.calls).toEqual([[1], [-2]])
      })

      it.each([
        { formHash: NEW_HASH, leftRoute: { name: 'list' }, leftHash: LIST_HASH },
        { formHash: editHash('a'), leftRoute: { name: 'song', songId: 'a' }, leftHash: songHash('a') },
      ])(
        '주소로 바로 연(새로고침해 순번 5가 남은) $formHash 폼: 현재 항목을 $leftHash 주소로 바꾼다(기록 길이 그대로)',
        async ({ formHash, leftRoute, leftHash }) => {
          window.history.replaceState({ idx: 5 }, '', formHash)
          await mount()
          const { proceeds, setBlocking, go, form } = await holdThenReturnToForm()

          setBlocking(false)
          await run(() => proceeds[1]())
          await settle()
          expect(lastRoute()).toEqual(leftRoute)
          expect(snapshot()).toEqual({ hash: leftHash, state: { idx: 5 }, length: form.length })
          expect(go.mock.calls).toEqual([[1], [-2]])
        },
      )

      it('대조: 멈춘 채 폼과 같은 주소·다른 순번의 항목에 있으면 확정 항목이 아니므로(해시와 순번이 모두 같아야 한다) proceed는 떠나지 않고 그 항목을 받아들인다', async () => {
        await mount()
        // '#/new'(순번 2) 다음에 곡 x(순번 1), 곡 z(순번 2), '#/new'(순번 5)
        await acceptMisnumberedForm([
          { hash: songHash('x'), idx: 1 },
          { hash: songHash('z'), idx: 2 },
          { hash: NEW_HASH, idx: 5 },
        ])
        const { proceeds, setBlocking } = installBlocker()
        const go = spyGo(false)
        window.history.forward()
        await settle()
        expect(proceeds).toHaveLength(2)
        // 멈춘 채 앞으로: 폼과 같은 주소·다른 순번 항목에 도착하면 기록은 움직이지 않고 다시 묻는다
        window.history.forward()
        await settle()
        expect(proceeds).toHaveLength(3)
        expect(snapshot()).toMatchObject({ hash: NEW_HASH, state: { idx: 5 } })
        const renderCount = renders.length

        setBlocking(false)
        await run(() => proceeds[2]())
        await settle()
        // 그 항목('#/new', 순번 5)을 받아들인다. 해시가 같아 경로는 다시 렌더링하지 않는다(폼은 순번 key로 새로 시작한다)
        expect(lastRoute()).toEqual({ name: 'new' })
        expect(renders).toHaveLength(renderCount)
        expect(snapshot()).toMatchObject({ hash: NEW_HASH, state: { idx: 5 } })
        expect(go.mock.calls).toEqual([[1]])
      })
    })
  })

  describe('이벤트 종류', () => {
    it('popstate 없이 hashchange만 와도 받아들이고, 순번 없는 새 항목에 순번을 붙인다', async () => {
      await mount()
      // 앱이 모르게 주소만 바뀐 새 항목(이벤트 없음)을 만든 뒤 hashchange만 보낸다
      window.history.pushState(null, '', songHash('q'))
      await run(() => window.dispatchEvent(new HashChangeEvent('hashchange')))
      expect(lastRoute()).toEqual({ name: 'song', songId: 'q' })
      expect(window.history.state).toEqual({ idx: 1 })
    })

    it('한 이동에 popstate와 hashchange가 둘 다 와도 한 번만 렌더링한다', async () => {
      await mount()
      await run(() => router.openSongFromList('a'))
      const renderCount = renders.length
      window.history.back()
      await settle()
      expect(renders).toHaveLength(renderCount + 1)
      expect(lastRoute()).toEqual({ name: 'list' })
    })

    it('bfcache 복원(pageshow)에서 주소가 확정 항목과 다르면 맞춘다', async () => {
      await mount()
      // 문서가 멈춘 동안 바뀐 주소를 흉내 낸다(이벤트 없이 주소만 바꾼다)
      window.history.replaceState({ idx: 0 }, '', songHash('z'))
      await run(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
      expect(lastRoute()).toEqual({ name: 'song', songId: 'z' })
    })
  })

  // 같은 해시라도 순번이 다르면 다른 기록 항목이다. useRoute는 해시만 비교하므로, 화면이 같은 주소의 다른 항목으로 바뀐 것을
  // 알아야 하는 폼(App의 key)은 순번을 따로 구독한다. 아래 시험은 경로(Probe)와 순번(IdxProbe)을 다른 컴포넌트로 구독해
  // 각자 다시 렌더링된 횟수를 센다
  describe('확정 항목 순번(useRouteEntryIdx)', () => {
    /** useRouteEntryIdx가 렌더링한 순번(렌더링할 때마다 하나씩 쌓인다) */
    let idxRenders: number[] = []

    function IdxProbe(props: { pass: number }) {
      void props.pass
      idxRenders.push(router.useRouteEntryIdx())
      return null
    }

    function probes(pass: number) {
      return createElement(Fragment, null, createElement(Probe, { pass }), createElement(IdxProbe, { pass }))
    }

    /** 경로와 순번을 따로 구독하는 두 컴포넌트를 마운트한다(App이 둘 다 구독한다) */
    async function mountProbes(): Promise<void> {
      const element = document.createElement('div')
      document.body.append(element)
      container = element
      const created = createRoot(element)
      root = created
      await act(async () => {
        created.render(probes(0))
      })
    }

    /** 알림 없이 두 컴포넌트를 강제로 다시 렌더링한다(그때의 스냅샷을 다시 읽는다) */
    async function rerenderProbes(pass: number): Promise<void> {
      const mounted = root
      if (!mounted) throw new Error('mountProbes() 먼저')
      await act(async () => {
        mounted.render(probes(pass))
      })
    }

    /** 주소창에 다른 주소를 넣어 연 것처럼 state 없는 새 항목을 쌓고, 브라우저처럼 popstate·hashchange를 보낸다 */
    async function openAddress(hash: string): Promise<void> {
      await run(() => {
        window.history.pushState(null, '', hash)
        window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
        window.dispatchEvent(new HashChangeEvent('hashchange'))
      })
    }

    /** 목록(순번 0) → 곡 추가(1) → 주소 '#/' 열기(2) → 곡 추가(3). 기록에 서로 다른 '#/new' 항목이 둘 생긴다 */
    async function stackTwoNewEntries(): Promise<void> {
      await run(() => router.openNewSong())
      await openAddress(LIST_HASH)
      expect(window.history.state).toEqual({ idx: 2 })
      await run(() => router.openNewSong())
      expect(snapshot()).toMatchObject({ hash: NEW_HASH, state: { idx: 3, fromList: true } })
    }

    function browserIdx(): unknown {
      const state: unknown = window.history.state
      return typeof state === 'object' && state !== null ? (state as { idx?: unknown }).idx : undefined
    }

    beforeEach(() => {
      idxRenders = []
    })

    it('앱 이동: 항목을 쌓으면(push) 순번이 1 늘어 다시 렌더링하고, 현재 항목의 주소만 바꾸면(replace) 순번이 그대로라 다시 렌더링하지 않는다', async () => {
      await mountProbes()
      expect(idxRenders).toEqual([0])

      await run(() => router.openNewSong())
      expect(idxRenders).toEqual([0, 1])

      // 신규 저장 뒤 폼 항목을 새 곡 뷰어 주소로 바꾼다. 경로는 다시 렌더링하지만 순번은 그대로다
      const routeCount = renders.length
      await run(() => router.finishNewSave('x'))
      expect(snapshot()).toMatchObject({ hash: songHash('x'), state: { idx: 1, fromList: true } })
      expect(renders).toHaveLength(routeCount + 1)
      expect(idxRenders).toEqual([0, 1])

      await run(() => router.openEditFromViewer('x'))
      expect(idxRenders).toEqual([0, 1, 2])
    })

    it('같은 해시의 다른 기록 항목을 받아들이면 경로(useRoute)는 다시 렌더링하지 않아도 새 순번으로 한 번 다시 렌더링한다', async () => {
      await mountProbes()
      await stackTwoNewEntries()
      expect(idxRenders.at(-1)).toBe(3)
      const routeCount = renders.length
      const idxCount = idxRenders.length

      // 기록 목록에서 첫 번째 '#/new'를 고른 이동(두 칸 뒤로)
      window.history.go(-2)
      await settle()
      expect(snapshot()).toMatchObject({ hash: NEW_HASH, state: { idx: 1, fromList: true } })
      expect(idxRenders.slice(idxCount)).toEqual([1])
      // 해시가 같으므로 useRoute는 그대로다(그래서 순번을 따로 구독한다)
      expect(renders).toHaveLength(routeCount)
      expect(lastRoute()).toEqual({ name: 'new' })

      window.history.go(2)
      await settle()
      expect(idxRenders.slice(idxCount)).toEqual([1, 3])
      expect(renders).toHaveLength(routeCount)
    })

    it('막은 이동과 그 되돌리기 동안에는 다시 렌더링하지 않고(머무르기), proceed로 같은 해시의 그 항목에 도착하면 새 순번으로 다시 렌더링한다', async () => {
      await mountProbes()
      await stackTwoNewEntries()
      const before = snapshot()
      const { proceeds } = installBlocker()
      const routeCount = renders.length
      const idxCount = idxRenders.length

      window.history.go(-2)
      // 막은 이동이 도착해 되돌리기를 시작한 순간(브라우저는 첫 번째 '#/new', 순번 1)까지만 진행한다
      for (let i = 0; i < 6 && browserIdx() !== 1; i += 1) {
        await act(async () => {
          await new Promise<void>((resolve) => setImmediate(resolve))
        })
      }
      expect(browserIdx()).toBe(1)
      expect(idxRenders).toHaveLength(idxCount)
      // 이 순간 다른 이유로 다시 렌더링돼도 순번은 확정 항목(3) 그대로다(history.state를 따르지 않는다)
      await rerenderProbes(1)
      expect(idxRenders.at(-1)).toBe(3)
      const afterRerender = idxRenders.length

      await settle()
      expect(proceeds).toHaveLength(1)
      // 머무르기: proceed를 부르지 않으면 주소·state·길이와 순번이 처음 그대로다
      expect(snapshot()).toEqual(before)
      expect(idxRenders).toHaveLength(afterRerender)
      expect(renders).toHaveLength(routeCount + 1)

      // 다시 막혀도 같다
      window.history.go(-2)
      await settle()
      expect(proceeds).toHaveLength(2)
      expect(snapshot()).toEqual(before)
      expect(idxRenders).toHaveLength(afterRerender)

      // 나가기: 원래 가려던 첫 번째 '#/new'에 도착하면 새 순번으로 한 번 다시 렌더링한다(경로는 그대로)
      await run(() => proceeds[1]())
      await settle()
      expect(snapshot()).toEqual({ hash: NEW_HASH, state: { idx: 1, fromList: true }, length: before.length })
      expect(idxRenders.slice(afterRerender)).toEqual([1])
      expect(renders).toHaveLength(routeCount + 1)
    })

    // 같은 주소 다시 열기는 세 모양으로 흉내 낸다(실제 주소창 입력은 미검증).
    // - replace: 현재 항목이 같은 해시의 state 없는 항목으로 바뀜. router.ts syncWithBrowser의 같은 주소 분기 주석이 적은 모양이다
    //   (아래 두 CDP 흉내에서는 이 모양이 나오지 않았다)
    // - push: 같은 해시의 state 없는 새 항목이 쌓임. 헤드리스 Chromium에서 CDP Page.navigate(transitionType typed)로 같은 주소를
    //   다시 열면 이렇게 된다(docs/release-checklist.md 10절 R3-3). 라우터는 같은 순번을 붙여 같은 항목으로 본다(알려진 예외)
    // - event: 항목 수·history.state는 그대로이고 state가 null인 popstate만 옴. 같은 흉내에서 transitionType address_bar로 보냈을 때의 모양
    // replace·push는 라우터가 순번·표시를 다시 붙이고, event는 이미 확정 항목이라 아무것도 하지 않는다
    it.each([
      { how: '현재 항목이 state 없이 바뀜', kind: 'replace' },
      { how: '같은 해시 새 항목, R3-3 예외', kind: 'push' },
      { how: 'popstate만, 항목 그대로', kind: 'event' },
    ])('같은 주소 다시 열기($how)는 같은 항목으로 보고 다시 렌더링하지 않는다(주소·state는 확정 항목 그대로)', async ({ kind }) => {
      await mountProbes()
      await run(() => router.openNewSong())
      const { proceeds } = installBlocker()
      const length = window.history.length
      const routeCount = renders.length
      const idxCount = idxRenders.length

      await run(() => {
        if (kind === 'push') window.history.pushState(null, '', NEW_HASH)
        if (kind === 'replace') window.history.replaceState(null, '')
        window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
      })
      await settle()

      expect(snapshot()).toEqual({ hash: NEW_HASH, state: { idx: 1, fromList: true }, length: length + (kind === 'push' ? 1 : 0) })
      expect(proceeds).toHaveLength(0)
      expect(idxRenders).toHaveLength(idxCount)
      expect(renders).toHaveLength(routeCount)
    })
  })
})
