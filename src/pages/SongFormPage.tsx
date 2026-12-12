import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { getSongById, getSongLoadStatus, saveSong } from '../storage/songStorage.ts'
import type { SongLoadStatus } from '../storage/songStorage.ts'
import type { SongInput } from '../types/song.ts'
import { finishEditSave, finishNewSave, goBackToList, leaveForm } from '../router.ts'
import type { FormRoute } from '../router.ts'
import { useDocumentTitle } from '../documentTitle.ts'
import { focusAfterNavigation } from '../focusAfterNavigation.ts'
import { useLeaveGuard } from '../useLeaveGuard.ts'
import {
  EMPTY_FORM_VALUES,
  formValuesFromSong,
  isFormDirty,
  planSongUpdate,
  toSongInput,
  validateSongForm,
} from '../lib/songForm.ts'
import type { SongFormErrors, SongFormValues } from '../lib/songForm.ts'
import LoadProblemNotice from '../components/LoadProblemNotice.tsx'
import SongFormField from '../components/SongFormField.tsx'
import SongSaveFailureNotice from '../components/SongSaveFailureNotice.tsx'
import type { SongSaveFailure } from '../components/SongSaveFailureNotice.tsx'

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
    // 폼을 연 시점의 원문 그대로(트림·줄바꿈 정규화 없음). 변경 판정과, 저장할 때 이 폼이 바꾼 칸을 가리는 기준이다
    if (song) return { kind: 'form', initial: formValuesFromSong(song) }
  }
  const status = getSongLoadStatus()
  if (status !== 'ok') return { kind: 'load-problem', status }
  return props.mode === 'new' ? { kind: 'form', initial: EMPTY_FORM_VALUES } : { kind: 'not-found' }
}

/**
 * 곡 추가·수정 화면. 등록과 수정이 같은 폼·같은 검사(src/lib/songForm.ts)를 쓴다.
 * App이 폼에 key를 주므로(src/App.tsx) 경로나 기록 항목이 바뀌면 새로 마운트되고, 들어올 때 저장소를 한 번 읽는다.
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

/**
 * 필드 레이블(입력 요소의 접근 가능한 이름). 다른 탭과의 저장 충돌 안내도 겹친 칸을 이 이름으로 알린다(화면에 보이는 레이블과
 * 같은 말로, 폼 순서로)
 */
const FIELD_LABELS: Record<FieldName, string> = {
  title: '곡 제목',
  artist: '가수',
  tjNumber: 'TJ 번호',
  kyNumber: '금영(KY) 번호',
  lyrics: '가사',
}

// Tailwind가 소스에서 클래스 이름을 찾을 수 있게 클래스는 문자열로 온전히 적는다.
// - 글자 크기 16px(text-base): iOS Safari는 16px보다 작은 입력 요소에 포커스하면 화면을 확대한다.
// - scroll-mt: 키보드(Tab)로 칸을 옮길 때 브라우저가 칸을 보이게 스크롤해도 고정(sticky) 헤더 아래로 숨지 않게,
//   레이블까지 보이도록 여유를 둔다(제출 때 첫 오류 필드의 위치는 revealInvalidField가 따로 맞춘다).
// - 포커스 링 색(outline-app-focus)은 평소에도 지정한다(이유는 SongCard 주석 참고).
// - 경계 ring-white/40: 페이지 배경(#0F0F12) 대비 약 3.8:1, 입력칸 바탕(#1A1A21) 대비 약 3.4:1로 컨트롤 경계 기준 3:1을 넘긴다
//   (검색창·'즐겨찾기만 보기'와 같은 값). 오류 링(aria-invalid:ring-red-400)은 평소·마우스를 올렸을 때의 링보다 우선한다.
const INPUT_CLASS =
  'block min-h-12 w-full min-w-0 scroll-mt-[calc(env(safe-area-inset-top,0px)_+_6.5rem)] rounded-xl bg-app-surface px-4 text-base text-app-fg ring-1 ring-white/40 transition-colors hover:ring-white/50 focus-visible:outline-2 focus-visible:outline-offset-2 outline-app-focus aria-invalid:ring-2 aria-invalid:ring-red-400'

// 가사: 뷰어와 같은 줄바꿈 규칙(lyrics-text)으로 보여 준다. 내용에 맞춰 높이가 늘어나(field-sizing: content,
// 지원하지 않는 브라우저는 rows 높이 + 안쪽 스크롤) 긴 가사도 페이지 스크롤 하나로 훑어볼 수 있다.
// 이 규칙(overflow-wrap: anywhere)으로 공백 없이 긴 줄뿐 아니라 줄바꿈되는 공백(NBSP 등)만 있는 긴 줄도 칸 폭에서 여러 줄로
// 나뉜다. 그래서 제출 때 커서 줄은 줄바꿈 수로 어림하지 않고 이 칸의 계산 스타일을 옮긴 복제 칸으로 잰다(inputPosition 참고).
// 여기서 글꼴·여백·줄바꿈 관련 클래스를 바꿔도 복제 칸이 계산된 값을 그대로 옮기므로 따로 맞출 것은 없다.
// 최소 높이는 18rem(288px)과 작은 뷰포트 높이의 45%(45svh) 중 작은 값이다. 390x844·360x640은 288px 그대로이고,
// 낮은 화면(320x568 약 255px, 가로 568x320 약 144px, 글자 2배·확대 200%)에서는 줄어들어 레이블·빈 칸·칸 아래 오류 문구가
// 헤더 아래 한 화면에 함께 들어간다. 288px로 고정하면 낮은 화면에서 셋이 한 화면에 들어가지 않아 제출 때 오류 문구를 함께
// 보일 수 없다(revealInvalidField는 레이블·커서 줄을 먼저 지키고, 문구는 그와 한 화면에 들어갈 때만 보인다)
const TEXTAREA_CLASS =
  'lyrics-text block min-h-[min(18rem,45svh)] w-full min-w-0 resize-y scroll-mt-[calc(env(safe-area-inset-top,0px)_+_6.5rem)] rounded-xl bg-app-surface px-4 py-3 text-base leading-relaxed text-app-fg ring-1 ring-white/40 transition-colors field-sizing-content hover:ring-white/50 focus-visible:outline-2 focus-visible:outline-offset-2 outline-app-focus aria-invalid:ring-2 aria-invalid:ring-red-400'

/**
 * 고정 헤더 아래끝(헤더가 보이는 영역 위로 벗어났으면 보이는 영역 위끝)과 지킬 범위 위끝 사이에 두는 여백(px). 화면을 움직일 때만
 * 둔다. 레이블·입력 위치·문구가 이미 다 보이면 여백이 이보다 좁아도 움직이지 않는다(revealInvalidField 2)
 */
const REVEAL_GAP_PX = 8

