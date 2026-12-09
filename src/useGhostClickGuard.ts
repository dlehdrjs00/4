/**
 * 연속 click(더블클릭·빠른 두 번 탭)의 두 번째 이후 click이 첫 click과 다른 요소에 떨어지면 버린다.
 *
 * 왜 필요한가: 누르는 즉시 화면이 바뀌거나(저장·곡 수정·취소·삭제 확인·나가기) 목록이 다시 정렬되는(별) 버튼을
 * 빠르게 두 번 누르면, 두 번째 입력은 바뀐 화면의 같은 자리에 있는 다른 컨트롤을 누른다. 사용자가 보지도 못한
 * 버튼이 눌리는 것이다. 실제로 생기던 일:
 * - 신규 폼 '저장' → 새 곡 뷰어의 '곡 삭제'가 눌려 삭제 확인이 열린다(한 번 더 누르면 방금 저장한 곡이 지워진다)
 * - 뷰어 '곡 수정' → 수정 폼 '저장'이 눌려 아무것도 고치지 않은 저장이 일어나고(수정 시각만 바뀜) 폼이 바로 닫힌다
 * - 수정 폼 '취소'·삭제 확인 '삭제'·이탈 확인 '나가기' → 뷰어 '목록으로 돌아가기'나 목록의 다른 곡 카드가 눌린다
 * - 목록 별 → 다시 정렬되어 그 자리에 온 다른 곡의 별이 바뀐다 / '필터 초기화' → 나타난 카드가 열린다
 *
 * 어떻게 가르는가: 브라우저는 같은 자리에서 빠르게 이어진 click에 연속 횟수(event.detail: 1, 2, 3…)를 붙인다.
 * 사용자는 연속에서 처음 누른 버튼·링크를 누르려던 것이므로, 그 뒤의 연속 click(detail 2 이상)이 다른 요소에
 * 떨어졌으면 의도한 입력이 아니다. 문서보다 먼저 받는 window 캡처 단계에서 그 click을 취소하고 전달을 멈춘다
 * (링크 이동·폼 제출 같은 기본 동작도 일어나지 않는다).
 * - 같은 요소의 연속 click(같은 버튼 더블클릭)은 그대로 둔다. 각 화면의 중복 방지(저장 중 표시·삭제 1회 등)가 처리한다.
 * - 첫 click(detail 1)과 키보드로 누른 click(Enter·Space, detail 0)은 언제나 전달하고, 새 연속을 시작한다.
 *   화면 읽기 프로그램의 활성화(두 번 탭)도 click 하나(detail 0 또는 1)라 막히지 않는다.
 * - 연속의 시작으로 기억하는 것은 누르면 화면이 바뀔 수 있는 버튼·링크뿐이다. 제목·빈 곳·대화상자 여백·가사 본문·
 *   입력칸·레이블을 누른 click은 화면을 바꾸지 않으므로 시작으로 기억하지 않는다. 그렇게 빗나간 첫 탭 바로 뒤에
 *   버튼을 고쳐 누르면 브라우저는 detail 2를 붙이지만, 앞에서 화면이 바뀌지 않았으므로 전달하고 그 버튼을 연속의
 *   시작으로 기억한다(그 버튼이 화면을 바꾼 뒤 이어진 click은 다시 버린다).
 * - 시간을 재지 않는다. 연속인지는 브라우저가 정한 detail로만 판단한다(대기 시간으로 막지 않는다).
 * - 누르는 순간의 포커스 이동(pointerdown·mousedown)은 그대로다. 버리는 것은 click 하나뿐이다.
 */
import { useEffect } from 'react'

/**
 * 누르면 화면이 바뀌거나 목록이 다시 정렬될 수 있는 조작 요소(버튼·링크). 버튼 안의 아이콘이나 카드 링크 안의
 * 글자를 눌러도 그 버튼·링크로 본다. 앱의 화면 전환·쓰기는 모두 이 요소들의 click에서 시작한다.
 */
const ACTION_CONTROL_SELECTOR = 'a[href], button, summary, [role="button"]'

/** click이 누른 버튼·링크. 그 밖의 곳(제목·여백·대화상자 배경·가사 본문·입력칸·레이블)이면 null */
function actionControlOf(target: EventTarget | null): Element | null {
  return target instanceof Element ? target.closest(ACTION_CONTROL_SELECTOR) : null
}

/** 앱 전체에 연속 click 가드를 건다(App에서 한 번 부른다) */
export function useGhostClickGuard(): void {
  useEffect(() => {
    // 진행 중인 연속 click에서 처음 누른 버튼·링크(화면이 바뀌어 문서에서 빠졌을 수 있다).
    // 아직 버튼·링크를 누르지 않은 연속(빗나간 탭으로 시작)이거나 첫 click을 보지 못했으면 null이다
    let sequenceStart: Element | null = null

    function handleClick(event: MouseEvent) {
      const control = actionControlOf(event.target)
      // 새 연속의 시작(첫 click·키보드 click)이거나, 버튼·링크를 누르지 않은 채 이어진 연속(빗나간 첫 탭 바로 뒤 고쳐
      // 누른 탭, 가드를 걸기 전에 시작된 연속)이면 전달하고, 이 click이 누른 버튼·링크를 연속의 시작으로 기억한다
      if (event.detail <= 1 || sequenceStart === null) {
        sequenceStart = control
        return
      }
      if (control !== sequenceStart) {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
    }

    window.addEventListener('click', handleClick, true)
    return () => window.removeEventListener('click', handleClick, true)
  }, [])
}
