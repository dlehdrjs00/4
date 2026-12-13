import { memo, useMemo } from 'react'
import { parseLyrics } from '../lib/lyrics.ts'
import type { AppSettings } from '../types/song.ts'

interface LyricsProps extends Pick<AppSettings, 'fontSize' | 'showOriginal' | 'autoStyleLyrics'> {
  lyrics: string
  onRestore: () => void
}

// 원문은 저장된 그대로 두고 표시할 때만 줄을 나눈다. 줄 번호를 키로 써서 원문을 숨겨도 발음 줄을 유지한다.
export default memo(function Lyrics({ lyrics, fontSize, showOriginal, autoStyleLyrics, onRestore }: LyricsProps) {
  const lines = useMemo(() => parseLyrics(lyrics), [lyrics])

  if (!showOriginal && !lines.some(({ kind }) => kind === 'pronunciation' || kind === 'neutral')) {
    return (
      <div className="flex flex-col items-center gap-5 px-5 py-8 text-center break-keep wrap-anywhere">
        <p>원문 숨김이 켜져 있어 표시할 발음 가사가 없습니다.</p>
        <button
          type="button"
          className="min-h-12 rounded-full bg-app-focus px-5 font-semibold text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-2 outline-app-focus"
          onClick={onRestore}
        >
          원문 다시 보기
        </button>
      </div>
    )
  }

  return (
    <div className="lyrics-scroll-end px-5 pt-6">
      <p className="lyrics-text" data-emphasis={autoStyleLyrics} style={{ fontSize: `${fontSize}px` }}>
        {lines.map(({ text, kind, ending }, index) =>
          !showOriginal && kind === 'original' ? null : (
            <span
              key={index}
              className="lyric-line"
              data-kind={kind}
              data-line-index={index}
              lang={kind === 'original' ? 'ja' : undefined}
            >{text + ending}</span>
          ),
        )}
      </p>
    </div>
  )
})
