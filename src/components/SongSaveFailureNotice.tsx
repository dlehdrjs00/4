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

/**
 * 곡 폼이 저장하지 못한 이유.
 * - storage: 저장소(saveSong)가 쓰기를 거부했다. message는 저장소가 돌려준 한국어 안내다.
 * - conflict: 수정 폼을 연 뒤 다른 탭이나 창에서 같은 칸을 다르게 고쳐 저장했다. 먼저 저장된 내용을 덮어쓰지 않도록 폼이
 *   저장을 부르지 않았다(src/lib/songForm.ts의 planSongUpdate). fieldLabels는 겹친 칸의 레이블이다(폼 순서).
 */
export type SongSaveFailure =
  | { kind: 'storage'; error: StorageErrorCode; message: string }
  | { kind: 'conflict'; fieldLabels: readonly string[] }

/** 충돌 안내 본문. 저장소를 거치지 않으므로 저장소 안내(message) 없이 이 문장만 보인다 */
function conflictDetail(fieldLabels: readonly string[]): string {
  return (
    `이 화면을 연 뒤 다른 탭이나 창에서 같은 칸을 다르게 고쳐 저장했어요(겹친 칸: ${fieldLabels.join(', ')}). ` +
    '먼저 저장된 내용을 덮어쓰지 않도록 저장하지 않았어요. ' +
    '입력한 내용은 화면에 그대로 있으니 필요하면 복사해 두고, 곡을 다시 열어 바뀐 내용을 확인해 주세요.'
  )
}

/**
 * 곡 저장 실패 안내. 저장하지 못했을 때만 렌더링한다(role="alert"라 나타나는 순간 보조기기가 읽는다).
 * 저장소 실패와 다른 탭과의 충돌이 같은 모양·같은 제목 줄을 쓴다. 둘 다 입력은 화면에 남고 저장값은 그대로다.
 * 같은 실패가 다시 나도 다시 읽히도록 곡 폼은 제출할 때마다 이 안내를 지웠다가 새로 그린다.
 */
export default function SongSaveFailureNotice({ failure }: { failure: SongSaveFailure }) {
  return (
    <div
      role="alert"
      // 한국어 안내문이 어절 중간에서 끊기지 않게 한다(break-keep = word-break: keep-all)
      className="rounded-2xl border border-red-400/30 bg-red-400/10 px-5 py-4 text-left break-keep"
    >
      <p className="font-semibold text-red-100">저장하지 못했어요</p>
      <p className="mt-1 text-sm leading-relaxed text-red-100/85">
        {failure.kind === 'storage' ? (
          <>
            {failure.message} {NEXT_STEP[failure.error]}
          </>
        ) : (
          conflictDetail(failure.fieldLabels)
        )}
      </p>
    </div>
  )
}
