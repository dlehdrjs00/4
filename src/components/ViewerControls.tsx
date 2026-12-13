import { useId } from 'react'
import { Eye, EyeOff, Highlighter, Sun, SunDim, SunMoon } from 'lucide-react'
import { FONT_SIZE_MAX, FONT_SIZE_MIN } from '../storage/songStorage.ts'
import { useScreenWakeLock } from '../useScreenWakeLock.ts'
import type { AppSettings } from '../types/song.ts'

interface ViewerControlsProps {
  settings: AppSettings
  onChange: (patch: Partial<AppSettings>) => void
}

const WAKE_LABEL = {
  off: '화면 유지',
  requesting: '요청 중',
  active: '화면 유지',
  unsupported: '미지원',
  denied: '유지 실패',
  released: '유지 중단',
}

const WAKE_DESCRIPTION = {
  off: '화면 유지가 꺼져 있습니다.',
  requesting: '화면 유지를 요청하고 있습니다.',
  active: '가사를 보는 동안 화면을 켜 둡니다.',
  unsupported: '이 브라우저에서는 화면 유지를 지원하지 않습니다.',
  denied: '브라우저가 화면 유지 요청을 거부했습니다. 껐다 켜면 다시 시도합니다.',
  released: '화면 유지가 중단됐습니다. 화면에 복귀하거나 껐다 켜면 다시 시도합니다.',
}

export default function ViewerControls({ settings, onChange }: ViewerControlsProps) {
  const { fontSize, autoStyleLyrics, showOriginal, keepScreenOn = true } = settings
  // 이전 버전에서 저장한 긴 소수는 표시만 줄이고 실제 가사 크기와 저장값은 유지한다.
  const displaySize = Number(fontSize.toFixed(1))
  const wake = useScreenWakeLock(keepScreenOn)
  const wakeDescription = useId()
  const WakeIcon = wake === 'active' ? Sun : wake === 'off' ? SunMoon : SunDim
  const OriginalIcon = showOriginal ? Eye : EyeOff

  return (
    <footer className="viewer-controls" aria-label="가사 보기 설정">
      <div className="viewer-size">
        <button
          type="button"
          disabled={fontSize <= FONT_SIZE_MIN}
          aria-label="글자 작게"
          onClick={() => onChange({ fontSize: Math.max(FONT_SIZE_MIN, fontSize - 2) })}
        >
          A−
        </button>
        <span className="tabular-nums" aria-live="polite" aria-atomic="true">
          {displaySize}<span className="text-[11px] font-medium text-zinc-400">px</span>
        </span>
        <button
          type="button"
          disabled={fontSize >= FONT_SIZE_MAX}
          aria-label="글자 크게"
          onClick={() => onChange({ fontSize: Math.min(FONT_SIZE_MAX, fontSize + 2) })}
        >
          A+
        </button>
      </div>
      <div className="viewer-options">
        <button
          type="button"
          aria-label="원문 표시"
          aria-pressed={showOriginal}
          onClick={() => onChange({ showOriginal: !showOriginal })}
        >
          <OriginalIcon size={20} aria-hidden="true" />
          <span>{showOriginal ? '원문 표시' : '원문 숨김'}</span>
        </button>
        <button
          type="button"
          aria-label="발음 강조"
          aria-pressed={autoStyleLyrics}
          onClick={() => onChange({ autoStyleLyrics: !autoStyleLyrics })}
        >
          <Highlighter size={20} aria-hidden="true" />
          <span>발음 강조</span>
        </button>
        <button
          type="button"
          aria-label="화면 유지"
          aria-pressed={wake === 'active' || wake === 'requesting'}
          aria-describedby={wakeDescription}
          disabled={wake === 'unsupported'}
          onClick={() => onChange({ keepScreenOn: !keepScreenOn })}
        >
          <WakeIcon size={20} aria-hidden="true" />
          <span>{WAKE_LABEL[wake]}</span>
        </button>
        <span id={wakeDescription} className="sr-only" aria-live="polite">{WAKE_DESCRIPTION[wake]}</span>
      </div>
    </footer>
  )
}