/**
 * 이만큼(px) 이하로 어긋난 끝은 고치지 않는다. 맞춘 뒤에도 정수 자리 때문에 1px 이하 차이가 남아, 그것까지 고치면 같은 상태에서
 * 다시 저장할 때마다 1px씩 움직이거나 효과 없는 스크롤을 부르기 때문이다.
 * - 위끝(문서 스크롤·보이는 영역 옮기기 모두): 문서 스크롤은 정수로 바깥쪽 반올림해 아래끝을 맞추면 위끝이 1px 미만 여백 안으로
 *   들어가고, 보이는 영역은 정수 자리(위끝 맞춤은 내림)로 옮기는데 Chromium이 요청한 자리보다 1px 아래에 맞추기도 했다
 *   (scrollVisualViewportTo 참고). 위끝은 여백 안으로 들어갈 뿐 헤더에 가리지 않는다.
 * - 아래끝은 보이는 영역을 옮길 수 있을 때(확대·화면 키보드)만 둔다. 그때는 위끝 맞춤(내림)이 아래끝을 1px 미만 잘린 채 남길 수
 *   있는데, 그것을 고치려고 보이는 영역을 1px 내린 자리가 1px 아래에 닿으면 위끝이 여백을 1px 넘게 파고들어 다시 위끝을 맞추는
 *   식으로 다시 저장할 때마다 오갈 수 있다. 문서 스크롤도 같은 허용 오차를 써야 문서가 끝에 막혔을 때 효과 없는 스크롤을 되풀이하지
 *   않는다. 그래서 이때 아래끝은 보이는 영역 아래 가장자리에서 1px 이하로 잘릴 수 있다.
 * - 보이는 영역이 layout viewport와 같으면(일반 경로) 정수 문서 스크롤만 정확히 움직여 그런 일이 없으므로 아래끝은 허용 오차 없이
 *   맞춘다. 허용 오차를 두면 글자 200%에서 오류 문구 아래 0.8px가 잘린 채 남았다(Chromium W1 하네스 실측, 1px 스크롤하면 보인다)
 */
const REVEAL_TOLERANCE_PX = 1

/** 화면 좌표(layout viewport 기준 px)의 위끝·아래끝 */
interface Span {
  top: number
  bottom: number
}

/**
 * 제출 때 첫 오류 필드로 포커스를 옮긴 직후 화면 위치를 맞춘다. 포커스와 칸 안 드러내기(inputPosition) 뒤의 위치로 판단한다.
 * 보이는 영역은 visualViewport(화면 키보드·확대로 줄거나 옮겨진 영역) 기준이고, 없으면 innerHeight를 쓴다. '한 화면'은 고정 헤더
 * 아래끝(헤더가 보이는 영역 위로 벗어났으면 보이는 영역 위끝) + 여백부터 보이는 영역 아래끝까지다.
 *
 * 1. 판단 기준 한 화면(largestRoom): 보이는 영역을 옮길 수 있으면(보이는 영역이 layout viewport보다 1px 이상 작음) 보이는 영역을
 *    맨 아래 쪽으로 옮겨 헤더를 최대한 벗어나게 했을 때의 한 화면 높이다. 옮길 수 없으면(일반 경로) 지금 한 화면 높이다.
 *    지금 한 화면으로만 판단하면 헤더가 보이는 확대 상태에서 한 화면이 작게 잡혀, 보이는 영역을 헤더 아래로 옮기면 함께 들어갈
 *    레이블·문구를 버리거나 칸·커서 줄을 잘린 채 두었고, 같은 상태에서 다시 저장하면 큰 한 화면으로 다시 판단해 또 움직였다
 *    (Chromium 실측: 390x844 확대 2.2배 빈 가사에서 문구가 보이는 영역 밖, 568x320 확대 4배 제목에서 칸 아래쪽이 잘림).
 * 2. 이미 보임: 레이블·입력 위치(한 줄 입력은 칸, 가사 칸은 커서 줄)·문구가 모두 지금 보이는 영역(헤더 아래끝과 보이는 영역 위끝 중
 *    아래 ~ 보이는 영역 아래끝, 여백 없이) 안이면 아무것도 하지 않는다. 브라우저 포커스 스크롤이 이미 다 보였는데 여백을 맞추려고
 *    움직이면 오히려 문구를 밀어냈다(Chromium 실측: 568x320 확대 3배 제목 오류에서 문구 아래 3.6px가 잘림).
 * 3. 지킬 범위: 위끝은 레이블~입력 위치가 1의 높이에 들어가면 레이블 위끝, 아니면(빈 줄이 많은 가사의 끝에 커서가 있을 때 등)
 *    입력 위치 위끝이다. 입력 위치는 화면 밖으로 내보내지 않는다. 아래끝은 입력 위치 아래끝이고, 칸 아래 오류 문구(지시서 3절)는
 *    위끝~문구 아래끝이 1의 높이에 들어갈 때만 넣는다. 들어가지 않는데 문구에 맞추면 낮은 화면·큰 글자·확대에서 레이블과 커서 줄이
 *    헤더 밑으로 들어가 입력한 글자가 보이지 않는다(예전 구현의 문구 scrollIntoView). 문구는 aria-describedby로 입력과 이어져 있어
 *    화면 읽기 프로그램은 포커스와 함께 읽는다.
 * 4. 문서 스크롤(지금 한 화면 기준): 위끝이 한 화면 위끝보다 위에 있거나(헤더에 가렸거나 화면 위로 나감) 범위가 지금 한 화면보다
 *    크면 위끝을 한 화면 위끝에 맞추고(내용이 내려온다, 옮길 양이 1px 이하이면 움직이지 않는다), 아니고 아래끝이 보이는 영역 아래로
 *    나가 있으면 아래끝을 보이는 영역 아래끝에 맞춘다(보이는 영역을 옮길 수 있을 때만 1px 이하는 그대로 둔다, REVEAL_TOLERANCE_PX).
 *    스크롤 양은 정수로 바깥쪽 반올림한다(scrollPageBy). 다만 범위가 지금 한 화면에 들어가는데 위끝을 바깥쪽 반올림으로 맞추면
 *    아래끝이 보이는 영역 아래로 넘치는 경우에는 안쪽으로 반올림해, 위끝이 여백 안으로 1px 미만 들어가게 둔다(허용 오차 안).
 * 5. 보이는 영역(revealInVisualViewport): 보이는 영역을 옮길 수 있으면 같은 처리기 안에서 지킬 범위를 다시 재고, 남은 어긋남을
 *    보이는 영역을 옮겨 고친다(문서가 스크롤 끝에 막혀 4가 다 옮기지 못한 경우와, 범위가 지금 한 화면보다 커서 4가 위끝만 맞춘 경우).
 *
 * 같은 상태에서 다시 저장하면 아무것도 하지 않는다: 1의 높이와 3의 지킬 범위는 스크롤 위치에 따라 바뀌지 않고, 4·5로 맞춘 뒤 남는
 * 어긋남은 허용 오차 안이라 고치지 않는다(일반 경로의 아래끝은 넘친 채 남지 않는다: 아래끝을 맞출 때는 바깥쪽 반올림이고, 위끝을
 * 맞출 때는 4의 안쪽 반올림이 아래끝을 지킨다). 이미 다 보이면 2에서 끝난다.
 * 예외는 문서가 끝에 막혔는데 보이는 영역도 옮길 수 없어 맞추지 못한 경우로, 같은 효과 없는 문서 스크롤을 다시 부른다. 실제 폼에서는
 * 생기지 않는다: 지킬 범위는 문서 안에 있어 일반 경로의 문서 스크롤로 늘 맞출 수 있고, 문서 맨 위에서는 폼이 헤더 아래 여백보다
 * 아래에서 시작한다.
 *
 * 브라우저 포커스 스크롤의 결과에 기대지 않고 위·아래를 모두 직접 맞추는 이유(Chromium 실측)
 * - 포커스·커서 드러내기는 위쪽 고정(sticky) 헤더를 모른다. 커서가 뷰포트 안이면 헤더에 가려 있어도 움직이지 않아, 커서 줄이
 *   헤더 밑에 있을 때 저장하면 레이블·커서 줄·문구가 모두 가려진 채 남았다. 위끝을 맞추면 커서 줄이 헤더 아래로 내려온다.
 * - 포커스 스크롤이 없거나(칸에 이미 포커스가 있음, focus의 preventScroll 등) 화면 키보드가 아래쪽을 가리면 필드가 보이는 영역
 *   아래에 남는다. 아래끝도 맞추므로 포커스 스크롤이 어떻게 되든 같은 규칙으로 보인다.
 * - 4의 window.scrollBy는 문서(layout viewport)만 옮긴다. 확대(핀치)·화면 키보드로 보이는 영역이 layout viewport보다 작을 때
 *   문서가 스크롤 끝에 막히면(스크롤 범위 0 포함) 남은 만큼이 옮겨지지 않고 보이는 영역도 그대로라 지킬 범위가 보이지 않았다
 *   (확대 2배 실측: scrollBy는 scrollY만 바꾸고 visualViewport.offsetTop은 그대로). 5가 그 남은 만큼을 옮긴다.
 * - 제출 처리기 안에서 그리기 전에 한 번에 옮긴다. 페이지에 scroll-behavior를 지정하지 않았고 instant로 부른다.
 */
