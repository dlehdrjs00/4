/**
 * 작성 중인 폼의 이탈 확인.
 *
 * - 앱 버튼(취소·앱 뒤로가기): requestLeave()가 변경이 있으면 확인 대화상자를 연다.
 * - 브라우저 뒤로가기·앞으로가기·주소 직접 수정(모바일 시스템 뒤로가기 포함): 라우터의 이탈 차단이 화면과 주소를
 *   그대로 두고 대화상자를 연다. beforeunload 하나에 맡기지 않는 이유는, 해시 이동은 문서를 떠나지 않아
 *   beforeunload가 오지 않기 때문이다.
 * - 새로고침·탭 닫기·다른 사이트로 이동: 브라우저 기본 확인(beforeunload). 문구는 브라우저가 정한다.
 *
 * 대화상자 '나가기'를 고르면 disarm한 뒤 떠난다. 저장 성공 직후에도 폼이 disarm()을 불러, 이후 같은 폼에서
 * 경고를 다시 띄우지 않는다.
 */
import { createElement, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import ConfirmDialog from './components/ConfirmDialog.tsx'
import { setNavigationBlocker } from './router.ts'

/** 이탈 확인 문구 */
export const LEAVE_CONFIRM_MESSAGE = '작성 중인 내용이 사라집니다. 나가시겠습니까?'

export interface LeaveGuardOptions {
  /** 초기 폼 값과 현재 값이 다른지. 원래 값으로 되돌리면 false여야 한다 */
  dirty: boolean
  /** 앱 버튼으로 떠날 때 할 일(예: () => leaveForm(route)). 변경이 없거나 '나가기'를 고른 뒤에 부른다 */
  onLeave: () => void
}

export interface LeaveGuard {
  /** 취소·앱 뒤로가기 버튼용. 변경이 있으면 확인 대화상자를 열고, 없으면 바로 onLeave()를 부른다 */
  requestLeave(): void
  /** 경고를 끈다(저장 성공 직후·확인한 이탈 직후). 이후 이 폼에서는 묻지 않는다 */
  disarm(): void
  /** 확인 대화상자. 폼 화면 어디에든 렌더링한다(열려 있을 때만 요소가 생긴다) */
  dialog: ReactNode
}

/** 대화상자를 연 곳: 앱 버튼이면 onLeave, 브라우저 이동이면 라우터의 proceed로 떠난다 */
type DialogSource = 'app' | 'browser'

export function useLeaveGuard({ dirty, onLeave }: LeaveGuardOptions): LeaveGuard {
  const [dialogSource, setDialogSource] = useState<DialogSource | null>(null)
  const [disarmed, setDisarmed] = useState(false)
  // 라우터 차단·beforeunload는 렌더링 밖에서 불리므로 최신 값을 ref로 읽는다.
  // disarm()은 저장 직후 같은 이벤트 안에서 이동 함수보다 먼저 불리므로 ref에 바로 반영한다
  const dirtyRef = useRef(dirty)
  const disarmedRef = useRef(false)
  const onLeaveRef = useRef(onLeave)
  const proceedRef = useRef<(() => void) | null>(null)

  useLayoutEffect(() => {
    dirtyRef.current = dirty
    onLeaveRef.current = onLeave
  })

  const armed = dirty && !disarmed

  // 브라우저 이동 차단. 막히면 대화상자를 연다. 이미 열려 있으면 그대로 하나만 두고 가장 최근 이동을 기억한다
  useEffect(() => {
    setNavigationBlocker({
      shouldBlock: () => dirtyRef.current && !disarmedRef.current,
      onBlocked: (proceed) => {
        proceedRef.current = proceed
        setDialogSource('browser')
      },
    })
    return () => setNavigationBlocker(null)
  }, [])

  // 문서를 떠나는 이동(새로고침·탭 닫기·외부 주소)은 브라우저 기본 확인을 쓴다.
  // 변경이 있는 동안만 등록한다(리스너가 있으면 일부 브라우저가 뒤로·앞으로 캐시(bfcache)를 쓰지 않는다)
  useEffect(() => {
    if (!armed) return
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      if (!dirtyRef.current || disarmedRef.current) return
      event.preventDefault()
      // 오래된 브라우저는 returnValue를 지정해야 확인 창을 띄운다
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [armed])

  const disarm = useCallback(() => {
    disarmedRef.current = true
    setDisarmed(true)
  }, [])

  const requestLeave = useCallback(() => {
    if (dirtyRef.current && !disarmedRef.current) {
      proceedRef.current = null
      setDialogSource('app')
      return
    }
    onLeaveRef.current()
  }, [])

  function handleStay() {
    // 닫기만 한다. 입력·주소·화면은 그대로다(주소는 라우터가 이미 되돌렸다)
    proceedRef.current = null
    setDialogSource(null)
  }

  function handleLeave() {
    const proceed = dialogSource === 'browser' ? proceedRef.current : null
    proceedRef.current = null
    setDialogSource(null)
    disarm()
    if (proceed !== null) proceed()
    else onLeaveRef.current()
  }

  const dialog = createElement(ConfirmDialog, {
    open: dialogSource !== null,
    message: LEAVE_CONFIRM_MESSAGE,
    confirmLabel: '나가기',
    cancelLabel: '머무르기',
    destructive: true,
    onConfirm: handleLeave,
    onCancel: handleStay,
  })

  return { requestLeave, disarm, dialog }
}
