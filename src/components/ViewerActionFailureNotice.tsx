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
 * 읽던 줄이 화면에서 움직인다. 가사 영역 아래쪽에 겹쳐 두면 가사 본문의 크기·스크롤 위치가 그대로다.
 * 가사 끝에는 가사 영역 높이의 35% 여백(lyrics-scroll-end)이 있어 마지막 줄도 안내 위로 올려 읽을 수 있다
 * (글자를 키운 작은 화면에서 안내가 그보다 높으면 닫고 읽는다).
 *
 * 왜 가사 영역 안에만 그리는가: 부모인 가사 영역 상자(SongViewer, relative)의 아래쪽에 붙이고 높이를 그 상자 안으로
 * 제한한다(max-h-full). 뷰어 전체를 기준으로 아래에서 위로 자라게 두면, 글자를 키운 작은 화면(글자 2배 320x568 등)에서는
 * 안내가 화면보다 높아져 헤더 버튼(목록 복귀 포함)을 모두 덮고 위쪽 '안내 닫기'까지 화면 밖으로 나가 닫을 수도 없었다.
 * 본문이 상자보다 길면 본문(role="alert")만 안에서 세로로 스크롤하고, 닫기 버튼은 스크롤 밖 오른쪽 위에 두어 늘 보이고 눌린다.
 *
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
    // 바깥 상자는 누름을 통과시키고(pointer-events-none) 안내 상자만 누를 수 있다. 아래쪽 안전 영역(홈 인디케이터) 위에 둔다.
    // max-h-full: 가사 영역 상자보다 높아지지 않는다. 위쪽 여백(pt-3)은 안내가 그 높이를 다 채워도 헤더 경계선에 붙지 않게 한다.
    // flex-col과 안쪽의 min-h-0: 안내 상자·붉은 상자가 그 높이에 맞춰 줄어들어야 본문이 넘칠 때 본문 안에서 스크롤된다
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex max-h-full flex-col px-3 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)_+_0.75rem)]">
      {/* 가사 위에 겹치므로 불투명한 앱 배경을 깔고 그 위에 목록의 실패 안내와 같은 붉은 상자를 그린다 */}
      <div className="pointer-events-auto flex min-h-0 flex-col rounded-2xl bg-app-bg shadow-lg shadow-black/60">
        {/* 본문 칸이 붉은 상자 높이만큼 늘어나야(기본 stretch) 줄어든 높이 안에서 스크롤된다. 닫기 버튼은 위에 붙인다(self-start) */}
        <div className="flex min-h-0 gap-1 rounded-2xl border border-red-300/30 bg-red-400/10 py-2 pr-1 pl-4">
          {/* 알림 내용만 role="alert"로 읽히게 닫기 버튼은 밖에 둔다. 넘치면 이 안에서만 세로로 스크롤한다 */}
          <div
            id={id}
            role="alert"
            className="min-w-0 flex-1 overflow-y-auto overscroll-y-contain py-1.5 break-keep wrap-anywhere"
          >
            {/* 제목·본문 문구는 목록 별 실패 안내와 같은 원천(songActionFailureText)에서 가져온다 */}
            <p className="font-semibold text-red-100">{SONG_ACTION_FAILURE_TITLE[action]}</p>
            <p className="mt-1 text-sm leading-relaxed text-red-100/80">{songActionFailureDetail(action, error, message)}</p>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="안내 닫기"
            className="flex size-12 shrink-0 items-center justify-center self-start rounded-full text-red-100/80 transition-colors hover:bg-white/10 hover:text-red-50 focus-visible:outline-2 focus-visible:-outline-offset-2 outline-app-focus active:bg-white/15"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
      </div>
    </div>
  )
}
