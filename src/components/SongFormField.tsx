import type { ReactNode } from 'react'
import { CircleAlert } from 'lucide-react'

interface SongFormFieldProps {
  /** 레이블이 가리킬 입력 요소(input·textarea)의 id */
  controlId: string
  /** 레이블 문구. 입력 요소의 접근 가능한 이름이 되므로 다른 글자를 섞지 않는다 */
  label: string
  /**
   * 필수 입력이면 레이블 옆에 '필수'를 보인다. 보조기기에는 입력 요소의 aria-required가 알리므로
   * 이 표시는 aria-hidden으로 두고, 레이블 밖에 둬서 접근 가능한 이름('곡 제목' 등)에 섞이지 않게 한다.
   */
  required?: boolean
  /** 오류 문구. 있을 때만 입력 요소 아래에 보인다(오류가 생길 수 있는 필드는 errorId도 넘긴다) */
  error?: string
  /** 오류 문구 요소의 id. 입력 요소가 aria-describedby로 이 id를 가리켜야 오류가 그 필드와 연결된다 */
  errorId?: string
  /** 입력 요소 */
  children: ReactNode
}

/** 곡 폼의 필드 한 칸: 레이블, 입력 요소, (있으면) 그 아래 오류 문구 */
export default function SongFormField({
  controlId,
  label,
  required = false,
  error,
  errorId,
  children,
}: SongFormFieldProps) {
  return (
    // min-w-0: 두 칸 격자(TJ·금영) 안에서 입력 요소가 기본 폭 때문에 칸을 넘치지 않게 한다
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex items-baseline gap-2">
        <label htmlFor={controlId} className="text-sm font-medium text-zinc-300">
          {label}
        </label>
        {required && (
          <span aria-hidden="true" className="text-xs font-medium text-amber-200/90">
            필수
          </span>
        )}
      </div>
      {children}
      {error !== undefined && (
        <p id={errorId} className="flex items-start gap-1.5 text-sm leading-snug text-red-300 break-keep">
          <CircleAlert aria-hidden="true" className="mt-px size-4 shrink-0" />
          {error}
        </p>
      )}
    </div>
  )
}
