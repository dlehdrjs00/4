import type { MouseEvent } from 'react'
import { ChevronRight } from 'lucide-react'
import type { Song } from '../types/song.ts'
import { songHash } from '../router.ts'
import NumberBadge from './NumberBadge.tsx'

interface SongCardProps {
  song: Song
  /** 카드를 선택했을 때(탭·클릭·키보드 Enter) 호출한다 */
  onOpen: (songId: string) => void
}

/**
 * 목록의 곡 카드. 카드 전체가 뷰어 주소로 가는 링크라서 Tab으로 이동하고 Enter로 열 수 있다.
 * 제목과, 값이 있는(공백뿐이 아닌) 가수·노래방 번호만 표시한다.
 */
export default function SongCard({ song, onOpen }: SongCardProps) {
  const title = song.title.trim() || '제목 없음'
  const artist = song.artist.trim()
  const tjNumber = song.tjNumber?.trim() ?? ''
  const kyNumber = song.kyNumber?.trim() ?? ''

  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    // 수정키를 누른 클릭(새 탭에서 열기 등)은 브라우저 기본 동작에 맡긴다. 새 탭은 해시 주소로 뷰어를 바로 연다
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return
    }
    event.preventDefault()
    onOpen(song.id)
  }

  // 포커스 링 색(outline-app-focus)은 평소에도 지정해 둔다(링은 focus-visible일 때만 그려진다).
  // transition-colors가 outline-color도 전환하므로 포커스 때만 색을 주면 링이 흰색에서 파란색으로 번진다
  return (
    <a
      href={songHash(song.id)}
      data-song-id={song.id}
      onClick={handleClick}
      className="flex items-center gap-3 rounded-2xl bg-app-surface px-5 py-4 ring-1 ring-white/5 transition-colors hover:bg-app-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 outline-app-focus active:bg-app-surface-active"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-lg leading-snug font-semibold wrap-anywhere">{title}</span>
        {artist !== '' && (
          <span className="mt-1 block text-sm text-zinc-400 wrap-anywhere">{artist}</span>
        )}
        {(tjNumber !== '' || kyNumber !== '') && (
          <span className="mt-3 flex flex-wrap gap-2">
            {tjNumber !== '' && <NumberBadge source="tj" number={tjNumber} />}
            {kyNumber !== '' && <NumberBadge source="ky" number={kyNumber} />}
          </span>
        )}
      </span>
      <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-zinc-500" />
    </a>
  )
}
