/**
 * 곡 하나에 바로 쓰는 동작의 실패 안내 문구. 목록 카드의 별(SongListPage의 ToggleFailureNotice)과 뷰어 헤더의
 * 즐겨찾기·삭제(ViewerActionFailureNotice)가 함께 쓴다. 같은 실패를 화면마다 다르게 설명하지 않도록 문구는 여기에만 둔다.
 */
import type { StorageErrorCode } from '../types/song.ts'

/** 저장소에 쓰는 곡 동작: 즐겨찾기 반전(목록 별·뷰어 즐겨찾기), 삭제(뷰어) */
export type SongAction = 'favorite' | 'delete'

/** 안내 제목 */
export const SONG_ACTION_FAILURE_TITLE: Record<SongAction, string> = {
  favorite: '즐겨찾기를 바꾸지 못했어요',
  delete: '곡을 삭제하지 못했어요',
}

/**
 * 저장소 안내(message) 뒤에 덧붙이는 맥락. 화면에서 무엇이 그대로인지와 다시 시도해 볼 만한지를 알린다.
 * 손상·접근 불가에는 불러오기 문제 안내(LoadProblemNotice)와 같은 말로 원본 보존 사실·확인할 점을 덧붙인다.
 * invalid-input은 toggleFavorite·deleteSong이 돌려주지 않지만 오류 코드 전체를 다루도록 둔다.
 */
const NEXT_STEP: Record<SongAction, Record<StorageErrorCode, string>> = {
  favorite: {
    'write-failed': '별 표시는 바뀌지 않았어요. 다시 시도해 주세요.',
    'not-found': '다른 탭이나 창에서 삭제되었을 수 있어요. 별 표시는 바뀌지 않았어요.',
    corrupted: '별 표시는 바뀌지 않았어요. 원본 데이터는 지우지 않고 그대로 보존하고 있어요.',
    unavailable:
      '별 표시는 바뀌지 않았어요. 사생활 보호 모드이거나 사이트 데이터 저장이 차단돼 있는지 확인해 주세요.',
    'invalid-input': '별 표시는 바뀌지 않았어요.',
  },
  delete: {
    'write-failed': '곡은 삭제되지 않았어요. 다시 시도해 주세요.',
    // 저장소에 이 곡이 이미 없다(다른 탭에서 삭제 등). 화면에 남은 곡은 열 때 읽은 내용이다
    'not-found': '다른 탭이나 창에서 이미 삭제되었을 수 있어요. 목록으로 돌아가 확인해 주세요.',
    corrupted: '곡은 삭제되지 않았어요. 원본 데이터는 지우지 않고 그대로 보존하고 있어요.',
    unavailable:
      '곡은 삭제되지 않았어요. 사생활 보호 모드이거나 사이트 데이터 저장이 차단돼 있는지 확인해 주세요.',
    'invalid-input': '곡은 삭제되지 않았어요.',
  },
}

/** 안내 본문: 저장소(toggleFavorite·deleteSong)가 돌려준 한국어 안내 + 동작·오류별 맥락 */
export function songActionFailureDetail(action: SongAction, error: StorageErrorCode, message: string): string {
  return `${message} ${NEXT_STEP[action][error]}`
}
