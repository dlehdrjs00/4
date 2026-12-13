import { useEffect, useId, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { ChevronLeft, Pencil, Star, Trash2 } from 'lucide-react'
import {
  deleteSong,
  getSongById,
  getSongLoadStatus,
  toggleFavorite,
} from '../storage/songStorage.ts'
import type { SongLoadStatus } from '../storage/songStorage.ts'
import type { Song, StorageErrorCode } from '../types/song.ts'
import { goBackToList, openEditFromViewer } from '../router.ts'
import { useDocumentTitle } from '../documentTitle.ts'
import { focusAfterNavigation } from '../focusAfterNavigation.ts'
import Lyrics from '../components/Lyrics.tsx'
import ViewerControls from '../components/ViewerControls.tsx'
import { useViewerSettings } from '../useViewerSettings.ts'
import ConfirmDialog from '../components/ConfirmDialog.tsx'
import LoadProblemNotice from '../components/LoadProblemNotice.tsx'
import ViewerActionFailureNotice from '../components/ViewerActionFailureNotice.tsx'
import type { ViewerAction } from '../components/ViewerActionFailureNotice.tsx'

interface SongViewerPageProps {
  songId: string
}

/** 들어올 때 읽은 상태 */
type ViewerEntry =
  | { kind: 'song'; song: Song }
  /** 곡이 없다. loadStatus가 ok면 삭제됐거나 잘못된 주소, 아니면 저장된 곡 데이터를 읽지 못했다 */
  | { kind: 'missing'; loadStatus: SongLoadStatus }

function readEntry(songId: string): ViewerEntry {
  const song = getSongById(songId)
  if (song) return { kind: 'song', song }
  // getSongById는 손상·접근 불가일 때도 undefined라서 읽기 상태로 '없는 곡'과 '데이터를 읽지 못함'을 구분한다
  return { kind: 'missing', loadStatus: getSongLoadStatus() }
}

/**
 * 가사 뷰어 화면. 화면 높이(h-dvh)에 고정하고 가사 본문만 세로로 스크롤해,
 * 가사를 끝까지 내려도 상단 헤더의 버튼(목록 복귀·즐겨찾기·수정·삭제)이 항상 보이고 눌린다.
 * 쓰기 실패 안내도 가사 영역 안에만 겹쳐 띄우므로 헤더를 가리지 않는다.
 */
export default function SongViewerPage({ songId }: SongViewerPageProps) {
  // App이 곡 ID를 key로 넘기므로 곡이 바뀌면 새로 마운트된다. 들어올 때 한 번 읽는다
  const [entry] = useState(() => readEntry(songId))
  return entry.kind === 'song' ? (
    <SongViewer initialSong={entry.song} />
  ) : (
    <SongMissing loadStatus={entry.loadStatus} />
  )
}

// 헤더 아이콘 버튼. 터치 영역 48px(size-12). 포커스 링 색(outline-app-focus)을 평소에도 지정하는 이유는 SongCard 주석 참고.
// Tailwind가 소스에서 클래스 이름을 찾을 수 있게 클래스는 문자열로 온전히 적는다
const HEADER_BUTTON_CLASS =
  'my-1 flex size-12 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-white/10 focus-visible:outline-2 outline-app-focus active:bg-white/15'

// 즐겨찾기 버튼: 켜지면 목록 카드의 별과 같은 노란색으로 채운 별, 꺼지면 빈 별(색과 모양으로 함께 상태를 보인다)
const FAVORITE_BUTTON_CLASS = {
  on: 'my-1 flex size-12 shrink-0 items-center justify-center rounded-full text-amber-300 transition-colors hover:bg-white/10 focus-visible:outline-2 outline-app-focus active:bg-white/15',
  off: 'my-1 flex size-12 shrink-0 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/10 hover:text-zinc-200 focus-visible:outline-2 outline-app-focus active:bg-white/15',
}

/** 헤더의 목록 복귀 버튼(곡이 있을 때와 없을 때 같은 모양·이름) */
function BackToListButton() {
  return (
    <button
      type="button"
      onClick={goBackToList}
      aria-label="목록으로 돌아가기"
      className={HEADER_BUTTON_CLASS}
    >
      <ChevronLeft aria-hidden="true" className="size-7" />
    </button>
  )
}

// ---------------------------------------------------------------------------
// 곡이 있을 때
// ---------------------------------------------------------------------------

/** 쓰기 실패 안내 */
interface ActionFailure {
  /**
   * 실패할 때마다 늘어나는 번호. 안내를 새 요소로 다시 그려(key), 같은 문구로 다시 실패해도
   * 화면 읽기 프로그램이 다시 읽게 한다
   */
  seq: number
  action: ViewerAction
  error: StorageErrorCode
  message: string
}

const DELETE_CONFIRM_MESSAGE = '이 곡을 삭제할까요? 삭제 후에는 복구할 수 없습니다.'

function SongViewer({ initialSong }: { initialSong: Song }) {
  // 즐겨찾기를 바꾸면 저장소가 돌려준 곡으로 바꾼다. 다시 그릴 뿐 새로 마운트하지 않으므로
  // 가사 본문 요소와 그 스크롤 위치가 그대로다(같은 곡에 머문다)
  const [song, setSong] = useState(initialSong)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [failure, setFailure] = useState<ActionFailure | null>(null)
  const failureSeqRef = useRef(0)
  // 삭제에 성공해 목록으로 가는 중이면 true. history.back()은 비동기라 이동이 끝나기 전에 '삭제'가 다시 눌릴 수 있다
  // (더블 탭 등). 상태가 아니라 ref인 이유: 다시 그리기 전에 연달아 온 누름도 바로 막아 deleteSong을 한 번만 부른다
  const deletedRef = useRef(false)
  const lyricsRef = useRef<HTMLElement>(null)
  const { settings, change, restore, unsaved } = useViewerSettings(lyricsRef)
  const favoriteButtonRef = useRef<HTMLButtonElement>(null)
  const deleteButtonRef = useRef<HTMLButtonElement>(null)
  const noticeId = useId()

  // 저장소는 제목이 비어 있는(공백·보이지 않는 문자뿐) 곡을 손상으로 보고 내보내지 않으므로 제목은 항상 있다.
  // 양끝 공백은 화면에서 어차피 보이지 않으므로 지운다(목록 카드와 같다)
  const title = song.title.trim()
  useDocumentTitle(title)

  useEffect(() => {
    // 키보드로 바로 가사를 스크롤(↑↓·Space·PageDown)할 수 있게 가사 본문으로 포커스를 옮긴다.
    // 주소로 바로 연 경우에는 옮기지 않는다(focusAfterNavigation 참고)
    focusAfterNavigation(lyricsRef.current, { preventScroll: true })
  }, [])

  function reportFailure(action: ViewerAction, error: StorageErrorCode, message: string) {
    failureSeqRef.current += 1
    setFailure({ seq: failureSeqRef.current, action, error, message })
  }

  function handleToggleFavorite() {
    if (deletedRef.current) return
    const result = toggleFavorite(song.id, song)
    if (!result.ok) {
      // 저장되지 않았으므로 별은 그대로 두고 이유를 알린다(다시 눌러 재시도할 수 있다)
      reportFailure('favorite', result.error, result.message)
      return
    }
    // 저장소가 돌려준 최신 곡(isFavorite·updatedAt)으로 바꾼다. 목록에 돌아가면 목록이 저장소를 다시 읽어 별·순서가 같다
    setSong(result.value)
    setFailure(null)
  }

  function handleEdit() {
    if (deletedRef.current) return
    openEditFromViewer(song.id)
  }

  function handleRequestDelete(event: MouseEvent<HTMLButtonElement>) {
    if (deletedRef.current) return
    // 대화상자는 닫힐 때 열기 전 포커스로 돌아간다. Safari는 버튼을 눌러도 포커스를 주지 않으므로 먼저 이 버튼에 줘서,
    // 취소하거나 삭제에 실패한 뒤 포커스가 '곡 삭제'로 돌아오게 한다(포인터로 누른 경우 포커스 링은 그려지지 않는다)
    event.currentTarget.focus({ preventScroll: true })
    setConfirmingDelete(true)
  }

  function handleCancelDelete() {
    // 쓰지 않고 닫기만 한다. 포커스는 대화상자가 '곡 삭제'로 돌려준다
    setConfirmingDelete(false)
  }

  function handleConfirmDelete() {
    if (deletedRef.current) return
    const result = deleteSong(song.id, song)
    if (!result.ok) {
      // 곡과 뷰어를 그대로 두고 대화상자를 닫은 뒤 이유를 알린다. 다시 '곡 삭제'를 눌러 재시도할 수 있다
      setConfirmingDelete(false)
      reportFailure('delete', result.error, result.message)
      return
    }
    deletedRef.current = true
    // 대화상자는 닫지 않고 목록으로 간다. 이동이 끝나면 화면과 함께 사라진다.
    // 먼저 닫으면 목록에서 연 뷰어(history.back()으로 돌아감)에서는 이동이 도착하기 전까지 지운 곡이 잠깐 다시 보인다
    goBackToList()
  }

  function handleDismissFailure(event: MouseEvent<HTMLButtonElement>) {
    const action = failure?.action
    // 닫기 버튼이 사라지므로, 그 버튼에 포커스가 있었으면(키보드로 닫음) 실패했던 동작의 버튼으로 돌려준다
    const hadFocus = document.activeElement === event.currentTarget
    setFailure(null)
    if (!hadFocus) return
    const target = action === 'delete' ? deleteButtonRef.current : favoriteButtonRef.current
    target?.focus({ preventScroll: true })
  }

  /** 실패 안내가 이 동작의 것이면 버튼이 안내를 설명으로 가리킨다(버튼에 다시 포커스하면 이유를 함께 읽는다) */
  function describedBy(action: ViewerAction): string | undefined {
    return failure?.action === action ? noticeId : undefined
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      {/*
        헤더: 목록 복귀 → 곡 제목 → 즐겨찾기 → 곡 수정 → 곡 삭제(문서 순서 = Tab 순서, 제목은 포커스되지 않는다).
        아이콘 버튼 네 개(각 48px)를 고정 폭으로 두고 제목만 남는 폭에서 말줄임한다. 320px 폭에서도 제목에 약 110px가 남는다.
        글자를 키우거나(버튼 크기도 rem이라 함께 커진다) 화면을 확대해 제목 자리가 3rem(제목 글자 약 2.7자)보다 좁아질 때만
        즐겨찾기·수정·삭제 묶음이 다음 줄 오른쪽으로 내려가고(flex-wrap·제목 flex-basis 3rem·묶음 ml-auto), 제목은 첫 줄에서
        목록 복귀 옆 폭을 다 쓴다. 한 줄에 우겨 넣으면 제목이 0px로 줄고 오른쪽 버튼이 화면 밖으로 잘린다.
        기준을 3rem으로 낮게 잡은 이유: 두 줄이 되면 가사 영역이 버튼 한 줄 높이(3.5rem, 글자 2배에서 112px)만큼 줄어든다.
        이 화면에서 가장 중요한 것은 가사라, 제목 앞 몇 글자가 보이는 동안은 한 줄을 지킨다. 한 줄에 필요한 폭은 16rem(좌우 여백·간격
        1rem + 버튼 넷 12rem + 제목 3rem)이라 기본 글자의 280·300px 폭, 글자 1.5배의 390px 폭, 글자 2배의 568px 가로 화면은 한 줄이다.
        오른쪽 여백(pr-1)이 좁은 이유: 아이콘이 48px 영역 가운데 있어 아이콘 오른쪽 끝은 화면 끝에서 16px 안쪽이다
      */}
      <header className="flex shrink-0 flex-wrap items-center gap-x-1 border-b border-white/10 pt-[env(safe-area-inset-top,0px)] pr-1 pl-1">
        <BackToListButton />
        <h1 className="min-w-0 flex-[1_1_3rem] truncate text-lg font-semibold">{title}</h1>
        <div className="ml-auto flex shrink-0 items-center">
          <button
            ref={favoriteButtonRef}
            type="button"
            aria-label="즐겨찾기"
            aria-pressed={song.isFavorite}
            aria-describedby={describedBy('favorite')}
            onClick={handleToggleFavorite}
            className={song.isFavorite ? FAVORITE_BUTTON_CLASS.on : FAVORITE_BUTTON_CLASS.off}
          >
            <Star aria-hidden="true" className={song.isFavorite ? 'size-6 fill-current' : 'size-6'} />
          </button>
          <button type="button" aria-label="곡 수정" onClick={handleEdit} className={HEADER_BUTTON_CLASS}>
            <Pencil aria-hidden="true" className="size-6" />
          </button>
          <button
            ref={deleteButtonRef}
            type="button"
            aria-label="곡 삭제"
            aria-describedby={describedBy('delete')}
            onClick={handleRequestDelete}
            className={HEADER_BUTTON_CLASS}
          >
            <Trash2 aria-hidden="true" className="size-6" />
          </button>
        </div>
      </header>

      {/*
        가사 영역 상자: 헤더 아래 남는 높이를 모두 쓰고 가사 본문과 쓰기 실패 안내를 담는다. relative인 이 상자가 안내를 겹쳐 띄우는
        기준이라, 안내는 가사 영역 아래쪽에 붙고 높이도 이 상자를 넘지 않는다(ViewerActionFailureNotice 참고). 뷰어 전체를 기준으로
        띄우면 글자를 키운 작은 화면에서 안내가 위로 자라 헤더 버튼(목록 복귀 포함)을 덮었다.
        가사 본문(main)은 이 상자를 꽉 채우므로 상자가 생겨도 가사 영역의 크기·스크롤은 전과 같다
      */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <main
          ref={lyricsRef}
          tabIndex={0}
          aria-label="가사"
          className="lyrics-viewport min-h-0 flex-1 overflow-y-auto overscroll-y-contain focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-app-focus/60"
        >
          <Lyrics
            lyrics={song.lyrics}
            fontSize={settings.fontSize}
            showOriginal={settings.showOriginal}
            autoStyleLyrics={settings.autoStyleLyrics}
            onRestore={restore}
          />
        </main>

        {failure !== null && (
          <ViewerActionFailureNotice
            key={failure.seq}
            id={noticeId}
            action={failure.action}
            error={failure.error}
            message={failure.message}
            onDismiss={handleDismissFailure}
          />
        )}
      </div>

      {unsaved && (
        <div className="settings-notice flex shrink-0 gap-2 bg-amber-950 px-2 text-sm text-amber-100">
          <p className="min-w-0 flex-1 overflow-y-auto overscroll-contain py-2 break-keep wrap-anywhere" role="status">
            설정을 저장하지 못했어요. 지금 화면에만 적용됩니다.
          </p>
          <button
            className="min-h-[44px] shrink-0 self-center rounded-xl px-2 font-semibold focus-visible:outline-2 outline-app-focus"
            type="button"
            onClick={() => change({})}
          >
            다시 시도
          </button>
        </div>
      )}
      <ViewerControls settings={settings} onChange={change} />

      {/* 처음 포커스는 '취소'라 Enter를 바로 눌러도 지워지지 않는다. Esc는 취소와 같다(ConfirmDialog) */}
      <ConfirmDialog
        open={confirmingDelete}
        message={DELETE_CONFIRM_MESSAGE}
        confirmLabel="삭제"
        cancelLabel="취소"
        destructive
        onConfirm={handleConfirmDelete}
        onCancel={handleCancelDelete}
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// 곡이 없을 때
// ---------------------------------------------------------------------------

/**
 * 없는 곡(삭제됨·잘못된 주소) 또는 저장된 곡 데이터를 읽지 못한 경우. 헤더에는 목록 복귀만 두고
 * (곡이 없으므로 즐겨찾기·수정·삭제 없음) 본문에 안내와 목록 복귀 버튼을 둔다.
 */
function SongMissing({ loadStatus }: { loadStatus: SongLoadStatus }) {
  const backRef = useRef<HTMLButtonElement>(null)
  useDocumentTitle('곡을 찾을 수 없어요')

  useEffect(() => {
    // 키보드로 바로 목록에 돌아갈 수 있게 본문의 버튼으로 포커스를 옮긴다(주소로 바로 연 경우에는 옮기지 않는다)
    focusAfterNavigation(backRef.current, { preventScroll: true })
  }, [])

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <header className="flex shrink-0 items-center gap-1 border-b border-white/10 pt-[env(safe-area-inset-top,0px)] pr-4 pl-1">
        <BackToListButton />
      </header>

      {/* 안쪽을 m-auto로 가운데 두면 낮은 화면(가로 모드 등)에서 넘쳐도 위쪽이 잘리지 않고 스크롤된다 */}
      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pt-6 pb-[calc(env(safe-area-inset-bottom,0px)_+_4rem)]">
        <div className="m-auto flex flex-col items-center gap-3 text-center">
          <h1 className="text-xl font-semibold">곡을 찾을 수 없어요</h1>
          {loadStatus === 'ok' ? (
            <p className="text-zinc-400 break-keep">삭제되었거나 주소가 잘못되었을 수 있어요.</p>
          ) : (
            <LoadProblemNotice status={loadStatus} />
          )}
          <button
            ref={backRef}
            type="button"
            onClick={goBackToList}
            className="mt-3 min-h-12 rounded-full bg-white/10 px-6 font-semibold transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 outline-app-focus active:bg-white/20"
          >
            목록으로 돌아가기
          </button>
        </div>
      </main>
    </div>
  )
}