function revealInvalidField(
  control: HTMLInputElement | HTMLTextAreaElement,
  error: HTMLElement | null,
  header: HTMLElement | null,
): void {
  const input = inputPosition(control)
  const label = control.labels?.[0] ?? control
  const labelSpan = spanOf(label)
  const errorSpan = error === null ? undefined : spanOf(error)
  const visible = visibleArea(header)
  // 2. 이미 보임(여백 없이)
  const shown = (span: Span) => span.top >= visible.top && span.bottom <= visible.bottom
  if (shown(labelSpan) && shown(input) && (errorSpan === undefined || shown(errorSpan))) return

  // 1·3. 지킬 범위
  const roomMax = largestRoom(header, visible)
  const keepsLabel = input.bottom - labelSpan.top <= roomMax
  const keepTop = keepsLabel ? labelSpan.top : input.top
  const keepsError = errorSpan !== undefined && errorSpan.bottom - keepTop <= roomMax
  const keepBottom = keepsError ? Math.max(input.bottom, errorSpan.bottom) : input.bottom

  // 4. 문서 스크롤(지금 한 화면 기준). 아래끝 허용 오차는 보이는 영역을 옮길 수 있을 때만 둔다(REVEAL_TOLERANCE_PX 참고)
  const viewTop = visible.top + REVEAL_GAP_PX
  const bottomTolerance = movableViewport() ? REVEAL_TOLERANCE_PX : 0
  let dy = 0
  if (keepTop < viewTop || keepBottom - keepTop > visible.bottom - viewTop) {
    if (Math.abs(keepTop - viewTop) > REVEAL_TOLERANCE_PX) dy = keepTop - viewTop
    // 범위가 지금 한 화면에 들어가는데 위끝을 바깥쪽으로 반올림해 맞추면(Math.floor) 아래끝이 보이는 영역 아래로 1px 미만 넘칠 수
    // 있다. 그대로 두면 다시 저장할 때 그 아래끝을 맞추려고 1px 움직인다(Chromium 실측: 일반 경로, 글자 110%·보이는 높이 143px에서
    // 레이블~커서 줄이 한 화면과 1px 미만 차이일 때). 그때는 안쪽으로 반올림해 위끝이 여백 안으로 1px 미만 들어가게 둔다(허용 오차 안,
    // 헤더에는 가리지 않는다)
    if (dy < 0 && keepBottom - keepTop <= visible.bottom - viewTop && keepBottom - Math.floor(dy) > visible.bottom + bottomTolerance) {
      dy = Math.ceil(dy)
    }
  } else if (keepBottom > visible.bottom + bottomTolerance) {
    dy = keepBottom - visible.bottom
  }
  const controlTop = control.getBoundingClientRect().top
  if (dy !== 0) scrollPageBy(dy)
  // 5. 스크롤한 뒤의 같은 지킬 범위. 입력 위치(가사 칸은 커서 줄)는 칸과 함께 움직이므로 칸이 움직인 만큼 옮긴다. 페이지
  // 스크롤은 칸 안 배치를 바꾸지 않으므로 복제 칸으로 다시 재지 않는다
  revealInVisualViewport(
    () => {
      const moved = control.getBoundingClientRect().top - controlTop
      const inputBottom = input.bottom + moved
      const keptErrorBottom = keepsError ? error?.getBoundingClientRect().bottom : undefined
      return {
        top: keepsLabel ? label.getBoundingClientRect().top : input.top + moved,
        bottom: keptErrorBottom === undefined ? inputBottom : Math.max(inputBottom, keptErrorBottom),
      }
    },
    header,
    roomMax,
  )
}

/** 요소의 화면 좌표 위끝·아래끝 */
function spanOf(element: Element): Span {
  const { top, bottom } = element.getBoundingClientRect()
  return { top, bottom }
}

/**
 * 지금 보이는 영역(화면 좌표, 여백 없음): 위끝은 고정 헤더 아래끝과 보이는 영역(visualViewport) 위끝 중 아래, 아래끝은 보이는 영역
 * 아래끝이다. visualViewport가 없으면 innerHeight를 쓴다. 한 화면은 이 위끝에 여백(REVEAL_GAP_PX)을 더한 곳부터다
 */
function visibleArea(header: HTMLElement | null): Span {
  const viewport = window.visualViewport
  const viewTop = viewport?.offsetTop ?? 0
  return {
    top: Math.max(header?.getBoundingClientRect().bottom ?? 0, viewTop),
    bottom: viewport ? viewport.offsetTop + viewport.height : window.innerHeight,
  }
}

/** 보이는 영역(visualViewport)을 옮길 수 있는가: 보이는 영역이 layout viewport(document.documentElement.clientHeight, 스크롤바 제외)보다 1px 이상 작다 */
function movableViewport(): VisualViewport | null {
  const viewport = window.visualViewport
  return viewport && document.documentElement.clientHeight - viewport.height >= 1 ? viewport : null
}

