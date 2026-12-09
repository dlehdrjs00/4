import { useId, useLayoutEffect, useRef } from 'react'
import type { SyntheticEvent } from 'react'

interface ConfirmDialogProps {
  /** true인 동안 모달로 띄운다. false면 아무것도 렌더링하지 않는다(닫힌 대화상자의 버튼이 문서에 남지 않게) */
  open: boolean
  /** 질문 문구. 대화상자의 접근 가능한 이름이 된다 */
  message: string
  confirmLabel: string
  cancelLabel: string
  /** 되돌릴 수 없는 동작(삭제·작성 내용 버리기)이면 확인 버튼을 붉게 표시한다 */
  destructive?: boolean
  onConfirm: () => void
  /** 취소 버튼, Esc, 브라우저가 대화상자를 닫았을 때(안드로이드 뒤로가기 등) */
  onCancel: () => void
}

/**
 * 확인 대화상자(<dialog> + showModal). 열린 동안 뒤쪽 화면은 비활성(inert)이라 Tab으로 뒤쪽 요소에 가지 않는다
 * (대화상자 끝에서는 브라우저 기본 동작대로 브라우저 UI로 나갔다가 다시 대화상자로 돌아온다).
 * - 처음 포커스는 취소 버튼이다. Enter를 바로 눌러도 되돌릴 수 없는 동작이 일어나지 않는다.
 * - Esc는 취소와 같다.
 * - 닫히면 열기 전에 포커스가 있던 요소로 돌아간다.
 */
export default function ConfirmDialog(props: ConfirmDialogProps) {
  if (!props.open) return null
  return <OpenConfirmDialog {...props} />
}

// 확인 버튼: 파괴적 동작은 붉은색, 그 밖은 앱 강조색. 흰 글자와 대비 4.5:1 이상인 red-600을 기본으로 쓴다.
// 포커스 링 색(outline-app-focus)은 평소에도 지정한다(이유는 SongCard 주석 참고).
// Tailwind가 소스에서 클래스 이름을 찾을 수 있게 클래스는 문자열로 온전히 적는다
const CONFIRM_BUTTON_CLASS = {
  destructive:
    'min-h-12 flex-1 rounded-full bg-red-600 px-4 font-semibold text-white transition-colors hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 outline-app-focus active:bg-red-800',
  normal:
    'min-h-12 flex-1 rounded-full bg-app-focus px-4 font-semibold text-zinc-950 transition-colors hover:bg-sky-300 focus-visible:outline-2 focus-visible:outline-offset-2 outline-app-focus active:bg-sky-400',
}

function OpenConfirmDialog({
  message,
  confirmLabel,
  cancelLabel,
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const cancelButtonRef = useRef<HTMLButtonElement>(null)
  const messageId = useId()
  // 'close' 이벤트(브라우저가 닫음)에서 최신 onCancel을 부른다
  const onCancelRef = useRef(onCancel)
  // 이 컴포넌트가 닫는 중이면 true('close' 이벤트를 취소로 보지 않는다)
  const closingRef = useRef(false)

  useLayoutEffect(() => {
    onCancelRef.current = onCancel
  })

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    closingRef.current = false
    dialog.showModal()
    cancelButtonRef.current?.focus()
    return () => {
      // 모달이 열린 동안 바깥 요소는 비활성이라 포커스를 줄 수 없으므로 먼저 닫고 포커스를 돌려준다
      closingRef.current = true
      if (dialog.open) dialog.close()
      if (previouslyFocused?.isConnected) previouslyFocused.focus({ preventScroll: true })
    }
  }, [])

  function handleCancelEvent(event: SyntheticEvent<HTMLDialogElement>) {
    // Esc: 브라우저가 바로 닫지 않게 막고 취소로 처리한다(닫기는 open prop을 따른다)
    event.preventDefault()
    onCancel()
  }

  function handleCloseEvent(event: SyntheticEvent<HTMLDialogElement>) {
    // 브라우저가 막을 수 없는 방식으로 닫은 경우(Esc 연타·안드로이드 뒤로가기 등)도 취소로 맞춘다.
    // close 이벤트는 닫은 뒤 비동기로 오므로, 그사이 다시 열렸으면(개발 모드 StrictMode의 effect 재실행) 지난 이벤트다
    if (closingRef.current || event.currentTarget.open) return
    onCancelRef.current()
  }

  return (
    <dialog
      ref={dialogRef}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={messageId}
      onCancel={handleCancelEvent}
      onClose={handleCloseEvent}
      // 프리플라이트가 margin을 0으로 지우므로 m-auto로 화면 가운데에 둔다. 320px 폭에서도 양옆 1rem 여백
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-3xl bg-app-surface p-6 text-app-fg shadow-2xl ring-1 ring-white/10 backdrop:bg-black/60"
    >
      <p id={messageId} className="text-lg leading-relaxed font-semibold break-keep">
        {message}
      </p>
      <div className="mt-6 flex gap-3">
        <button
          ref={cancelButtonRef}
          type="button"
          onClick={onCancel}
          className="min-h-12 flex-1 rounded-full bg-white/10 px-4 font-semibold transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 outline-app-focus active:bg-white/20"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={destructive ? CONFIRM_BUTTON_CLASS.destructive : CONFIRM_BUTTON_CLASS.normal}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  )
}
