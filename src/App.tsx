import { useState } from 'react'
import { useRoute, useRouteEntryIdx } from './router.ts'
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
  // 화면이 보여 주는 기록 항목의 순번. 같은 주소라도 다른 기록 항목이면 다르다(아래 폼 key에 쓴다)
  const entryIdx = useRouteEntryIdx()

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

  // key: 다른 곡·다른 폼으로 바뀌면 새로 마운트해 그 곡의 값으로 다시 읽고, 폼 입력·이탈 확인 상태도 새로 시작한다.
  // 폼 key에는 기록 항목 순번도 넣는다. 같은 주소의 다른 기록 항목(기록 목록에서 고른 앞선 '#/new' 등)에 도착해도
  // 그 항목의 폼으로 새로 시작해야 하기 때문이다(신규는 빈 값, 수정은 그때 저장된 곡). 경로만 넣으면 폼이 그대로 쓰여
  // '나가기'로 버린 초안이 보이고, 그때 꺼진 이탈 확인(useLeaveGuard의 disarm)이 남아 그곳에서 쓴 새 초안이 뒤로가기
  // 한 번에 확인 없이 사라진다. 막은 이동('머무르기')과 같은 주소 다시 열기는 순번이 그대로라 초안이 남는다.
  // 막은 이동을 되돌리는 중에 다른 항목에 또 도착해도(주 스레드가 바쁜 동안 두 번 누른 뒤로가기 등) 폼이 막는 동안은
  // 라우터가 확정 항목을 바꾸지 않으므로(다시 막기·멈춤, router.ts) 순번이 그대로라 초안이 남는다.
  // 뷰어·목록은 항목마다 새로 시작할 초안이 없어 순번을 넣지 않는다
  let page
  switch (route.name) {
    case 'song':
      page = <SongViewerPage key={route.songId} songId={route.songId} />
      break
    case 'new':
      page = <SongFormPage key={`new@${entryIdx}`} mode="new" />
      break
    case 'edit':
      page = <SongFormPage key={`edit:${route.songId}@${entryIdx}`} mode="edit" songId={route.songId} />
      break
    case 'list':
      page = <SongListPage focusSongId={lastSongId} filter={filter} onFilterChange={setFilter} />
      break
  }

  return <div className={rootClassName}>{page}</div>
}