/**
 * revealInvalidField 1: 지킬 범위를 정하는 한 화면 높이(roomMax).
 * - 보이는 영역을 옮길 수 있으면 보이는 영역을 맨 아래 쪽(위끝 = layout viewport 높이 L - 보이는 영역 높이 h)으로 옮겼을 때의
 *   한 화면 높이 min(h, L - 헤더 아래끝) - 여백이다. 고정 헤더는 layout viewport 위끝(0 ~ 헤더 아래끝)에 붙어 있어 보이는 영역이
 *   아래로 갈수록 헤더가 벗어나 한 화면이 커지고, 거기서 가장 크다. L - h가 헤더 아래끝 이상이면 h - 여백이다. 헤더가 없으면
 *   헤더 아래끝은 0이다. 보이는 영역은 layout viewport 안에서만 움직이므로 지금 한 화면보다 작지 않다.
 * - 옮길 수 없으면(확대·화면 키보드가 없는 일반 경로) 지금 한 화면 높이다. 일반 경로의 판단은 이 기준을 들이기 전과 같다.
 */
function largestRoom(header: HTMLElement | null, visible: Span): number {
  const viewport = movableViewport()
  if (!viewport) return visible.bottom - visible.top - REVEAL_GAP_PX
  const headerBottom = header?.getBoundingClientRect().bottom ?? 0
  return Math.min(viewport.height, document.documentElement.clientHeight - headerBottom) - REVEAL_GAP_PX
}

/**
 * revealInvalidField 5: 문서 스크롤 뒤에도 지킬 범위(measureKeep이 다시 잰 값)가 한 화면에 들지 않으면 남은 만큼 보이는
 * 영역(visualViewport) 자체를 옮긴다. roomMax는 revealInvalidField 1의 높이다.
 * - 보이는 영역이 layout viewport와 같으면(일반 경로) 옮길 곳이 없으므로 다시 재지도 않고 끝낸다. 그때 남는 어긋남은 문서가 끝에
 *   막힌 것이다.
 * - 옮길 수 있는 것은 layout viewport(화면 좌표 0 ~ 그 높이) 안에 있는 부분뿐이다. 지킬 범위를 그 안으로 잘라서 처리한다.
 * - 범위가 roomMax보다 크면(입력 위치 자체가 한 화면보다 큰 극단적인 경우) 위끝을, 아니고 위끝이 한 화면 위끝보다 위면 위끝을
 *   맞춘다: 보이는 영역 위끝을 floor(위끝 - 여백)으로 옮긴다. 아니고 아래끝이 보이는 영역 아래로 나가 있으면 보이는 영역 위끝을
 *   ceil(아래끝 - 보이는 영역 높이)(아래끝이 보이는 가장 작은 정수)로 옮긴다. 어긋남이 1px 이하이면 옮기지 않는다(REVEAL_TOLERANCE_PX).
 *   보이는 영역은 layout viewport 안(0 ~ layout viewport 높이 - 보이는 영역 높이)에서만 움직이므로 그 끝에 닿으면 브라우저가
 *   거기서 멈춘다.
 * - 범위가 지금 한 화면보다 크고 roomMax 이하이면 문서 스크롤(revealInvalidField 4)이 위끝을 한 화면 위끝 max(헤더 아래끝, 보이는
 *   영역 위끝 oT) + 여백에 맞춘 뒤 여기서 아래끝을 맞추며 보이는 영역을 내린다. 이때 옮긴 위끝 oT' = 위끝 + 범위 - 보이는 영역
 *   높이이고, 범위 ≤ roomMax ≤ 보이는 영역 높이 - 여백이며 지금 한 화면이 roomMax보다 작으려면 oT < 헤더 아래끝이어야 하므로
 *   oT' ≤ 헤더 아래끝이다. 그래서 옮긴 뒤의 한 화면 위끝 max(헤더 아래끝, oT') + 여백 = 헤더 아래끝 + 여백 = 위끝: 아래끝을 맞춰도
 *   위끝이 한 화면 안에 남는다(헤더가 그만큼 벗어나 한 화면이 범위만큼 커진다). 또 범위 ≤ L - 헤더 아래끝 - 여백이라 oT' ≤ L - 보이는
 *   영역 높이로 보이는 영역이 닿을 수 있는 자리다. 위끝이 이미 한 화면 위끝보다 아래에 있으면(문서가 막힘) oT'는 그보다 작아 위끝이
 *   더 여유 있게 남는다.
 * - 고정 헤더는 layout viewport에 붙어 있어 보이는 영역을 옮겨도 화면 좌표가 그대로다. 위로 막힌 문서 맨 위에서는 폼이 헤더 아래
 *   여백보다 아래에서 시작하므로 위끝을 맞추면 헤더는 보이는 영역 위로 벗어난다.
 */
function revealInVisualViewport(measureKeep: () => Span, header: HTMLElement | null, roomMax: number): void {
  const viewport = movableViewport()
  if (!viewport) return
  const layoutHeight = document.documentElement.clientHeight
  const keep = measureKeep()
  const top = Math.max(keep.top, 0)
  const bottom = Math.min(keep.bottom, layoutHeight)
  if (bottom <= top) return
  const visible = visibleArea(header)
  let target: number
  if (bottom - top > roomMax || top < visible.top + REVEAL_GAP_PX - REVEAL_TOLERANCE_PX) {
    target = Math.floor(top - REVEAL_GAP_PX)
    if (Math.abs(target - viewport.offsetTop) <= REVEAL_TOLERANCE_PX) return
  } else if (bottom > visible.bottom + REVEAL_TOLERANCE_PX) {
    target = Math.ceil(bottom - viewport.height)
  } else {
    return
  }
  scrollVisualViewportTo(Math.max(target, 0), viewport)
}

/**
 * 보이는 영역(visualViewport) 위끝을 화면 좌표 top(정수)으로 옮긴다. 보이는 영역만 옮기는 표준 API가 없어서, 그 자리에 보이지
 * 않는 1px 표지를 body 끝에 잠깐 붙여 scrollIntoView(block start)를 부르고 바로 지운다.
 * - scrollIntoView는 보이는 영역을 먼저 옮기고 남는 몫만 문서 스크롤로 넘긴다(Chromium 실측: 확대 2배·스크롤 범위 0에서 보이는
 *   영역 위끝 0 → 298, scrollY 그대로). 남는 몫(보이는 영역이 끝에 닿은 경우)이 가는 문서 스크롤은 이미 그 방향 끝에 막혀 있다.
 * - 표지 위끝을 정수로 두고 위끝 맞춤(start)으로 부른다. Chromium에서 소수 좌표 표지는 요청한 자리와 1px 넘게 어긋나기도
 *   했다(배율 2.37, 아래끝 맞춤). 정수 좌표 표지의 위끝 맞춤은 요청한 자리와 같거나 1px 아래였다(Chromium 확대 전수 실측: 배율
 *   2.37·3 일부에서 1px 아래, 나머지는 같음). 그 1px는 고치지 않으므로(REVEAL_TOLERANCE_PX) 같은 상태에서 다시 저장해도 움직이지 않는다.
 * - 실제 요소(레이블·문구)에 부르지 않는 이유: 커서 줄과 여백은 맞출 요소가 없고, 요소가 보이는 영역보다 넓으면 가로로도
 *   옮겼다(실측: 문구는 보이는 영역을 왼쪽 끝 맞춤으로 20px, 레이블은 옆으로 옮겨 둔 보이는 영역을 150 → 20으로).
 * - 표지는 보이는 영역 가로 가운데의 폭 1px라서 가로 정렬(기본값 nearest)로 가로 위치가 바뀌지 않는다(확대해 옆으로 옮겨 둔
 *   상태를 그대로 둔다). 세로로도 layout viewport 안에 두므로 문서의 스크롤 범위를 늘리지 않는다.
 * - 문서 기준(absolute)으로 놓는다. html의 화면 좌표를 빼서 문서 좌표로 바꾼다. 화면 기준(fixed) 표지도 Chromium에서는 같았지만
 *   fixed 요소는 문서와 함께 스크롤되지 않아, 그런 요소를 드러내는 스크롤은 엔진마다 다르게 다룰 수 있다.
 * - 스타일은 모두 important로 준다. 작성자 스타일시트의 important 규칙(예: 모든 div의 배치를 바꾸는 규칙)이 요소에 직접 준 값을 이기면
 *   표지가 엉뚱한 자리에 놓인다.
 * - measureContentHeight의 복제 칸처럼 보이지 않고(visibility hidden) 누를 수 없으며(pointer-events none) 보조기기에 나타나지
 *   않는다(aria-hidden). 포커스를 받지 않고 선택·입력값을 건드리지 않으며, 같은 처리기 안에서 지워 그려지지 않는다.
 *   지연(requestAnimationFrame·타이머)은 없다.
 */
