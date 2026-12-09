import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { getSongById, getSongLoadStatus, saveSong } from '../storage/songStorage.ts'
import type { SongLoadStatus } from '../storage/songStorage.ts'
import type { StorageErrorCode } from '../types/song.ts'
import { finishEditSave, finishNewSave, goBackToList, leaveForm } from '../router.ts'
import type { FormRoute } from '../router.ts'
import { useDocumentTitle } from '../documentTitle.ts'
import { focusAfterNavigation } from '../focusAfterNavigation.ts'
import { useLeaveGuard } from '../useLeaveGuard.ts'
import {
  EMPTY_FORM_VALUES,
  formValuesFromSong,
  isFormDirty,
  toSongInput,
  validateSongForm,
} from '../lib/songForm.ts'
import type { SongFormErrors, SongFormValues } from '../lib/songForm.ts'
import LoadProblemNotice from '../components/LoadProblemNotice.tsx'
import SongFormField from '../components/SongFormField.tsx'
import SongSaveFailureNotice from '../components/SongSaveFailureNotice.tsx'

/** 신규면 mode 'new', 수정이면 mode 'edit'와 곡 ID */
export type SongFormPageProps = { mode: 'new' } | { mode: 'edit'; songId: string }

/** 폼에 들어올 때 읽은 상태 */
type EntryState =
  | { kind: 'form'; initial: SongFormValues }
  /** 저장된 곡 데이터가 손상됐거나 저장소에 접근할 수 없다. 쓰기가 모두 실패하므로 폼을 보이지 않는다 */
  | { kind: 'load-problem'; status: Exclude<SongLoadStatus, 'ok'> }
  /** 수정할 곡이 없다(삭제됨·잘못된 주소) */
  | { kind: 'not-found' }

type UnavailableEntry = Exclude<EntryState, { kind: 'form' }>

/**
 * 들어올 때 상태를 읽는다. 저장소 읽기 상태가 나쁘면(손상·접근 불가) 그 안내를 먼저 보인다.
 * getSongById는 손상·접근 불가일 때도 undefined라서, 곡이 없으면 읽기 상태로 '없는 곡'과 구분한다(뷰어와 같은 방식).
 * 신규는 곡을 읽지 않는다. 첫 실행(키 없음)이어도 상태는 ok이고, 저장할 때 저장소가 샘플과 함께 기록한다.
 */
function readEntryState(props: SongFormPageProps): EntryState {
  if (props.mode === 'edit') {
    const song = getSongById(props.songId)
    // 폼을 연 시점의 원문 그대로(트림·줄바꿈 정규화 없음). 변경 판정과 제출값이 이 값을 기준으로 삼는다
    if (song) return { kind: 'form', initial: formValuesFromSong(song) }
  }
  const status = getSongLoadStatus()
  if (status !== 'ok') return { kind: 'load-problem', status }
  return props.mode === 'new' ? { kind: 'form', initial: EMPTY_FORM_VALUES } : { kind: 'not-found' }
}

/**
 * 곡 추가·수정 화면. 등록과 수정이 같은 폼·같은 검사(src/lib/songForm.ts)를 쓴다.
 * App이 경로별 key('new', 'edit:<ID>')를 주므로 경로가 바뀌면 새로 마운트되고, 들어올 때 저장소를 한 번 읽는다.
 */
export default function SongFormPage(props: SongFormPageProps) {
  const pageTitle = props.mode === 'new' ? '곡 추가' : '곡 수정'
  useDocumentTitle(pageTitle)
  const [entry] = useState(() => readEntryState(props))

  if (entry.kind !== 'form') return <SongFormUnavailable pageTitle={pageTitle} entry={entry} />

  const route: FormRoute =
    props.mode === 'new' ? { name: 'new' } : { name: 'edit', songId: props.songId }
  return <SongFormEditor pageTitle={pageTitle} route={route} initial={entry.initial} />
}

// ---------------------------------------------------------------------------
// 폼을 열 수 없을 때
// ---------------------------------------------------------------------------

