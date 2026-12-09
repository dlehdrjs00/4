import { useState } from 'react'
import { useRoute } from './router.ts'
import { useGhostClickGuard } from './useGhostClickGuard.ts'
import { EMPTY_FILTER } from './lib/songFilter.ts'
import type { SongFilter } from './lib/songFilter.ts'
import SongListPage from './pages/SongListPage.tsx'
import SongViewerPage from './pages/SongViewerPage.tsx'
import SongFormPage from './pages/SongFormPage.tsx'

/**
 * 앱 루트. 모바일 폭(최대 28rem)으로 화면 가운데에 둔다(데스크톱도 같은 폭).
 * 해시 경로에 따라 목록·뷰어·곡 추가 폼·곡 수정 폼 중 하나를 보여 준다.
 */
export default function App() {
  const route = useRoute()

  // 화면을 바꾸는 버튼을 빠르게 두 번 눌렀을 때 두 번째 입력이 바뀐 화면의 다른 버튼을 누르지 않게 한다
  // (저장 더블 탭 → 새 곡 뷰어의 '곡 삭제' 등). 이유와 기준은 useGhostClickGuard 참고
  useGhostClickGuard()

  // 목록의 검색어·즐겨찾기만 보기. 뷰어·폼에 다녀와도 그대로 있도록 목록 화면 대신 App이 보관한다.
  // 표시용 상태라 저장하지 않는다(새로고침하면 초기화)
  const [filter, setFilter] = useState<SongFilter>(EMPTY_FILTER)

  // 마지막으로 연 곡 ID(뷰어·수정 폼). 목록으로 돌아왔을 때 그 곡 카드에 포커스를 돌려준다
  // (렌더링 중에 이전 값과 비교해 갱신하는 React 권장 방식)
  const [lastSongId, setLastSongId] = useState<string | null>(null)
  const routeSongId = route.name === 'song' || route.name === 'edit' ? route.songId : null
  if (routeSongId !== null && routeSongId !== lastSongId) {
    setLastSongId(routeSongId)
  }

  // 뷰어에서는 루트를 화면 높이에 고정하고 넘침을 숨겨 문서 전체가 스크롤되지 않게 한다(가사 영역만 스크롤).
  // Tailwind가 소스에서 클래스 이름을 찾을 수 있게 클래스는 문자열로 온전히 적는다
  const rootClassName =
    route.name === 'song'
      ? 'w-full max-w-md mx-auto min-h-dvh h-dvh overflow-hidden'
      : 'w-full max-w-md mx-auto min-h-dvh'

  // key: 다른 곡·다른 폼으로 바뀌면 새로 마운트해 그 곡의 값으로 다시 읽고, 폼 입력·이탈 확인 상태도 새로 시작한다
  let page
  switch (route.name) {
    case 'song':
      page = <SongViewerPage key={route.songId} songId={route.songId} />
      break
    case 'new':
      page = <SongFormPage key="new" mode="new" />
      break
    case 'edit':
      page = <SongFormPage key={`edit:${route.songId}`} mode="edit" songId={route.songId} />
      break
    case 'list':
      page = <SongListPage focusSongId={lastSongId} filter={filter} onFilterChange={setFilter} />
      break
  }

  return <div className={rootClassName}>{page}</div>
}