function scrollVisualViewportTo(top: number, viewport: VisualViewport): void {
  const origin = document.documentElement.getBoundingClientRect()
  const marker = document.createElement('div')
  for (const [name, value] of [
    ['position', 'absolute'],
    ['top', `${top - origin.top}px`],
    ['left', `${viewport.offsetLeft + viewport.width / 2 - origin.left}px`],
    ['width', '1px'],
    ['height', '1px'],
    ['margin', '0'],
    ['visibility', 'hidden'],
    ['pointer-events', 'none'],
  ] as const) {
    marker.style.setProperty(name, value, 'important')
  }
  marker.setAttribute('aria-hidden', 'true')
  document.body.append(marker)
  marker.scrollIntoView({ block: 'start', behavior: 'instant' })
  marker.remove()
}

/**
 * 입력 위치(화면 좌표의 위끝·아래끝). 한 줄 입력은 칸 전체, 가사 칸은 커서가 있는 줄이다.
 * - 가사 칸의 커서는 선택의 움직이는 끝이다. 뒤쪽으로 넓힌 선택(backward)이면 selectionStart, 아니면 selectionEnd.
 * - 커서 줄은 복제 칸으로 잰다(measureContentHeight). 줄바꿈 수로 어림하면 자동 줄바꿈을 세지 못한다. 오류가 난 가사는 공백·
 *   보이지 않는 문자뿐이지만 줄바꿈되는 공백(NBSP U+00A0 등)뿐인 긴 줄은 칸 폭에서 여러 줄로 나뉜다(TEXTAREA_CLASS 참고).
 *   어림은 그런 커서 줄을 실제보다 위로 잡아 레이블을 내려도 된다고 잘못 판단했고, 그러면 커서 줄이 화면 아래로 나가거나 문구를
 *   잃었다(Chromium 실측). ASCII 공백·탭·전각 공백 줄은 줄 끝에 매달려 줄바꿈되지 않는다.
 * - 복제 칸에는 커서 앞 글자 뒤에 줄바꿈 하나를 붙여 넣고, 잰 내용 높이에서 줄 높이 하나를 뺀 값을 커서 줄 아래끝까지의 내용 높이로
 *   쓴다. 붙인 줄바꿈 뒤의 빈 줄은 높이가 정확히 줄 높이 하나다. 커서 앞 글자에서 끝내면 커서 줄이 줄바꿈으로 끝나지 않는 마지막
 *   줄이 되어, 폼 피드(U+000C)처럼 높이 없는 글자만 있는 줄은 높이 0인 줄(CSS 2.1 9.4.2)로 재어져 1줄 짧게 잡혔다(Chromium 실측:
 *   칸에 포커스가 남은 채 저장하면 커서가 화면 아래로 1줄 벗어났다. 자동 줄바꿈된 NBSP 줄 뒤에서도 같았다). 실제 칸에서는 그 줄
 *   뒤에 줄바꿈이나 커서가 있어 한 줄 높이를 가진다. 붙인 줄바꿈이 그 줄을 보존된 줄바꿈으로 끝나게 해 실제 칸과 같게 잰다.
 * - 배치를 계산하지 않는 환경(복제 칸의 높이가 0, 예: jsdom)에서만 (커서 앞 줄바꿈 수 + 1) × 줄 높이로 어림한다. 이 어림을 실제
 *   브라우저에서 아래 한계로 쓰면 소수 줄 높이(글자 크기 110% 등)에서 실제 줄 간격보다 커서 긴 가사에서 커서 줄을 수십 px 아래로
 *   잡았다(Chromium 실측: 빈 줄 2000개에서 글자 85%·110%·130%일 때 +38~44px).
 * - 칸이 안에서 넘치는데 커서 줄이 칸 안에서 보이지 않으면 먼저 칸 안 스크롤을 옮겨 커서 줄을 보인다(revealLineInBox).
 * - 줄 아래끝 = 칸 위끝 + 위 테두리 + 위 여백 + 잰 내용 높이 - 칸 안 스크롤(scrollTop), 줄 위끝 = 아래끝 - 줄 높이.
 *   field-sizing을 지원하지 않는 브라우저는 칸 안에서 스크롤하므로 scrollTop을 뺀다. 지금 가사 칸은 Tailwind preflight로
 *   테두리가 0이고 경계(ring)는 box-shadow라 배치에 들어가지 않지만, 테두리를 바꿔도 맞도록 계산에 넣어 둔다.
 * - 잰 내용 높이(scrollHeight)는 정수로 반올림되고 빼는 줄 높이는 계산 스타일 값이라, 커서 줄 위치는 실제와 0.5px 남짓까지
 *   어긋날 수 있다. 그만큼 커서 줄 상자 아래끝이 맞춘 자리보다 아래에 남을 수 있지만(Chromium 실측: 확대 2.37배·글자 17.3px에서
 *   보이는 영역 아래로 0.39px), 줄 상자 아래쪽에는 글자 상자 밖 줄 간격 여백이 있어(이 글꼴에서 글자 16~32px일 때 3~7px) 글자는
 *   가려지지 않는다.
 */
function inputPosition(control: HTMLInputElement | HTMLTextAreaElement): Span {
  const rect = control.getBoundingClientRect()
  if (!(control instanceof HTMLTextAreaElement)) return { top: rect.top, bottom: rect.bottom }
  const style = getComputedStyle(control)
  const lineHeight = px(style.lineHeight) || px(style.fontSize) * 1.2
  const caret = control.selectionDirection === 'backward' ? control.selectionStart : control.selectionEnd
  const before = control.value.slice(0, caret)
  const measured = measureContentHeight(control, style, before + '\n')
  const contentHeight = measured > 0 ? measured - lineHeight : before.split('\n').length * lineHeight
  // 칸 안 스크롤 좌표(칸 내용의 위끝 = 0, 위 여백 포함)에서 커서 줄 아래끝
  const lineBottom = px(style.paddingTop) + contentHeight
  revealLineInBox(control, style, lineBottom - lineHeight, lineBottom)
  const bottom = rect.top + px(style.borderTopWidth) + lineBottom - control.scrollTop
  return { top: bottom - lineHeight, bottom }
}

