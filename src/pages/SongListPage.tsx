import { useEffect, useRef, useState } from 'react'
import { ListMusic } from 'lucide-react'
import { getSongLoadStatus, getSongs } from '../storage/songStorage.ts'
import { openSongFromList } from '../router.ts'
import { APP_NAME, useDocumentTitle } from '../documentTitle.ts'
import { focusAfterNavigation } from '../focusAfterNavigation.ts'
import SongCard from '../components/SongCard.tsx'
import LoadProblemNotice from '../components/LoadProblemNotice.tsx'

interface SongListPageProps {
  /** 뷰어에서 돌아왔을 때 이 ID의 곡 카드에 포커스를 돌려준다(키보드로 이어서 고를 수 있게) */
  focusSongId: string | null
}

/** 곡 목록 화면 */
export default function SongListPage({ focusSongId }: SongListPageProps) {
  // 목록에 들어올 때마다 저장소에서 새로 읽는다. 첫 실행이면 getSongs가 샘플 두 곡을 기록한다.
  // 손상·접근 불가 상태면 getSongs는 빈 배열을 돌려주므로 읽기 상태를 함께 확인해 안내를 고른다.
  const [{ songs, loadStatus }] = useState(() => {
    const loadedSongs = getSongs()
    return { songs: loadedSongs, loadStatus: getSongLoadStatus() }
  })
  const listRef = useRef<HTMLUListElement>(null)

  useDocumentTitle()

  useEffect(() => {
    if (focusSongId === null) return
    const cards = listRef.current?.querySelectorAll<HTMLAnchorElement>('a[data-song-id]') ?? []
    for (const card of cards) {
      if (card.dataset.songId === focusSongId) {
        focusAfterNavigation(card)
        break
      }
    }
  }, [focusSongId])

  return (
    <>
      <header className="px-5 pt-[calc(env(safe-area-inset-top,0px)_+_1.5rem)] pb-4">
        <h1 className="text-2xl font-bold tracking-tight">{APP_NAME}</h1>
      </header>

      <main className="px-4 pb-[calc(env(safe-area-inset-bottom,0px)_+_2rem)]">
        {loadStatus !== 'ok' && <LoadProblemNotice status={loadStatus} />}

        {songs.length > 0 ? (
          // list-style: none인 목록은 Safari(VoiceOver)가 목록으로 알리지 않으므로 role="list"를 명시한다
          <ul ref={listRef} role="list" aria-label="곡 목록" className="flex flex-col gap-3">
            {songs.map((song) => (
              <li key={song.id}>
                <SongCard song={song} onOpen={openSongFromList} />
              </li>
            ))}
          </ul>
        ) : (
          loadStatus === 'ok' && (
            <div className="flex flex-col items-center gap-3 px-6 pt-20 text-center text-zinc-400">
              <ListMusic aria-hidden="true" className="size-10 text-zinc-500" />
              <p className="text-lg">저장된 곡이 없어요</p>
            </div>
          )
        )}
      </main>
    </>
  )
}