/** 손상·접근 불가 안내 또는 '곡을 찾을 수 없어요'와 목록 복귀 버튼만 보인다(입력할 수 없는 폼을 보이지 않는다) */
function SongFormUnavailable({ pageTitle, entry }: { pageTitle: string; entry: UnavailableEntry }) {
  const backRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    // 키보드로 바로 목록에 돌아갈 수 있게 한다(주소로 바로 연 경우에는 옮기지 않는다. focusAfterNavigation 참고)
    focusAfterNavigation(backRef.current)
  }, [])

  return (
    <>
      <header className="border-b border-white/10 pt-[env(safe-area-inset-top,0px)]">
        <div className="flex min-h-14 items-center justify-center px-5">
          <h1 className="truncate text-lg font-semibold">{pageTitle}</h1>
        </div>
      </header>
      <main className="flex flex-col items-center gap-3 px-6 pt-12 pb-[calc(env(safe-area-inset-bottom,0px)_+_4rem)] text-center">
        {entry.kind === 'not-found' ? (
          <>
            <h2 className="text-xl font-semibold">곡을 찾을 수 없어요</h2>
            <p className="text-zinc-400 break-keep">삭제되었거나 주소가 잘못되었을 수 있어요.</p>
          </>
        ) : (
          <>
            <LoadProblemNotice status={entry.status} />
            <p className="text-sm text-zinc-400 break-keep">
              이 상태에서는 곡을 추가하거나 수정할 수 없어요.
            </p>
          </>
        )}
        <button
          ref={backRef}
          type="button"
          onClick={goBackToList}
          className="mt-3 min-h-12 rounded-full bg-white/10 px-6 font-semibold transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 outline-app-focus active:bg-white/20"
        >
          목록으로 돌아가기
        </button>
      </main>
    </>
  )
}

// ---------------------------------------------------------------------------
// 폼
// ---------------------------------------------------------------------------

type FieldName = keyof SongFormValues

interface SaveFailure {
  error: StorageErrorCode
  message: string
}

// Tailwind가 소스에서 클래스 이름을 찾을 수 있게 클래스는 문자열로 온전히 적는다.
// - 글자 크기 16px(text-base): iOS Safari는 16px보다 작은 입력 요소에 포커스하면 화면을 확대한다.
// - scroll-mt: 오류 필드로 포커스를 옮길 때 고정(sticky) 헤더 아래로 숨지 않게, 레이블까지 보이도록 여유를 둔다.
// - 포커스 링 색(outline-app-focus)은 평소에도 지정한다(이유는 SongCard 주석 참고).
// - 경계 ring-white/40: 페이지 배경(#0F0F12) 대비 약 3.8:1, 입력칸 바탕(#1A1A21) 대비 약 3.4:1로 컨트롤 경계 기준 3:1을 넘긴다
//   (검색창·'즐겨찾기만 보기'와 같은 값). 오류 링(aria-invalid:ring-red-400)은 평소·마우스를 올렸을 때의 링보다 우선한다.
const INPUT_CLASS =
  'block min-h-12 w-full min-w-0 scroll-mt-[calc(env(safe-area-inset-top,0px)_+_6.5rem)] rounded-xl bg-app-surface px-4 text-base text-app-fg ring-1 ring-white/40 transition-colors hover:ring-white/50 focus-visible:outline-2 focus-visible:outline-offset-2 outline-app-focus aria-invalid:ring-2 aria-invalid:ring-red-400'

// 가사: 뷰어와 같은 줄바꿈 규칙(lyrics-text)으로 보여 준다. 내용에 맞춰 높이가 늘어나(field-sizing: content,
// 지원하지 않는 브라우저는 고정 높이 + 안쪽 스크롤) 긴 가사도 페이지 스크롤 하나로 훑어볼 수 있다
const TEXTAREA_CLASS =
  'lyrics-text block min-h-72 w-full min-w-0 resize-y scroll-mt-[calc(env(safe-area-inset-top,0px)_+_6.5rem)] rounded-xl bg-app-surface px-4 py-3 text-base leading-relaxed text-app-fg ring-1 ring-white/40 transition-colors field-sizing-content hover:ring-white/50 focus-visible:outline-2 focus-visible:outline-offset-2 outline-app-focus aria-invalid:ring-2 aria-invalid:ring-red-400'