/**
 * 가사 칸이 안에서 넘치고(scrollHeight > clientHeight) 커서 줄(칸 안 스크롤 좌표 lineTop ~ lineBottom)이 칸의 보이는 내용
 * 영역(scrollTop ~ scrollTop + clientHeight) 밖이면, 칸 안 스크롤을 가장 적게 옮겨 커서 줄을 칸 안에 보인다. 포커스가 칸으로
 * 옮겨 올 때 브라우저가 하는 일이다.
 * - 칸이 안에서 넘치는 경우: field-sizing을 지원하지 않는 브라우저, 사용자가 손잡이로 칸 높이를 정한 경우. 칸에 이미 포커스가
 *   있으면(버튼을 눌러도 포커스가 칸에 남는 브라우저) focus()가 아무것도 하지 않아 칸 안에서 잘린 커서 줄이 그대로 남는다. 그 위치를
 *   그대로 쓰면 페이지를 칸 밖의 커서 줄 쪽으로(문서 끝까지) 스크롤해 레이블은 헤더 밑으로 가고 커서는 여전히 칸 안에서 잘렸다
 *   (Chromium 실측, 568x320).
 * - 옮길 때는 커서 줄 위나 아래로 칸의 여백만큼 함께 보인다. 그래서 첫 줄·끝 줄에서는 칸 안 스크롤이 0·최대가 되어 Chromium이
 *   포커스를 옮길 때와 같다(실측). 가운데 줄에서 Chromium은 커서 줄을 칸 가운데에 두지만 여기서는 가장 적게 옮긴다. 여백 없이
 *   맞추면 커서 줄이 칸 가장자리에 붙는다(Chromium은 커서 글자 상자만 맞춰 줄 상자 아래 3px가 잘린 채 두기도 했다).
 * - 칸이 내용만큼 늘어나는(field-sizing content) 일반 경로에서는 넘치지 않으므로 아무것도 하지 않는다.
 */
function revealLineInBox(control: HTMLTextAreaElement, style: CSSStyleDeclaration, lineTop: number, lineBottom: number): void {
  const { scrollTop, clientHeight } = control
  if (control.scrollHeight <= clientHeight || (lineTop >= scrollTop && lineBottom <= scrollTop + clientHeight)) return
  const top = lineTop - px(style.paddingTop)
  const bottom = lineBottom + px(style.paddingBottom)
  control.scrollTop = lineTop < scrollTop || bottom - top > clientHeight ? top : bottom - clientHeight
}

/** 계산 스타일의 길이 값(px 문자열)을 숫자로. 'normal'·'auto' 등은 0 */
function px(value: string): number {
  return parseFloat(value) || 0
}

/**
 * 가사 칸에서 줄이 바뀌는 자리를 정하는 계산 스타일. 복제 칸에 그대로 옮긴다: 내용 폭을 정하는 상자 크기 기준·좌우 여백·좌우
 * 테두리, 글꼴, 공백·줄바꿈 규칙(white-space·word-break·overflow-wrap·line-break 등), 글자·낱말 간격, 들여쓰기, 탭 폭, 쓰기 방향.
 * 위아래 여백·테두리는 옮기지 않는다(복제 칸에서는 0으로 두어 scrollHeight가 곧 내용 높이가 되게 한다. 위 여백·테두리는
 * inputPosition이 실제 칸에서 더한다). 줄 높이는 비율로 바꿔 따로 옮긴다(lineHeightRatio). 브라우저가 모르는 속성은 빈 값이라
 * 옮겨도 아무 일도 하지 않는다.
 * 줄바꿈 방식은 단축 속성 대신 두 세부 속성(text-wrap-mode·text-wrap-style)으로 옮긴다. 값은 같고, 단축 속성 이름을 소스에
 * 그대로 적으면(주석 포함) Tailwind가 같은 이름의 유틸리티 클래스로 읽어 쓰지 않는 규칙을 CSS에 넣는다(빌드 CSS 비교로 확인).
 */
const TEXT_LAYOUT_PROPERTIES = [
  'box-sizing',
  'padding-left',
  'padding-right',
  'border-left-width',
  'border-left-style',
  'border-right-width',
  'border-right-style',
  'font-family',
  'font-size',
  'font-size-adjust',
  'font-style',
  'font-weight',
  'font-stretch',
  'font-variant',
  'font-feature-settings',
  'font-variation-settings',
  'font-kerning',
  'font-optical-sizing',
  'font-synthesis',
  'text-rendering',
  'letter-spacing',
  'word-spacing',
  'text-indent',
  'text-transform',
  'tab-size',
  'white-space',
  'white-space-collapse',
  'text-wrap-mode',
  'text-wrap-style',
  'word-break',
  'overflow-wrap',
  'line-break',
  'hyphens',
  'text-spacing-trim',
  'text-autospace',
  'direction',
  'unicode-bidi',
  'writing-mode',
] as const

/**
 * 복제 칸에 줄 높이: 실제 칸의 '계산 줄 높이 / 계산 글자 크기' 비율(단위 없는 수). 줄 높이가 normal이면 그대로 옮긴다.
 * 계산 줄 높이(px)를 그대로 옮기지 않는 이유: 가사 칸의 줄 높이는 단위 없는 1.625(leading-relaxed)이고, Chromium은 단위 없는 줄
 * 높이와 같은 값의 px 줄 높이를 줄 상자에 다르게 반올림한다. 글자 크기가 소수일 때(html 글자 85%·110%·130% 등) px로 옮긴 복제
 * 칸은 줄마다 1/64px 크게 배치되어 긴 가사에서 커서 줄을 수십 px 아래로 잡았다(Chromium 실측: 글자 110%에서 줄 간격 28.578125px
 * 대 28.59375px, 빈 줄 2000개에서 +32px). 같은 비율로 주면 실제 칸과 같은 식으로 배치된다.
 */
function lineHeightRatio(style: CSSStyleDeclaration): string {
  const lineHeight = px(style.lineHeight)
  const fontSize = px(style.fontSize)
  return lineHeight > 0 && fontSize > 0 ? String(lineHeight / fontSize) : style.lineHeight
}

