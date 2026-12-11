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
