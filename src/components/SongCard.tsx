import type { MouseEvent } from 'react'
import { Star } from 'lucide-react'
import type { Song } from '../types/song.ts'
import { isBlank } from '../lib/text.ts'
import { songHash } from '../router.ts'
import NumberBadge from './NumberBadge.tsx'

interface SongCardProps {
  song: Song
  /** 카드를 선택했을 때(탭·클릭·키보드 Enter) 호출한다 */
  onOpen: (songId: string) => void
  /**
   * 별 버튼을 눌렀을 때(탭·클릭·키보드 Enter·Space) 호출한다. 저장과 화면 갱신은 목록 화면이 한다.
   * event는 포커스 처리에 쓴다(누른 버튼, 키보드로 눌렀는지).
   */
  onToggleFavorite: (songId: string, event: MouseEvent<HTMLButtonElement>) => void
}

// list-scroll-margin(index.css): 키보드로 카드·별에 포커스를 옮겨 브라우저가 스크롤할 때 목록 화면의 위쪽 고정
// 검색창·오른쪽 아래 '곡 추가' 버튼에 가리지 않게 하는 스크롤 여백.
// Tailwind가 소스에서 클래스 이름을 찾을 수 있게 클래스는 문자열로 온전히 적는다
const LINK_CLASS =
  'list-scroll-margin block rounded-2xl bg-app-surface py-4 pr-16 pl-5 ring-1 ring-white/5 transition-colors hover:bg-app-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 outline-app-focus active:bg-app-surface-active'

const STAR_BUTTON_CLASS =
  'list-scroll-margin absolute top-1/2 right-2 flex size-12 -translate-y-1/2 items-center justify-center rounded-full transition-colors hover:bg-white/10 focus-visible:outline-2 outline-app-focus active:bg-white/15'

/**
 * 목록의 곡 카드: 뷰어로 가는 링크와 그 오른쪽의 별(즐겨찾기) 버튼.
 *
 * 링크와 별 버튼은 형제 요소다. 링크 안에 버튼을 넣으면 HTML상 잘못된 중첩이고, 별을 누를 때 뷰어가 열리거나
 * 화면 읽기 프로그램이 둘을 한 요소로 읽는다. 별 버튼은 링크 위에 겹쳐 두되(링크의 오른쪽 여백 pr-16 자리)
 * 링크 밖에 있으므로 별의 터치·Enter·Space는 링크를 누르지 않는다.
 *
 * 링크: 카드 전체(별 자리 포함)가 눌림 영역이고 Tab으로 이동해 Enter로 연다. 제목과, 값이 있는 가수·노래방 번호를 보인다.
 * 별 버튼: 이름 '<곡 제목>, <가수> 즐겨찾기'(가수가 없으면 '<곡 제목> 즐겨찾기'), aria-pressed로 켜짐·꺼짐을 알린다.
 * 제목이 같은 곡(커버곡 등)도 화면 읽기 프로그램의 버튼 목록에서 서로 구분되게 가수를 넣는다.
 * 채운 별/빈 별로 모양도 달라 색에만 기대지 않는다.
 */
export default function SongCard({ song, onOpen, onToggleFavorite }: SongCardProps) {
  // 저장소는 제목이 비어 있는(공백·보이지 않는 문자뿐) 곡을 손상으로 보고 목록에 내보내지 않으므로 제목은 항상 있다.
  // 양끝 공백은 화면에서 어차피 보이지 않으므로 별 버튼 이름을 만들 때 깔끔하게 지운다
  const title = song.title.trim()
  const artist = song.artist.trim()
  // 가수가 있는지는 저장소·곡 폼과 같은 isBlank 기준으로 본다(공백·보이지 않는 문자뿐이면 없음).
  // 카드에 보이는 가수와 별 버튼 이름이 같은 기준을 써서, 보이지 않는 가수가 이름에만 들어가는 일이 없게 한다
  const hasArtist = !isBlank(song.artist)
  const starLabel = hasArtist ? `${title}, ${artist} 즐겨찾기` : `${title} 즐겨찾기`
  const tjNumber = song.tjNumber?.trim() ?? ''
  const kyNumber = song.kyNumber?.trim() ?? ''

  function handleOpen(event: MouseEvent<HTMLAnchorElement>) {
    // 수정키를 누른 클릭(새 탭에서 열기 등)은 브라우저 기본 동작에 맡긴다. 새 탭은 해시 주소로 뷰어를 바로 연다
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return
    }
    event.preventDefault()
    onOpen(song.id)
  }

  function handleToggle(event: MouseEvent<HTMLButtonElement>) {
    // 별은 링크 밖에 있어 링크를 누르지 않지만, 카드를 감싼 요소에 클릭 처리가 생겨도 뷰어가 열리지 않게 전파를 막는다
    event.stopPropagation()
    onToggleFavorite(song.id, event)
  }

  // 포커스 링 색(outline-app-focus)은 평소에도 지정해 둔다(링은 focus-visible일 때만 그려진다).
  // transition-colors가 outline-color도 전환하므로 포커스 때만 색을 주면 링이 흰색에서 파란색으로 번진다
  return (
    <div className="relative">
      <a href={songHash(song.id)} data-song-id={song.id} onClick={handleOpen} className={LINK_CLASS}>
        {/* break-keep: 한국어 제목이 어절 중간에서 끊기지 않게 한다. wrap-anywhere: 공백 없는 긴 제목(일본어 등)은 어디서든 줄바꿈 */}
        <span className="block text-lg leading-snug font-semibold break-keep wrap-anywhere">{title}</span>
        {hasArtist && (
          <span className="mt-1 block text-sm text-zinc-400 break-keep wrap-anywhere">{artist}</span>
        )}
        {(tjNumber !== '' || kyNumber !== '') && (
          <span className="mt-3 flex flex-wrap gap-2">
            {tjNumber !== '' && <NumberBadge source="tj" number={tjNumber} />}
            {kyNumber !== '' && <NumberBadge source="ky" number={kyNumber} />}
          </span>
        )}
      </a>
      <button
        type="button"
        aria-label={starLabel}
        aria-pressed={song.isFavorite}
        // 목록 화면이 별을 누른 뒤 포커스를 이어 줄 버튼을 찾는 데 쓴다(카드 링크의 data-song-id와 이름을 달리해 섞이지 않게 한다)
        data-favorite-for={song.id}
        onClick={handleToggle}
        className={`${STAR_BUTTON_CLASS} ${song.isFavorite ? 'text-amber-300' : 'text-zinc-400 hover:text-zinc-200'}`}
      >
        <Star aria-hidden="true" className={song.isFavorite ? 'size-6 fill-current' : 'size-6'} />
      </button>
    </div>
  )
}