/**
 * 가사 칸(control)에 text만 들어 있을 때의 내용 높이(px). 보이지 않는 복제 textarea에 text를 넣고 scrollHeight를 잰다.
 * 브라우저가 실제 칸과 같은 폭·글꼴·줄바꿈 규칙으로 배치하므로 자동 줄바꿈(NBSP 줄, 긴 줄)까지 실제 칸과 같게 센다.
 * - 높이 0·최소 높이 0·field-sizing fixed·overflow hidden: 내용에 맞춰 늘어나지 않고 내용 높이가 scrollHeight로만 나온다.
 * - 내용 폭: 계산된 width(box-sizing·좌우 여백·테두리를 함께 옮겨 같은 상자 기준)에서 실제 칸의 세로 스크롤바 폭을 뺀다.
 *   field-sizing을 지원하지 않는 브라우저는 칸 안에서 스크롤해 스크롤바만큼 내용 폭이 좁고, 복제 칸은 overflow hidden이라
 *   스크롤바가 없다.
 * - 스타일은 모두 important로 준다. 작성자 스타일시트의 important 규칙(예: 모든 textarea의 높이를 고정하는 규칙)이 요소에 직접 준 값을
 *   이기면 복제 칸 높이가 고정되어 scrollHeight가 내용 높이가 아니게 되고, 그 값으로 칸 안 스크롤을 잘못 옮겼다(Chromium 실측).
 * - 붙이는 곳: body 끝, position absolute로 문서 왼쪽 위. 실제 칸 옆(필드의 flex 열)에 넣으면 React가 그리는 DOM 사이에 남의
 *   노드가 끼고, 형제·:last-child 같은 구조 선택자와 필드 배치에 끼어들 수 있다. body는 앱 루트(#root) 밖이라 그런 일이 없다.
 *   상속값 가운데 줄바꿈에 영향을 주는 것은 위 목록으로 모두 옮기고, 나머지(lang 등)는 칸과 마찬가지로 html에서 온다.
 *   흐름 밖·문서 맨 위에 높이 0이라 문서 높이·스크롤 범위도 바뀌지 않는다.
 * - visibility hidden·pointer-events none·resize none·aria-hidden·tabindex -1: 보이지 않고 누르거나 포커스할 수 없으며 보조기기에도
 *   나타나지 않는다. id·name·aria-describedby 등 속성은 옮기지 않는다(id 중복, 폼·설명 연결에 끼지 않게).
 * - 넣은 즉시 재고 같은 처리기 안에서 바로 지운다(그리기 전이라 화면에 나타나지 않는다). 지연(requestAnimationFrame·타이머)은 없다.
 * 배치를 계산하지 않는 환경(jsdom)에서는 0을 돌려준다.
 */
function measureContentHeight(control: HTMLTextAreaElement, style: CSSStyleDeclaration, text: string): number {
  const probe = document.createElement('textarea')
  const set = (name: string, value: string) => probe.style.setProperty(name, value, 'important')
  for (const name of TEXT_LAYOUT_PROPERTIES) set(name, style.getPropertyValue(name))
  set('line-height', lineHeightRatio(style))
  const scrollbar = Math.max(
    0,
    control.offsetWidth - control.clientWidth - px(style.borderLeftWidth) - px(style.borderRightWidth),
  )
  set('width', `${px(style.width) - scrollbar}px`)
  for (const [name, value] of [
    ['min-width', '0'],
    ['max-width', 'none'],
    ['height', '0'],
    ['min-height', '0'],
    ['max-height', 'none'],
    ['padding-top', '0'],
    ['padding-bottom', '0'],
    ['border-top-width', '0'],
    ['border-bottom-width', '0'],
    ['field-sizing', 'fixed'],
    ['overflow', 'hidden'],
    ['position', 'absolute'],
    ['top', '0'],
    ['left', '0'],
    ['visibility', 'hidden'],
    ['pointer-events', 'none'],
    ['resize', 'none'],
  ] as const) {
    set(name, value)
  }
  probe.setAttribute('aria-hidden', 'true')
  probe.tabIndex = -1
  probe.value = text
  document.body.append(probe)
  const height = probe.scrollHeight
  probe.remove()
  return height
}

/** 문서를 세로로 dy만큼 바로 스크롤한다. 소수점 픽셀만큼 덜 움직여 레이블·문구 끝이 가려지지 않게 바깥쪽으로 반올림한다 */
function scrollPageBy(dy: number): void {
  window.scrollBy({ top: dy < 0 ? Math.floor(dy) : Math.ceil(dy), behavior: 'instant' })
}

interface SongFormEditorProps {
  pageTitle: string
  route: FormRoute
  /**
   * 폼을 연 시점의 값(수정이면 저장된 원문). 폼이 열린 동안 바꾸지 않는다. 이탈 확인의 변경 판정과, 수정 저장 때 이 폼이 바꾼
   * 칸과 그 뒤 다른 탭에서 바뀐 칸을 가리는 기준이다(planSongUpdate의 base)
   */
  initial: SongFormValues
}

