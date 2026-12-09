/**
 * 화면이 바뀐 뒤 요소로 포커스를 옮긴다(키보드로 이어서 스크롤·선택할 수 있게).
 *
 * 페이지를 연 뒤 아직 아무 조작도 없었으면(주소로 바로 열기·새로고침 직후) 옮기지 않는다.
 * 이때 스크립트로 포커스를 주면 브라우저가 키보드 사용으로 보고 포커스 링을 그려, 가사 영역 등에
 * 테두리가 생긴다. 탭·클릭 뒤에는 링이 보이지 않고, 키보드 조작 뒤에만 링이 보인다(:focus-visible).
 */
export function focusAfterNavigation(element: HTMLElement | null, options?: FocusOptions): void {
  if (!element) return
  // userActivation을 지원하지 않는 환경에서는 조작이 있었던 것으로 보고 포커스를 옮긴다
  const activation: UserActivation | undefined = navigator.userActivation
  if (activation && !activation.hasBeenActive) return
  element.focus(options)
}
