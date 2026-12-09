import { useState } from 'react'
import { useRoute } from './router.ts'
import SongListPage from './pages/SongListPage.tsx'
import SongViewerPage from './pages/SongViewerPage.tsx'

/**
 * 앱 루트. 모바일 폭(최대 28rem)으로 화면 가운데에 둔다(데스크톱도 같은 폭).
 * 해시 경로에 따라 목록과 뷰어 중 하나를 보여 준다.
 */
export default function App() {
  const route = useRoute()

  // 마지막으로 연 곡 ID. 목록으로 돌아왔을 때 그 곡 카드에 포커스를 돌려준다
  // (렌더링 중에 이전 값과 비교해 갱신하는 React 권장 방식)
  const [lastSongId, setLastSongId] = useState<string | null>(null)
  if (route.name === 'song' && route.songId !== lastSongId) {
    setLastSongId(route.songId)
  }

  // 뷰어에서는 루트를 화면 높이에 고정하고 넘침을 숨겨 문서 전체가 스크롤되지 않게 한다(가사 영역만 스크롤).
  // Tailwind가 소스에서 클래스 이름을 찾을 수 있게 클래스는 문자열로 온전히 적는다
  const rootClassName =
    route.name === 'song'
      ? 'w-full max-w-md mx-auto min-h-dvh h-dvh overflow-hidden'
      : 'w-full max-w-md mx-auto min-h-dvh'

  return (
    <div className={rootClassName}>
      {route.name === 'song' ? (
        <SongViewerPage key={route.songId} songId={route.songId} />
      ) : (
        <SongListPage focusSongId={lastSongId} />
      )}
    </div>
  )
}
