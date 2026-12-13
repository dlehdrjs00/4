import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { getSettings, saveSettings } from './storage/songStorage.ts'
import type { AppSettings } from './types/song.ts'

/** 변경 전 읽던 줄의 위치. 원문을 숨길 때는 남아 있는 가장 가까운 발음 줄을 기준으로 한다. */
function readingPosition(main: HTMLElement, hidingOriginals: boolean) {
  if (main.scrollTop <= 0) return null
  const top = main.getBoundingClientRect().top
  const lines = main.querySelectorAll<HTMLElement>(
    hidingOriginals
      ? '.lyric-line[data-kind="pronunciation"], .lyric-line[data-kind="neutral"]'
      : '.lyric-line:not([data-kind="blank"])',
  )
  let low = 0
  let high = lines.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (lines[mid].getBoundingClientRect().bottom <= top) low = mid + 1
    else high = mid
  }
  // 바로 앞 줄 끝이 살짝 걸친 경우에는 다음 줄에 맞춘다.
  const first = lines[low]
  const line = first && first.getBoundingClientRect().bottom < top + 8
    ? lines[low + 1] ?? first
    : first ?? lines[low - 1]
  return line ? { line, y: line.getBoundingClientRect().top } : null
}

export function useViewerSettings(mainRef: RefObject<HTMLElement | null>) {
  const [settings, setSettings] = useState(getSettings)
  const [unsaved, setUnsaved] = useState<Partial<AppSettings> | null>(null)
  const anchor = useRef<ReturnType<typeof readingPosition>>(null)

  const change = useCallback((patch: Partial<AppSettings>) => {
    const main = mainRef.current
    // 읽지 못한 다른 설정을 기본값으로 덮지 않도록 사용자가 변경한 항목만 보낸다.
    const changes = { ...unsaved, ...patch }
    const result = saveSettings(changes)
    const next = result.ok ? result.value : changes
    anchor.current = main && readingPosition(main, next.showOriginal === false)
    setUnsaved(result.ok ? null : changes)
    setSettings((previous) => result.ok ? result.value : { ...previous, ...changes })
  }, [mainRef, unsaved])

  useLayoutEffect(() => {
    const position = anchor.current
    anchor.current = null
    const main = mainRef.current
    if (position && main?.contains(position.line)) {
      main.scrollTop += position.line.getBoundingClientRect().top - position.y
    }
  }, [mainRef, settings])

  const restore = useCallback(() => {
    change({ showOriginal: true })
    mainRef.current?.focus({ preventScroll: true })
  }, [change, mainRef])
  return { settings, unsaved, change, restore }
}
