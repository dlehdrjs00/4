import type { StorageErrorCode } from '../types/song.ts'

/**
 * 저장소 안내(message) 뒤에 덧붙이는 맥락. 무엇이 그대로 남았고 사용자가 무엇을 할 수 있는지 알린다.
 * 실패해도 폼은 입력값·주소·화면을 그대로 두므로(곡 폼이 재시도·취소를 받는다) 모든 경우에 입력이 남았다고 알린다.
 */
const NEXT_STEP: Record<StorageErrorCode, string> = {
  'invalid-input': '입력한 내용은 화면에 그대로 있어요. 확인한 뒤 다시 저장해 주세요.',
  // 수정 저장에서만 생긴다(신규 저장은 ID가 없어 not-found가 나지 않는다). 저장소는 없는 ID를 새 곡으로 만들지 않는다
  'not-found':
    '수정하던 곡이 다른 곳에서 삭제됐을 수 있어요. 새 곡으로 저장하지 않았고, 입력한 내용은 화면에 그대로 있으니 필요하면 복사해 두세요.',
  corrupted:
    '원본 데이터는 지우지 않고 그대로 보존하고 있어요. 입력한 내용은 화면에 그대로 있으니 필요하면 복사해 두세요.',
  unavailable:
    '입력한 내용은 화면에 그대로 있어요. 사생활 보호 모드이거나 사이트 데이터 저장이 차단돼 있는지 확인한 뒤 다시 저장해 주세요.',
  'write-failed': '입력한 내용은 화면에 그대로 있어요. 다시 저장해 주세요.',
}

interface SongSaveFailureNoticeProps {
  error: StorageErrorCode
  /** 저장소(saveSong)가 돌려준 한국어 안내 */
  message: string
}

/**
 * 곡 저장(saveSong) 실패 안내. 실패했을 때만 렌더링한다(role="alert"라 나타나는 순간 보조기기가 읽는다).
 * 같은 실패가 다시 나도 다시 읽히도록 곡 폼은 제출할 때마다 이 안내를 지웠다가 새로 그린다.
 */
export default function SongSaveFailureNotice({ error, message }: SongSaveFailureNoticeProps) {
  return (
    <div
      role="alert"
      // 한국어 안내문이 어절 중간에서 끊기지 않게 한다(break-keep = word-break: keep-all)
      className="rounded-2xl border border-red-400/30 bg-red-400/10 px-5 py-4 text-left break-keep"
    >
      <p className="font-semibold text-red-100">저장하지 못했어요</p>
      <p className="mt-1 text-sm leading-relaxed text-red-100/85">
        {message} {NEXT_STEP[error]}
      </p>
    </div>
  )
}
