import type { MouseEvent } from 'react'
import { X } from 'lucide-react'
import type { StorageErrorCode } from '../types/song.ts'
import { SONG_ACTION_FAILURE_TITLE, songActionFailureDetail } from '../lib/songActionFailureText.ts'
import type { SongAction } from '../lib/songActionFailureText.ts'

/** 뷰어 헤더에서 저장소에 쓰는 동작 */
export type ViewerAction = SongAction

interface ViewerActionFailureNoticeProps {
  /** 알림 내용 요소의 id. 실패한 동작의 헤더 버튼이 aria-describedby로 가리킨다 */
  id: string
  action: ViewerAction
  error: StorageErrorCode
  /** 저장소(toggleFavorite·deleteSong)가 돌려준 한국어 안내 */
  message: string
  onDismiss: (event: MouseEvent<HTMLButtonElement>) => void
}

/**
 * 뷰어의 즐겨찾기·삭제 쓰기 실패 안내. 실패했을 때만 렌더링한다(빈 role="alert"를 두지 않는다).
 *
 * 왜 가사 위에 겹쳐 띄우는가: 헤더와 가사 사이나 가사 본문 안에 끼워 넣으면 가사 영역이 그만큼 줄거나 밀려,
 * 읽던 줄이 화면에서 움직인다. 뷰어 아래쪽에 겹쳐 두면 가사 본문의 크기·스크롤 위치가 그대로다.
 * 가사 끝에는 화면 높이의 35% 여백(lyrics-scroll-end)이 있어 마지막 줄도 안내 위로 올려 읽을 수 있다.
 * 사라지는 시간을 두지 않는다(읽기 전에 사라지지 않게). 닫기 버튼으로 닫거나, 다음 동작이 성공하면 사라진다.
 */
export default function ViewerActionFailureNotice({
  id,
  action,
  error,
  message,
  onDismiss,
}: ViewerActionFailureNoticeProps) {
  return (
    // 바깥 상자는 누름을 통과시키고(pointer-events-none) 안내 상자만 누를 수 있다. 아래쪽 안전 영역(홈 인디케이터) 위에 둔다
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 px-3 pb-[calc(env(safe-area-inset-bottom,0px)_+_0.75rem)]">
      {/* 가사 위에 겹치므로 불투명한 앱 배경을 깔고 그 위에 목록의 실패 안내와 같은 붉은 상자를 그린다 */}
      <div className="pointer-events-auto rounded-2xl bg-app-bg shadow-lg shadow-black/60">
        <div className="flex items-start gap-1 rounded-2xl border border-red-300/30 bg-red-400/10 py-2 pr-1 pl-4">
          {/* 알림 내용만 role="alert"로 읽히게 닫기 버튼은 밖에 둔다 */}
          <div id={id} role="alert" className="min-w-0 flex-1 py-1.5 break-keep wrap-anywhere">
            {/* 제목·본문 문구는 목록 별 실패 안내와 같은 원천(songActionFailureText)에서 가져온다 */}
            <p className="font-semibold text-red-100">{SONG_ACTION_FAILURE_TITLE[action]}</p>
            <p className="mt-1 text-sm leading-relaxed text-red-100/80">{songActionFailureDetail(action, error, message)}</p>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="안내 닫기"
            className="flex size-12 shrink-0 items-center justify-center rounded-full text-red-100/80 transition-colors hover:bg-white/10 hover:text-red-50 focus-visible:outline-2 focus-visible:-outline-offset-2 outline-app-focus active:bg-white/15"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
      </div>
    </div>
  )
}
