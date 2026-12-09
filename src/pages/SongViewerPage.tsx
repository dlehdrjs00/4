import { useEffect, useRef, useState } from 'react'
import { ChevronLeft } from 'lucide-react'
import { getSettings, getSongById, getSongLoadStatus } from '../storage/songStorage.ts'
import type { SongLoadStatus } from '../storage/songStorage.ts'
import { goBackToList } from '../router.ts'
import { useDocumentTitle } from '../documentTitle.ts'
import { focusAfterNavigation } from '../focusAfterNavigation.ts'
import LoadProblemNotice from '../components/LoadProblemNotice.tsx'

interface SongViewerPageProps {
  songId: string
}

/**
 * 가사 뷰어 화면. 화면 높이(h-dvh)에 고정하고 가사 본문만 세로로 스크롤해,
 * 가사를 끝까지 내려도 상단 헤더의 뒤로가기 버튼이 항상 보이고 눌린다.
 */
export default function SongViewerPage({ songId }: SongViewerPageProps) {
  // App이 곡 ID를 key로 넘기므로 곡이 바뀌면 새로 마운트된다. 들어올 때 한 번 읽는다.
  // 곡이 없으면 저장소 읽기 상태로 '없는 곡'과 '데이터를 읽지 못함'을 구분한다.
  const [{ song, loadStatus }] = useState(() => {
    const found = getSongById(songId)
    const status: SongLoadStatus = found ? 'ok' : getSongLoadStatus()
    return { song: found, loadStatus: status }
  })
  // 글자 크기 조절 UI는 다음 단계에서 만든다. 지금은 저장된 설정(기본 22px)을 그대로 쓴다
  const [fontSize] = useState(() => getSettings().fontSize)
  const lyricsRef = useRef<HTMLElement>(null)
  const notFoundBackRef = useRef<HTMLButtonElement>(null)

  const title = song ? song.title.trim() || '제목 없음' : undefined
  useDocumentTitle(title ?? '곡을 찾을 수 없어요')

  useEffect(() => {
    // 키보드로 바로 가사를 스크롤(↑↓·Space·PageDown)하거나 목록으로 돌아갈 수 있게 포커스를 옮긴다
    focusAfterNavigation(lyricsRef.current ?? notFoundBackRef.current, { preventScroll: true })
  }, [])

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <header className="flex shrink-0 items-center gap-1 border-b border-white/10 pt-[env(safe-area-inset-top,0px)] pr-4 pl-1">
        {/* 터치 영역 48px. 포커스 링 색을 평소에도 지정하는 이유는 SongCard 주석 참고 */}
        <button
          type="button"
          onClick={goBackToList}
          aria-label="목록으로 돌아가기"
          className="my-1 flex size-12 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-white/10 focus-visible:outline-2 outline-app-focus active:bg-white/15"
        >
          <ChevronLeft aria-hidden="true" className="size-7" />
        </button>
        {title !== undefined && (
          <h1 className="min-w-0 flex-1 truncate text-lg font-semibold">{title}</h1>
        )}
      </header>

      {song ? (
        <main
          ref={lyricsRef}
          tabIndex={0}
          aria-label="가사"
          className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-app-focus/60"
        >
          <div className="lyrics-scroll-end px-5 pt-6">
            {song.lyrics.trim() === '' ? (
              <p className="text-zinc-400">가사가 없어요</p>
            ) : (
              // 일반 텍스트로 넣는다(HTML로 해석하지 않음). 줄바꿈·들여쓰기·빈 줄은 .lyrics-text가 그대로 보인다
              <p className="lyrics-text leading-[1.7]" style={{ fontSize: `${fontSize}px` }}>
                {song.lyrics}
              </p>
            )}
          </div>
        </main>
      ) : (
        // 안쪽을 m-auto로 가운데 두면 낮은 화면(가로 모드 등)에서 넘쳐도 위쪽이 잘리지 않고 스크롤된다
        <main className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pt-6 pb-[calc(env(safe-area-inset-bottom,0px)_+_4rem)]">
          <div className="m-auto flex flex-col items-center gap-3 text-center">
            <h1 className="text-xl font-semibold">곡을 찾을 수 없어요</h1>
            {loadStatus === 'ok' ? (
              <p className="text-zinc-400">삭제되었거나 주소가 잘못되었을 수 있어요.</p>
            ) : (
              <LoadProblemNotice status={loadStatus} />
            )}
            <button
              ref={notFoundBackRef}
              type="button"
              onClick={goBackToList}
              className="mt-3 min-h-12 rounded-full bg-white/10 px-6 font-semibold transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 outline-app-focus active:bg-white/20"
            >
              목록으로 돌아가기
            </button>
          </div>
        </main>
      )}
    </div>
  )
}