function SongFormEditor({ pageTitle, route, initial }: SongFormEditorProps) {
  const baseId = useId()
  const formId = `${baseId}form`
  const controlId = (field: FieldName) => `${baseId}${field}`
  const errorId = (field: keyof SongFormErrors) => `${baseId}${field}-error`

  // 입력값은 문자열 원문 그대로 둔다(수정이면 저장된 원문에서 시작). 입력 요소는 줄바꿈을 지우거나(input)
  // \r\n·\r을 \n으로 바꿔(textarea) 보여 주므로 상태와 보이는 값이 다를 수 있다. 수정 저장은 화면에 같게 보이는(바꾸지
  // 않은) 필드에 저장 직전에 읽은 저장값 원문을 넘기거나(제목·가사) 아무것도 넘기지 않으므로(가수·번호, 저장소가 지금 값을
  // 유지) 제목만 고쳐도 CRLF가 든 가사 원문이 그대로 남고, 폼을 연 뒤 다른 탭에서 저장한 값도 덮지 않는다(planSongUpdate.
  // 저장 직전에 곡을 읽지 못하면 toSongInput이 초기값 원문을 넘기고 저장소가 거부한다). isFormDirty도 같은 기준이라 묻지
  // 않는다. 이 차이로 React가 값을 다시 넣어도 보이는 값이 같으면 브라우저는 커서·실행 취소 기록을 건드리지 않는다(HTML 표준)
  const [values, setValues] = useState<SongFormValues>(initial)
  const [errors, setErrors] = useState<SongFormErrors>({})
  const [failure, setFailure] = useState<SongSaveFailure | null>(null)
  // 저장을 한 번 시작했으면 true. 상태가 아니라 ref인 이유: 같은 화면이 다시 그려지기 전에 연달아 온
  // 제출(더블 탭·Enter 연타)도 바로 막아야 한다. 저장이 실패하면 풀어서 다시 시도할 수 있게 한다
  const savingRef = useRef(false)
  const headerRef = useRef<HTMLElement>(null)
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
    // 헤더의 '저장'은 스크롤해도 보이므로 가사 아래쪽에서 눌렀을 수 있다. 실패 안내(다른 탭과의 충돌 안내 포함)가 화면 밖에
    // 있으면 보이게 한다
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
      if (control !== null) {
        // 포커스를 옮긴 다음 화면 위치는 revealInvalidField가 한 번에 맞춘다. 브라우저 기본 포커스 스크롤은 고정 헤더를 모르고
        // (커서 줄이 헤더 밑이어도 뷰포트 안이면 움직이지 않는다) 일어나지 않을 때도 있어서 그 결과에 기대지 않는다. 레이블·입력
        // 위치(가사 칸은 커서 줄)·오류 문구가 이미 다 보이면 그대로 두고, 아니면 레이블~입력 위치가 한 화면에 들어가면 레이블부터,
        // 아니면 입력 위치부터 지키고, 칸 아래 오류 문구는 그와 한 화면에 들어갈 때만 함께 보인다. 위가 가려졌으면 위로, 아래가
        // 나가 있으면 아래로 스크롤한다
        control.focus()
        revealInvalidField(control, document.getElementById(errorId(firstInvalid)), headerRef.current)
      }
      return
    }

    if (route.name === 'edit') {
      // 수정: 지금 저장된 곡을 여기서 한 번만 읽어 아래 두 판단(바꾼 것 없는 저장, 다른 탭·창에서 저장한 변경과 합치기)에
      // 함께 쓰고, 같은 동기 처리 안에서 저장까지 마친다.
      // 곡을 읽지 못하면(undefined) 폼을 연 뒤 다른 탭에서 곡이 삭제됐거나 저장값이 손상·접근 불가가 된 것이다. 그때는 바꾼 것이
      // 없어도 맨 아래 저장 경로(toSongInput → saveSong)로 보내 not-found·corrupted·unavailable 안내를 띄우고 입력·주소를
      // 그대로 둔다(저장소가 거부하므로 그 곡을 쓰지 않고 새 곡도 만들지 않는다). 그냥 뷰어로 가면 폼에 남아 있던 그 곡의 마지막
      // 사본이 안내 없이 닫힌다. 폼을 연 뒤 곡 키 자체가 없어졌으면(앱 코드는 이 키를 지우지 않는다) 아래 getSongById 안의
      // 저장소 읽기(getSongs)가 첫 실행처럼 샘플 두 곡을 기록하고 읽는다(쓰기 1회, 저장소 동작). 샘플이 아닌 곡은 그 뒤 곡을
      // 읽지 못해 위의 not-found 안내로 간다. 샘플 곡(고정 ID)은 다시 만든 샘플을 지금 저장값으로 읽으므로 아래 일반 경로가
      // 그 샘플을 다른 탭·창이 저장한 값처럼 다룬다. 바꾼 것이 없으면 안내 없이 뷰어로 가고(폼을 열 때 샘플과 달랐던 사본도
      // 닫힌다), 바꾼 칸이 충돌로 판정되면(폼을 연 시점 값·샘플 값·새 값이 모두 다름) 충돌 안내를 띄우고 수정은 쓰지 않으며
      // (실제로 다른 탭이 저장하지 않았어도 그 문구다), 아니면 샘플에 이 폼이 바꾼 칸만 합쳐 저장한다(바꾸지 않은 칸은 샘플 값).
      const current = getSongById(route.songId)
      if (current !== undefined) {
        // 바꾼 것이 없으면(이탈 확인과 같은 변경 판정) 쓰지 않는다. 저장하면 내용은 같은데 수정 시각만 바뀌어 목록 순서가
        // 달라진다. 키보드로 뷰어 '곡 수정'을 누른 Enter가 한 번 더(연타·길게 눌러 자동 반복) 들어오면 열린 폼의 제목 입력에서
        // 암묵적 제출이 되어 이렇게 된다. 저장에 성공했을 때처럼 원래 뷰어로 돌아간다. 폼을 연 뒤 다른 탭에서 제목 등을 바꿨어도
        // 쓰지 않으므로 그 변경을 덮지 않는다.
        // - savingRef·disarm: 뷰어에서 연 폼이면 돌아가는 이동이 history.back()이라 비동기다. 그 이동이 도착하기 전에 값을
        //   바꾸고 다시 제출해도 쓰지 않고(savingRef), 그 이동과 새로고침·탭 닫기가 이탈 확인에 막히지 않게 한다(disarm).
        //   tests/appIntegration.test.tsx의 '이동 도착 전 값 변경' 시험이 두 줄을 고정한다
        if (!isFormDirty(initial, values)) {
          savingRef.current = true
          disarm()
          finishEditSave(route.songId)
          return
        }
        // 이 폼에서 바꾼 칸만 지금 저장값에 합쳐 저장한다(planSongUpdate). 폼을 연 뒤 다른 탭이나 창에서 다른 칸을 고쳐 저장했으면
        // 그 변경은 그대로 남는다(폼을 연 시점 값을 모두 보내면 그 변경을 안내 없이 되돌린다. 검수 지적: 다른 탭에서 고친 가사가
        // 이 폼의 제목만 고친 저장으로 사라짐).
        // 같은 칸을 양쪽에서 다르게 고쳤으면 저장하지 않는다: saveSong을 부르지 않아(쓰기 0회) 먼저 저장된 내용을 덮어쓰지 않고,
        // 이 폼의 입력도 버리지 않는다. 충돌 안내를 저장 실패 안내 자리에 띄우고 입력·주소·화면과 이탈 확인은 그대로 둔다.
        // savingRef는 잠그지 않는다: 그 칸을 다른 탭 값과 같게 고치면 다시 저장할 수 있고, 저장할 때마다 저장값을 새로 읽으므로
        // 같은 충돌이면 다시 거절한다
        const plan = planSongUpdate(initial, values, current, route.songId)
        if (!plan.ok) {
          setFailure({ kind: 'conflict', fieldLabels: plan.conflicts.map((field) => FIELD_LABELS[field]) })
          return
        }
        saveAndLeave(plan.input)
        return
      }
    }

    // 신규는 ID 없이 다섯 필드를 그대로 넘긴다. 수정인데 위에서 곡을 읽지 못했으면 경로의 ID 그대로(빈 ID도 수정으로) 폼을 연
    // 시점 값을 기준으로 넘겨 저장소가 not-found·corrupted·unavailable로 거부하게 한다(toSongInput 참고)
    saveAndLeave(toSongInput(values, initial, route.name === 'edit' ? route.songId : undefined))
  }

  /** 저장소에 쓴다. 실패하면 입력·주소·화면을 그대로 두고 이유를 알리고, 성공하면 이탈 확인을 끄고 뷰어로 간다 */
  function saveAndLeave(input: SongInput) {
    savingRef.current = true
    const result = saveSong(input)
    if (!result.ok) {
      // 입력·주소·화면은 그대로 두고 이유를 알린다. 다시 저장하거나 취소할 수 있다
      savingRef.current = false
      setFailure({ kind: 'storage', error: result.error, message: result.message })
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
      <header ref={headerRef} className="sticky top-0 z-10 border-b border-white/10 bg-app-bg pt-[env(safe-area-inset-top,0px)]">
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
            <SongSaveFailureNotice failure={failure} />
          </div>
        )}

        {/* noValidate: 브라우저 기본 말풍선 대신 필드 아래 오류 문구로 알린다(필수값 판정은 저장소와 같은 isBlank) */}
        <form id={formId} noValidate onSubmit={handleSubmit} className="flex flex-col gap-6">
          <SongFormField
            controlId={controlId('title')}
            label={FIELD_LABELS.title}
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

          <SongFormField controlId={controlId('artist')} label={FIELD_LABELS.artist}>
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
            <SongFormField controlId={controlId('tjNumber')} label={FIELD_LABELS.tjNumber}>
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
            <SongFormField controlId={controlId('kyNumber')} label={FIELD_LABELS.kyNumber}>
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
            label={FIELD_LABELS.lyrics}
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
