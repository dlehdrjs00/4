import { useEffect, useState } from 'react'

export type ScreenWakeLockStatus = 'off' | 'requesting' | 'active' | 'unsupported' | 'denied' | 'released'

function getWakeLock(): WakeLock | undefined {
  try {
    const api = navigator.wakeLock
    return typeof api?.request === 'function' ? api : undefined
  } catch {
    return undefined
  }
}

async function release(lock: WakeLockSentinel) {
  try {
    if (!lock.released) await lock.release()
  } catch {
    // 문서가 이미 닫혔거나 브라우저가 먼저 해제한 경우에도 화면 이동을 막지 않는다.
  }
}

/** 사용자의 설정과 실제로 화면을 유지하고 있는지를 구분한다. 잠금은 보이는 뷰어만 소유한다. */
export function useScreenWakeLock(enabled: boolean): ScreenWakeLockStatus {
  const [status, setStatus] = useState<ScreenWakeLockStatus>(enabled ? 'requesting' : 'off')

  useEffect(() => {
    const api = getWakeLock()
    if (!api || !enabled) {
      setStatus(api ? 'off' : 'unsupported')
      return
    }

    // 요청마다 새 객체를 쓴다. 복귀 후 이전 요청이 늦게 끝나도 새 잠금을 해제하지 않는다.
    type LockRequest = { lock?: WakeLockSentinel }
    let current: LockRequest | null = null
    let pageHidden = false

    function onRelease() {
      current = null
      // 절전 정책으로 브라우저가 해제한 경우, 복귀나 사용자 조작 전까지 재요청하지 않는다.
      setStatus('released')
    }

    function stop() {
      const lock = current?.lock
      current = null
      if (lock) {
        lock.removeEventListener?.('release', onRelease)
        void release(lock)
      }
    }

    async function acquire(wakeLock: WakeLock) {
      const request: LockRequest = {}
      current = request
      setStatus('requesting')
      // StrictMode가 즉시 정리하는 첫 마운트에서는 브라우저에 중복 요청을 보내지 않는다.
      await Promise.resolve()
      if (current !== request) return
      try {
        const lock = await wakeLock.request('screen')
        if (current !== request) {
          await release(lock)
          return
        }
        if (lock.released) {
          onRelease()
          return
        }
        request.lock = lock
        lock.addEventListener?.('release', onRelease, { once: true })
        setStatus('active')
      } catch {
        if (current !== request) return
        current = null
        setStatus('denied')
      }
    }

    const sync = () => {
      if (pageHidden || document.visibilityState !== 'visible') {
        stop()
        setStatus('released')
      } else if (!current || current.lock?.released) {
        stop()
        void acquire(api)
      }
    }

    function hide() {
      pageHidden = true
      sync()
    }

    function show() {
      if (!pageHidden) return
      pageHidden = false
      sync()
    }

    document.addEventListener('visibilitychange', sync)
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', show)
    sync()
    return () => {
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', show)
      stop()
    }
  }, [enabled])

  return status
}
