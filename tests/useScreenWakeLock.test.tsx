import { StrictMode, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useScreenWakeLock } from '../src/useScreenWakeLock.ts'

class MockLock extends EventTarget {
  released = false
  release = vi.fn(async () => this.systemRelease())

  systemRelease() {
    this.released = true
    this.dispatchEvent(new Event('release'))
  }
}

function deferredLock() {
  let resolve!: (value: MockLock) => void
  let reject!: (error: Error) => void
  const promise = new Promise<MockLock>((ok, fail) => {
    resolve = ok
    reject = fail
  })
  return { promise, resolve, reject }
}

function Viewer({ enabled }: { enabled: boolean }) {
  const status = useScreenWakeLock(enabled)
  return <output>{status}</output>
}

let root: Root
let host: HTMLElement
let visibility: DocumentVisibilityState
const request = vi.fn<() => Promise<MockLock>>()

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('navigator', { wakeLock: { request } })
  request.mockReset().mockImplementation(async () => new MockLock())
  visibility = 'visible'
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
  host = document.createElement('div')
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function render(enabled = true) {
  await act(async () => root.render(<StrictMode><Viewer enabled={enabled} /></StrictMode>))
  return host.textContent
}

async function changeVisibility(next: DocumentVisibilityState) {
  await act(async () => {
    visibility = next
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

async function pageEvent(type: 'pagehide' | 'pageshow') {
  await act(async () => {
    window.dispatchEvent(new Event(type))
  })
}

describe('가사 뷰어 화면 유지', () => {
  it('StrictMode에서도 한 번만 요청하고, 뷰어를 떠난 뒤에는 복귀 이벤트를 무시한다', async () => {
    const lock = new MockLock()
    request.mockResolvedValueOnce(lock)
    expect(await render()).toBe('active')
    expect(request).toHaveBeenCalledExactlyOnceWith('screen')
    await changeVisibility('visible')
    expect(request).toHaveBeenCalledTimes(1)
    await act(async () => root.render(null))
    expect(lock.release).toHaveBeenCalledTimes(1)
    await changeVisibility('hidden')
    await changeVisibility('visible')
    await pageEvent('pageshow')
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('끄면 즉시 해제하고 탭에 돌아와도 꺼진 상태를 지킨다', async () => {
    const lock = new MockLock()
    request.mockResolvedValueOnce(lock)
    expect(await render(false)).toBe('off')
    expect(request).not.toHaveBeenCalled()
    await render()
    expect(await render(false)).toBe('off')
    expect(lock.release).toHaveBeenCalledTimes(1)
    await changeVisibility('hidden')
    await changeVisibility('visible')
    expect(request).toHaveBeenCalledTimes(1)
    expect(await render()).toBe('active')
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('숨긴 탭에서 시작하면 대기하고, 탭이 보일 때마다 한 번씩 요청한다', async () => {
    visibility = 'hidden'
    const lock = new MockLock()
    request.mockResolvedValueOnce(lock)
    expect(await render()).toBe('released')
    expect(request).not.toHaveBeenCalled()
    await changeVisibility('visible')
    expect(host.textContent).toBe('active')
    await changeVisibility('hidden')
    expect(lock.release).toHaveBeenCalledTimes(1)
    expect(host.textContent).toBe('released')
    await changeVisibility('visible')
    expect(request).toHaveBeenCalledTimes(2)
    expect(host.textContent).toBe('active')
  })

  it('pagehide와 visibilitychange가 번갈아 와도 복귀 때 중복 요청하지 않는다', async () => {
    const lock = new MockLock()
    request.mockResolvedValueOnce(lock)
    await render()
    await pageEvent('pagehide')
    await changeVisibility('hidden')
    await changeVisibility('visible')
    expect(lock.release).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledTimes(1)
    await pageEvent('pageshow')
    await changeVisibility('visible')
    expect(request).toHaveBeenCalledTimes(2)
    expect(host.textContent).toBe('active')
  })

  it('시스템에서 잠금을 풀면 표시를 바꾸고 다음 복귀 때 다시 요청한다', async () => {
    const lock = new MockLock()
    request.mockResolvedValueOnce(lock)
    await render()
    await act(async () => lock.systemRelease())
    expect(host.textContent).toBe('released')
    expect(request).toHaveBeenCalledTimes(1)
    await changeVisibility('hidden')
    await changeVisibility('visible')
    expect(lock.release).not.toHaveBeenCalled()
    expect(request).toHaveBeenCalledTimes(2)
    expect(host.textContent).toBe('active')
  })

  it('API가 없으면 설정을 켰거나 껐어도 미지원으로 알린다', async () => {
    vi.stubGlobal('navigator', {})
    expect(await render()).toBe('unsupported')
    expect(await render(false)).toBe('unsupported')
    expect(request).not.toHaveBeenCalled()
  })

  it('요청 거부와 동기 예외를 모두 처리하고 사용자가 다시 켤 수 있다', async () => {
    const denied = new DOMException('denied', 'NotAllowedError')
    request.mockRejectedValueOnce(denied).mockImplementationOnce(() => { throw denied })
    expect(await render()).toBe('denied')
    await changeVisibility('hidden')
    await changeVisibility('visible')
    expect(host.textContent).toBe('denied')
    expect(request).toHaveBeenCalledTimes(2)
    await render(false)
    expect(await render()).toBe('active')
  })

  it('요청이 대기 중일 때 뷰어를 떠나면 뒤늦게 도착한 잠금도 즉시 해제한다', async () => {
    const late = deferredLock()
    const lock = new MockLock()
    request.mockReturnValueOnce(late.promise)
    expect(await render()).toBe('requesting')
    await changeVisibility('visible')
    expect(request).toHaveBeenCalledTimes(1)
    await act(async () => root.render(null))
    await act(async () => late.resolve(lock))
    expect(lock.release).toHaveBeenCalledTimes(1)
  })

  it.each(['늦은 성공', '늦은 거절'])('탭 복귀 후 이전 요청의 %s이 새 잠금을 바꾸지 않는다', async (result) => {
    const late = deferredLock()
    const old = new MockLock()
    const active = new MockLock()
    request.mockReturnValueOnce(late.promise).mockResolvedValueOnce(active)
    await render()
    await changeVisibility('hidden')
    await changeVisibility('visible')
    expect(host.textContent).toBe('active')
    await act(async () => {
      if (result === '늦은 성공') late.resolve(old)
      else late.reject(new Error('denied'))
    })
    expect(old.release).toHaveBeenCalledTimes(result === '늦은 성공' ? 1 : 0)
    expect(active.release).not.toHaveBeenCalled()
    expect(host.textContent).toBe('active')
    await render(false)
    expect(active.release).toHaveBeenCalledTimes(1)
  })

  it('끄고 다시 켠 뒤 늦게 도착한 첫 요청만 해제한다', async () => {
    const late = deferredLock()
    const old = new MockLock()
    const active = new MockLock()
    request.mockReturnValueOnce(late.promise).mockResolvedValueOnce(active)
    expect(await render()).toBe('requesting')
    expect(await render(false)).toBe('off')
    expect(await render()).toBe('active')
    await act(async () => late.resolve(old))
    expect(old.release).toHaveBeenCalledTimes(1)
    expect(active.release).not.toHaveBeenCalled()
    expect(host.textContent).toBe('active')
  })

  it('이미 풀린 잠금을 받았을 때 활성 상태로 표시하지 않는다', async () => {
    const lock = new MockLock()
    lock.systemRelease()
    request.mockResolvedValueOnce(lock)
    expect(await render()).toBe('released')
    await render(false)
    expect(lock.release).not.toHaveBeenCalled()
  })

  it('해제 요청이 실패해도 꺼짐 상태를 유지하고 재요청할 수 있다', async () => {
    const lock = new MockLock()
    lock.release.mockRejectedValueOnce(new Error('release failed'))
    request.mockResolvedValueOnce(lock)
    await render()
    expect(await render(false)).toBe('off')
    expect(await render()).toBe('active')
  })
})