interface SongFormEditorProps {
  pageTitle: string
  route: FormRoute
  /** 폼을 연 시점의 값(수정이면 저장된 원문). 폼이 열린 동안 바꾸지 않는다 */
  initial: SongFormValues
}

function SongFormEditor({ pageTitle, route, initial }: SongFormEditorProps) {
  const baseId = useId()
  const formId = `${baseId}form`
  const controlId = (field: FieldName) => `${baseId}${field}`
  const errorId = (field: keyof SongFormErrors) => `${baseId}${field}-error`

  // 입력값은 문자열 원문 그대로 둔다(수정이면 저장된 원문에서 시작). 입력 요소는 줄바꿈을 지우거나(input)
  // \r\n·\r을 \n으로 바꿔(textarea) 보여 주므로 상태와 보이는 값이 다를 수 있다. 화면에 같게 보이는 필드는
  // toSongInput이 초기값 원문을 넘기므로 제목만 고쳐도 CRLF가 든 가사 원문이 그대로 저장되고, isFormDirty도
  // 같은 기준이라 묻지 않는다. 이 차이로 React가 값을 다시 넣어도 보이는 값이 같으면 브라우저는 커서·실행 취소
  // 기록을 건드리지 않는다(HTML 표준)
  const [values, setValues] = useState<SongFormValues>(initial)
  const [errors, setErrors] = useState<SongFormErrors>({})
  const [failure, setFailure] = useState<SaveFailure | null>(null)
  // 저장을 한 번 시작했으면 true. 상태가 아니라 ref인 이유: 같은 화면이 다시 그려지기 전에 연달아 온
  // 제출(더블 탭·Enter 연타)도 바로 막아야 한다. 저장이 실패하면 풀어서 다시 시도할 수 있게 한다
  const savingRef = useRef(false)
  const titleRef = useRef<HTMLInputElement>(null)
  const lyricsRef = useRef<HTMLTextAreaElement>(null)
  const failureRef = useRef<HTMLDivElement>(null)

  const { requestLeave, disarm, dialog } = useLeaveGuard({
    // 초기값과 화면 값이 다를 때만 묻는다(입력했다가 원래대로 되돌리면 묻지 않는다)
    dirty: isFormDirty(initial, values),
    onLeave: () => leaveForm(route),
  })

  useEffect(() => {
    // 들어오면 제목부터 입력할 수 있게 한다(주소로 바로 연 경우에는 옮기지 않는다. focusAfterNavigation 참고)
    focusAfterNavigation(titleRef.current)
  }, [])

  useEffect(() => {
    // 헤더의 '저장'은 스크롤해도 보이므로 가사 아래쪽에서 눌렀을 수 있다. 실패 안내가 화면 밖에 있으면 보이게 한다
    if (failure !== null) failureRef.current?.scrollIntoView({ block: 'nearest' })
  }, [failure])

  function updateField(field: FieldName, value: string) {
    setValues((prev) => ({ ...prev, [field]: value }))
    // 오류가 표시된 필드는 값을 채우는 즉시 오류를 지운다. 다시 비우면 다음 제출 때 알린다
    if (
      (field === 'title' || field === 'lyrics') &&
      errors[field] !== undefined &&
      validateSongForm({ ...values, [field]: value })[field] === undefined
    ) {
      setErrors((prev) => {
        const next = { ...prev }
        delete next[field]
        return next
      })
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // 이미 저장해 화면을 떠나는 중이면(수정 저장 뒤 history.back()이 도착하기 전 등) 다시 저장하지 않는다
    if (savingRef.current) return

    const nextErrors = validateSongForm(values)
    // 오류 문구·aria-invalid가 화면에 반영된 뒤에 포커스를 옮겨야 보조기기가 필드와 함께 오류를 읽는다.
    // 이전 실패 안내도 지운다(같은 실패가 다시 나면 새로 나타나 다시 읽히게)
    flushSync(() => {
      setErrors(nextErrors)
      setFailure(null)
    })
    // 둘 다 비었으면 둘 다 표시하고 위쪽(제목)으로 포커스를 옮긴다. 저장 버튼은 비활성화하지 않는다(이유를 숨기지 않는다)
    const firstInvalid: keyof SongFormErrors | null =
      nextErrors.title !== undefined ? 'title' : nextErrors.lyrics !== undefined ? 'lyrics' : null
    if (firstInvalid !== null) {
      const control = firstInvalid === 'title' ? titleRef.current : lyricsRef.current
      control?.focus()
      // 포커스는 입력 위치(가사 칸이면 맨 위)만 보이게 스크롤한다. 큰 가사 칸(최소 288px)은 위쪽이 보이면 스크롤하지 않아
      // 칸 아래의 오류 문구가 작은 화면에서 화면 밖에 남는다. 이유를 읽을 수 있게 문구까지 보이게 한다
      document.getElementById(errorId(firstInvalid))?.scrollIntoView({ block: 'nearest' })
      return
    }

    // 수정 폼에서 바꾼 것이 없으면(이탈 확인과 같은 변경 판정) 쓰지 않는다. 저장하면 내용은 같은데 수정 시각만 바뀌어
    // 목록 순서가 달라진다. 키보드로 뷰어 '곡 수정'을 누른 Enter가 한 번 더(연타·길게 눌러 자동 반복) 들어오면 열린 폼의
    // 제목 입력에서 암묵적 제출이 되어 이렇게 된다. 저장에 성공했을 때처럼 원래 뷰어로 돌아간다(다시 제출해도 무시)
    if (route.name === 'edit' && !isFormDirty(initial, values)) {
      savingRef.current = true
      disarm()
      finishEditSave(route.songId)
      return
    }

    savingRef.current = true
    // 신규는 ID 없이, 수정은 경로의 ID 그대로 넘긴다(빈 ID도 수정으로 보내 저장소가 not-found로 거부하게 한다).
    // 화면에서 바뀌지 않은 필드는 저장된 원문을 넘기고, 지운 선택 필드는 ''를 넘긴다(toSongInput 참고)
    const result = saveSong(
      toSongInput(values, initial, route.name === 'edit' ? route.songId : undefined),
    )
    if (!result.ok) {
      // 입력·주소·화면은 그대로 두고 이유를 알린다. 다시 저장하거나 취소할 수 있다
      savingRef.current = false
      setFailure({ error: result.error, message: result.message })
      return
    }
    // 저장했으므로 이 폼에서는 더 묻지 않는다. 이동보다 먼저 꺼야 이동이 차단되지 않는다
    disarm()
    if (route.name === 'new') finishNewSave(result.value.id)
    else finishEditSave(route.songId)
  }

  const titleError = errors.title
  const lyricsError = errors.lyrics

  return (
    <>
      {/* 스크롤해도(가사가 길거나 가상 키보드로 보이는 높이가 줄어도) 취소·저장 버튼이 보이도록 상단에 고정한다 */}
      <header className="sticky top-0 z-10 border-b border-white/10 bg-app-bg pt-[env(safe-area-inset-top,0px)]">
        <div className="grid min-h-14 grid-cols-[1fr_auto_1fr] items-center gap-2 px-2">
          <button
            type="button"
            onClick={requestLeave}
            className="min-h-12 justify-self-start rounded-full px-4 font-semibold text-zinc-200 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 outline-app-focus active:bg-white/15"
          >
            취소
          </button>
          <h1 className="truncate text-lg font-semibold">{pageTitle}</h1>
          {/* 폼 밖(헤더)에 있으므로 form 속성으로 폼과 연결한다. 한 줄 입력에서 Enter를 눌러도 이 버튼으로 제출된다 */}
          <button
            type="submit"
            form={formId}
            className="min-h-12 justify-self-end rounded-full bg-app-focus px-5 font-semibold text-zinc-950 transition-colors hover:bg-sky-300 focus-visible:outline-2 focus-visible:outline-offset-2 outline-app-focus active:bg-sky-400"
          >
            저장
          </button>
        </div>
      </header>

      <main className="px-5 pt-5 pb-[calc(env(safe-area-inset-bottom,0px)_+_3rem)]">
        {failure !== null && (
          <div ref={failureRef} className="mb-5 scroll-mt-[calc(env(safe-area-inset-top,0px)_+_4.5rem)]">
            <SongSaveFailureNotice error={failure.error} message={failure.message} />
          </div>
        )}

        {/* noValidate: 브라우저 기본 말풍선 대신 필드 아래 오류 문구로 알린다(필수값 판정은 저장소와 같은 isBlank) */}
        <form id={formId} noValidate onSubmit={handleSubmit} className="flex flex-col gap-6">
          <SongFormField
            controlId={controlId('title')}
            label="곡 제목"
            required
            error={titleError}
            errorId={errorId('title')}
          >
            <input
              ref={titleRef}
              id={controlId('title')}
              type="text"
              value={values.title}
              onChange={(event) => updateField('title', event.target.value)}
              aria-required="true"
              aria-invalid={titleError !== undefined ? true : undefined}
              aria-describedby={titleError !== undefined ? errorId('title') : undefined}
              autoComplete="off"
              spellCheck={false}
              className={INPUT_CLASS}
            />
          </SongFormField>

          <SongFormField controlId={controlId('artist')} label="가수">
            <input
              id={controlId('artist')}
              type="text"
              value={values.artist}
              onChange={(event) => updateField('artist', event.target.value)}
              autoComplete="off"
              spellCheck={false}
              className={INPUT_CLASS}
            />
          </SongFormField>

          {/* 두 번호를 한 줄에 나란히 둔다(320px 폭에서도). 숫자 키패드만 띄우고 값은 문자열 그대로 둔다('00123'의 앞자리 0 유지) */}
          <div className="grid grid-cols-2 gap-3">
            <SongFormField controlId={controlId('tjNumber')} label="TJ 번호">
              <input
                id={controlId('tjNumber')}
                type="text"
                inputMode="numeric"
                value={values.tjNumber}
                onChange={(event) => updateField('tjNumber', event.target.value)}
                autoComplete="off"
                spellCheck={false}
                className={INPUT_CLASS}
              />
            </SongFormField>
            <SongFormField controlId={controlId('kyNumber')} label="금영(KY) 번호">
              <input
                id={controlId('kyNumber')}
                type="text"
                inputMode="numeric"
                value={values.kyNumber}
                onChange={(event) => updateField('kyNumber', event.target.value)}
                autoComplete="off"
                spellCheck={false}
                className={INPUT_CLASS}
              />
            </SongFormField>
          </div>

          <SongFormField
            controlId={controlId('lyrics')}
            label="가사"
            required
            error={lyricsError}
            errorId={errorId('lyrics')}
          >
            {/* 여러 줄을 그대로 붙여넣고 고친다. 들여쓰기·빈 줄·앞뒤 공백은 고치지 않고 그대로 저장한다 */}
            <textarea
              ref={lyricsRef}
              id={controlId('lyrics')}
              rows={10}
              value={values.lyrics}
              onChange={(event) => updateField('lyrics', event.target.value)}
              aria-required="true"
              aria-invalid={lyricsError !== undefined ? true : undefined}
              aria-describedby={lyricsError !== undefined ? errorId('lyrics') : undefined}
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              className={TEXTAREA_CLASS}
            />
          </SongFormField>
        </form>
      </main>

      {dialog}
    </>
  )
}
