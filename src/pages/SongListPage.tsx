import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent, RefObject } from 'react'
import DataManagementDialog from '../components/DataManagementDialog.tsx'
import { DatabaseBackup, ListMusic, Plus, SearchX, Star, X } from 'lucide-react'
import { loadSongList, toggleFavorite } from '../storage/songStorage.ts'
import { openNewSong, openSongFromList } from '../router.ts'
import { APP_NAME, useDocumentTitle } from '../documentTitle.ts'
import { focusAfterNavigation } from '../focusAfterNavigation.ts'
import { EMPTY_FILTER, filterAndSortSongs, isFilterActive } from '../lib/songFilter.ts'
import type { SongFilter } from '../lib/songFilter.ts'
import { SONG_ACTION_FAILURE_TITLE, songActionFailureDetail } from '../lib/songActionFailureText.ts'
import SongCard from '../components/SongCard.tsx'
import SearchBar from '../components/SearchBar.tsx'
import LoadProblemNotice from '../components/LoadProblemNotice.tsx'

interface SongListPageProps {
  /** 뷰어에서 돌아왔을 때 이 ID의 곡 카드에 포커스를 돌려준다(키보드로 이어서 고를 수 있게) */
  focusSongId: string | null
  /** 검색어·즐겨찾기만 보기. 화면을 오가도 유지되도록 App이 보관한다 */
  filter: SongFilter
  /** 검색·필터 조작 결과를 App에 돌려준다 */
  onFilterChange: (next: SongFilter) => void
}

/** 별(즐겨찾기) 저장이 실패했을 때 그 카드 아래에 보이는 안내 */
interface ToggleFailure {
  /**
   * 실패할 때마다 늘어나는 번호. 안내를 새 요소로 다시 그려(key), 같은 문구로 다시 실패해도
   * 화면 읽기 프로그램이 다시 읽게 한다
   */
  seq: number
  songId: string
  /** 안내 본문. 뷰어 즐겨찾기 실패 안내와 같은 문구(songActionFailureDetail)다 */
  detail: string
  /** 키보드로 누른 별이면 true: 안내가 화면 밖에 있으면 보이게 스크롤한다. 터치·마우스면 스크롤하지 않는다(ToggleFailureNotice 참고) */
  reveal: boolean
}

/**
 * 다시 그린 뒤 옮길 포커스. 누른 버튼이 사라지거나 자리를 옮기면 포커스가 문서 처음(body)으로 사라지므로
 * 이어서 조작할 수 있는 곳으로 옮긴다.
 * - star: 이 곡의 별 버튼(별을 누른 곡, 즐겨찾기만 보기에서 빠진 카드 자리를 이어받은 곡, 안내를 닫은 곡)
 * - first-card: 첫 카드 링크(필터 초기화 뒤)
 * - reset-filter: '필터 초기화' 버튼(즐겨찾기만 보기에서 마지막 카드가 빠졌을 때)
 * reveal이 true면 그 요소가 보이게 스크롤한다. 키보드로 조작했을 때만 쓴다(포커스가 화면 밖에 있으면 이어서
 * 조작하기 어렵다). 터치·마우스로 조작했으면 화면을 움직이지 않는다(별을 이어서 누르는 흐름을 끊지 않게).
 */
type FocusRequest =
  | { target: 'star'; songId: string; reveal: boolean }
  | { target: 'first-card' | 'reset-filter'; reveal: boolean }

/** container 안에서 이 곡의 별 버튼. ID에 어떤 문자가 있어도 되도록 선택자에 넣지 않고 값을 비교한다 */
function findStarButton(container: HTMLElement | null, songId: string): HTMLButtonElement | null {
  const buttons = container?.querySelectorAll<HTMLButtonElement>('button[data-favorite-for]') ?? []
  for (const button of buttons) {
    if (button.dataset.favoriteFor === songId) return button
  }
  return null
}

/**
 * 포커스를 옮긴다. 이미 그 요소에 있으면 다시 주지 않는다.
 * 스크롤은 reveal일 때만, 화면 밖에 있을 때 가장 가까운 쪽으로 조금만 한다(block: 'nearest'.
 * 카드의 스크롤 여백 덕분에 위쪽 검색창·아래쪽 '곡 추가' 버튼에 가리지 않는다).
 */
function moveFocus(element: HTMLElement | null, reveal: boolean): void {
  if (!element) return
  if (document.activeElement !== element) element.focus({ preventScroll: true })
  if (reveal) element.scrollIntoView({ block: 'nearest' })
}

/**
 * 버튼을 키보드(Enter·Space)로 눌렀는지. 키보드로 누른 click 이벤트는 detail(클릭 횟수)이 0이고,
 * 터치·마우스 클릭은 1 이상이다.
 */
function isKeyboardClick(event: MouseEvent<HTMLElement>): boolean {
  return event.detail === 0
}

/** element가 화면에서 cover(고정된 버튼 등)와 겹쳐 일부가 가려지는지. 변만 맞닿거나 크기가 0이면 겹치지 않은 것으로 본다 */
function isCoveredBy(element: HTMLElement, cover: HTMLElement | null): boolean {
  if (cover === null) return false
  const a = element.getBoundingClientRect()
  const b = cover.getBoundingClientRect()
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
}

// '즐겨찾기만 보기' 토글. 켜지면 별과 같은 노란색으로 칠하고 별을 채워, 색과 모양으로 함께 상태를 보인다.
// 경계 링은 페이지 배경 대비 3:1 이상이 되게 둔다(꺼짐 ring-white/40 약 3.8:1, 켜짐 ring-amber-300/50 약 4.0:1).
// 포커스 링 색(outline-app-focus)은 평소에도 지정한다(이유는 SongCard 주석 참고).
// list-scroll-margin(index.css): 키보드로 포커스할 때 위쪽 고정 검색창 밑으로 들어가지 않게 한다.
// Tailwind가 소스에서 클래스 이름을 찾을 수 있게 클래스는 문자열로 온전히 적는다
const FAVORITES_TOGGLE_CLASS = {
  on: 'list-scroll-margin inline-flex min-h-12 items-center gap-2 rounded-full bg-amber-300/15 px-4 text-sm font-semibold text-amber-100 ring-1 ring-amber-300/50 transition-colors hover:bg-amber-300/20 focus-visible:outline-2 focus-visible:outline-offset-2 outline-app-focus active:bg-amber-300/25',
  off: 'list-scroll-margin inline-flex min-h-12 items-center gap-2 rounded-full bg-app-surface px-4 text-sm font-semibold text-zinc-300 ring-1 ring-white/40 transition-colors hover:bg-app-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 outline-app-focus active:bg-app-surface-active',
}

/** 곡 목록 화면: 검색, 즐겨찾기만 보기, 곡 카드(뷰어 링크 + 별), 빈 상태, 곡 추가 */
export default function SongListPage({ focusSongId, filter, onFilterChange }: SongListPageProps) {
  // 복구 직후에도 목록과 저장소 상태를 동시에 갱신한다.
  const [initial] = useState(loadSongList)
  const [loadStatus, setLoadStatus] = useState(initial.loadStatus)
  // 저장 배열 순서 그대로 둔다. 별을 바꾸면 저장소가 돌려준 곡으로 그 자리만 바꾼다(동률 정렬이 저장 순서를 따른다)
  const [songs, setSongs] = useState(initial.songs)
  const [managing, setManaging] = useState(false)
  const [toggleFailure, setToggleFailure] = useState<ToggleFailure | null>(null)
  const failureSeqRef = useRef(0)
  const focusRequestRef = useRef<FocusRequest | null>(null)
  const mainRef = useRef<HTMLElement>(null)
  const resetFilterRef = useRef<HTMLButtonElement>(null)
  const firstSongButtonRef = useRef<HTMLButtonElement>(null)
  const listHeadRef = useRef<HTMLDivElement>(null)
  const addSongButtonRef = useRef<HTMLButtonElement>(null)
  // 별 실패 안내 상자(ToggleFailureNotice). 안내를 그리지 않을 때는 null이다
  const failureBoxRef = useRef<HTMLDivElement>(null)
  // '곡 추가' 버튼을 숨기는 중인지(별 실패 안내와 겹치는 동안, syncAddSongHidden 참고).
  // 스크롤할 때마다 재므로 값이 바뀔 때만 상태를 바꾸려고 지금 값을 ref에도 둔다
  const [addSongHidden, setAddSongHidden] = useState(false)
  const addSongHiddenRef = useRef(false)

  useDocumentTitle()

  // 표시용 계산(검색·즐겨찾기만 보기·정렬). 저장소를 부르지 않고 songs·filter도 바꾸지 않는다
  const visibleSongs = useMemo(() => filterAndSortSongs(songs, filter), [songs, filter])
  const filterActive = isFilterActive(filter)

  // 정상 목록(곡 1개 이상)에서만 검색창·즐겨찾기만 보기·'곡 추가' 버튼을 보인다.
  // 손상·접근 불가면 불러오기 문제 안내만, 정상 0곡이면 첫 곡 등록 안내만 보인다(검색할 곡이 없다)
  const hasSongs = loadStatus === 'ok' && songs.length > 0
  const hasNoSongs = loadStatus === 'ok' && songs.length === 0

  useEffect(() => {
    if (focusSongId === null) return
    const cards = Array.from(mainRef.current?.querySelectorAll<HTMLAnchorElement>('a[data-song-id]') ?? [])
    const returned = cards.find((card) => card.dataset.songId === focusSongId)
    // 돌아온 곡의 카드가 없으면(뷰어에서 삭제함, 바꾼 별·제목이 지금의 검색·즐겨찾기만 보기 조건에 맞지 않음 등)
    // 포커스가 문서 처음(body)에 남아 화면 읽기 프로그램이 위치를 잃지 않게, 이어서 조작할 곳으로 옮긴다:
    // 첫 카드 → (결과 0건이면) '필터 초기화' → (곡이 하나도 없으면) '첫 번째 곡 등록하기'.
    // 손상·접근 불가 안내만 보이는 화면에는 옮길 곳이 없어 그대로 둔다
    focusAfterNavigation(returned ?? cards[0] ?? resetFilterRef.current ?? firstSongButtonRef.current)
  }, [focusSongId])

  useEffect(() => {
    // 곡이 하나도 없으면 검색창을 보이지 않으므로, 남아 있던 검색어·즐겨찾기만 보기(예: 검색 중 마지막 곡 삭제)를 비운다.
    // 그대로 두면 다음에 곡을 추가하고 돌아왔을 때 보이지 않던 조건이 새 곡을 가려 '일치하는 곡이 없습니다'가 된다.
    // 화면을 오가도 검색어·필터를 유지하는 규칙(지시서 2절)의 유일한 예외다. 곡이 남아 있으면(결과 0건 포함) 그대로 둔다
    // (tests/songListPage.test.tsx가 두 경우를 함께 고정한다)
    if (hasNoSongs && (filter.query !== '' || filter.favoritesOnly)) onFilterChange(EMPTY_FILTER)
  }, [hasNoSongs, filter, onFilterChange])

  useLayoutEffect(() => {
    // 화면에 그리기 전에 포커스를 옮긴다(버튼이 사라진 뒤 포커스가 body로 가는 순간을 보이지 않게)
    const request = focusRequestRef.current
    if (request === null) return
    focusRequestRef.current = null
    switch (request.target) {
      case 'star':
        moveFocus(findStarButton(mainRef.current, request.songId), request.reveal)
        break
      case 'first-card':
        moveFocus(mainRef.current?.querySelector<HTMLAnchorElement>('a[data-song-id]') ?? null, request.reveal)
        break
      case 'reset-filter':
        moveFocus(resetFilterRef.current, request.reveal)
        break
    }
  })

  /**
   * 별 실패 안내가 오른쪽 아래 고정 '곡 추가' 버튼과 겹치는지 재서, 겹치는 동안만 버튼을 숨긴다(값이 바뀔 때만 상태를 바꾼다).
   *
   * 왜 숨기는가: 화면 아래쪽 카드(끝까지 내린 목록의 마지막 카드 등)의 별이 실패하면 안내가 버튼 자리에 생겨, 안내 본문 끝과
   * '안내 닫기'가 버튼에 가리고 닫으려던 누름이 곡 추가 폼을 연다. 그렇다고 안내를 버튼 위로 스크롤해 올리면 누른 별도 함께
   * 올라가, 같은 자리를 다시 누른 재시도가 안내 본문·'안내 닫기'·다른 카드 링크에 떨어진다(ToggleFailureNotice 참고).
   * 그래서 화면은 그대로 두고 버튼을 숨긴다. visibility: hidden(invisible)은 보이지 않고 누를 수 없으며 Tab 순서와
   * 화면 읽기 프로그램에서도 빠지지만 자리(크기)는 그대로라, 숨긴 동안에도 겹침을 잴 수 있다.
   * 안내가 사라지거나(닫기·재시도 성공·다른 카드 성공·검색으로 그 카드가 빠짐) 스크롤해 겹치지 않게 되면 다시 보인다.
   *
   * 예외: 버튼에 포커스가 있으면 숨기지 않는다. 포커스가 있는 버튼을 숨기면 브라우저(Chromium)가 포커스를 문서 처음(body)으로
   * 옮겨 키보드·화면 읽기 프로그램 사용자가 위치를 잃는다. 포커스가 떠나면(onBlur) 다시 잰다.
   * ref와 상태 설정 함수만 쓰므로 처음 만든 함수를 계속 쓴다(스크롤·창 크기 리스너에 그대로 건다).
   */
  const syncAddSongHidden = useCallback(() => {
    const box = failureBoxRef.current
    const addSong = addSongButtonRef.current
    const hidden = box !== null && addSong !== null && document.activeElement !== addSong && isCoveredBy(box, addSong)
    if (hidden === addSongHiddenRef.current) return
    addSongHiddenRef.current = hidden
    setAddSongHidden(hidden)
  }, [])

  // 그릴 때마다 다시 잰다: 안내가 생기거나 사라질 때, 검색·즐겨찾기만 보기로 안내가 화면에서 움직일 때.
  // 키보드로 누른 별의 안내 스크롤(ToggleFailureNotice의 효과)은 자식의 효과라 이보다 먼저 끝나므로, 스크롤한 뒤의 자리를 잰다
  useLayoutEffect(() => {
    syncAddSongHidden()
  })

  // 안내가 있는 동안 스크롤·창 크기 변경(화면 회전 등)으로 겹침이 바뀌면 따라간다(passive: 스크롤을 막거나 늦추지 않는다)
  const hasToggleFailure = toggleFailure !== null
  useEffect(() => {
    if (!hasToggleFailure) return
    window.addEventListener('scroll', syncAddSongHidden, { passive: true })
    window.addEventListener('resize', syncAddSongHidden, { passive: true })
    return () => {
      window.removeEventListener('scroll', syncAddSongHidden)
      window.removeEventListener('resize', syncAddSongHidden)
    }
  }, [hasToggleFailure, syncAddSongHidden])

  function handleToggleFavorite(songId: string, event: MouseEvent<HTMLButtonElement>) {
    const button = event.currentTarget
    // Safari는 버튼을 눌러도 포커스를 주지 않는다. 포커스가 별에 없었으면 별을 누른 뒤에도 옮기지 않는다
    const starHadFocus = document.activeElement === button
    const reveal = isKeyboardClick(event)

    const result = toggleFavorite(songId, songs.find((song) => song.id === songId))
    if (!result.ok) {
      // 별·순서·카드는 그대로 두고(저장되지 않았으므로) 이유를 그 카드 아래에 알린다
      failureSeqRef.current += 1
      setToggleFailure({
        seq: failureSeqRef.current,
        songId,
        detail: songActionFailureDetail('favorite', result.error, result.message),
        reveal,
      })
      return
    }

    // 저장소가 돌려준 최신 곡(isFavorite·updatedAt)으로 그 자리만 바꾼다. 정렬은 visibleSongs가 다시 계산한다
    const updated = result.value
    const nextSongs = songs.map((song) => (song.id === updated.id ? updated : song))
    const nextVisible = filterAndSortSongs(nextSongs, filter)
    if (nextVisible.some((song) => song.id === updated.id)) {
      // 카드가 정렬 위치를 옮기면 React가 요소를 옮기면서 포커스가 풀릴 수 있으므로 별에 다시 준다
      if (starHadFocus) focusRequestRef.current = { target: 'star', songId: updated.id, reveal }
    } else {
      // 즐겨찾기만 보기에서 별을 꺼 카드가 빠졌다. 그 자리를 이어받은 카드(마지막이었으면 바로 앞 카드)의 별로,
      // 남은 카드가 없으면 '필터 초기화' 버튼으로 포커스를 옮긴다
      const removedIndex = Math.max(0, visibleSongs.findIndex((song) => song.id === updated.id))
      const successor = nextVisible[Math.min(removedIndex, nextVisible.length - 1)]
      focusRequestRef.current = successor
        ? { target: 'star', songId: successor.id, reveal }
        : { target: 'reset-filter', reveal: true }
    }
    setSongs(nextSongs)
    setToggleFailure(null)
  }

  function handleDismissFailure(songId: string, event: MouseEvent<HTMLButtonElement>) {
    setToggleFailure(null)
    // 닫기 버튼이 사라지므로 안내가 붙어 있던 카드의 별로 포커스를 돌려준다
    focusRequestRef.current = { target: 'star', songId, reveal: isKeyboardClick(event) }
  }

  /**
   * 목록 머리(즐겨찾기만 보기·결과 수 줄)가 위쪽 고정 검색창 밑으로 올라가 있으면 검색창 바로 아래로 올린다.
   * 사용자가 검색어·즐겨찾기만 보기를 바꾼 처리기에서만 부른다(목록 복귀 때의 카드 포커스·스크롤 복원과 섞지 않는다).
   *
   * 왜 필요한가: 목록을 내린 채 고정 검색창에 입력하면 결과가 줄어 문서가 짧아지고, 브라우저가 스크롤을 새 끝으로
   * 잘라 앞쪽 결과(즐겨찾기 먼저인 정렬상 가장 찾을 법한 곡)와 결과 수가 검색창 위로 숨는다.
   * 처리기 안이라 다시 그리기 전 화면을 잰다. 목록 머리는 결과 목록보다 위에 있어 문서 안 위치가 결과 수와 무관하고,
   * 결과가 줄어 브라우저가 스크롤을 잘라도 머리는 아래로만 움직이므로 미리 올려도 다시 그린 뒤 머리가 가려지지 않는다.
   * 가려져 있을 때만 움직이고(머리가 보이면 그대로) 입력창 포커스는 건드리지 않는다.
   * 멈추는 위치는 머리의 scroll-margin-top(= 고정 검색창 높이)이다.
   */
  function revealListHead() {
    const head = listHeadRef.current
    if (head === null) return
    const marginTop = parseFloat(getComputedStyle(head).scrollMarginTop) || 0
    if (head.getBoundingClientRect().top < marginTop) head.scrollIntoView({ block: 'start' })
  }

  function handleQueryChange(query: string) {
    onFilterChange({ ...filter, query })
    revealListHead()
  }

  function handleToggleFavoritesOnly() {
    onFilterChange({ ...filter, favoritesOnly: !filter.favoritesOnly })
    revealListHead()
  }

  function handleResetFilter(event: MouseEvent<HTMLButtonElement>) {
    // 검색어와 즐겨찾기만 보기를 함께 해제한다. 이 버튼은 곧 사라지므로 전체 목록의 첫 카드로 포커스를 옮긴다
    // (검색창으로 옮기면 휴대폰 키보드가 올라와 목록을 가린다)
    onFilterChange(EMPTY_FILTER)
    focusRequestRef.current = { target: 'first-card', reveal: isKeyboardClick(event) }
  }

  return (
    <>
      <header className="flex items-center justify-between gap-2 px-5 pt-[calc(env(safe-area-inset-top,0px)_+_1rem)] pb-1">
        <h1 className="min-w-0 text-2xl font-bold tracking-tight break-keep wrap-anywhere">{APP_NAME}</h1>
        <button
          type="button"
          aria-label="데이터 관리"
          aria-haspopup="dialog"
          disabled={loadStatus === 'unavailable'}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true })
            setManaging(true)
          }}
          className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full px-2 text-sm font-medium text-zinc-300 hover:bg-white/10 focus-visible:outline-2 outline-app-focus disabled:opacity-50"
        >
          <DatabaseBackup size={20} aria-hidden="true" />
          <span className="hidden min-[20rem]:inline">데이터 관리</span>
        </button>
      </header>
      {managing && (
        <DataManagementDialog
          corrupted={loadStatus === 'corrupted'}
          onClose={() => setManaging(false)}
          onImported={(next) => {
            setLoadStatus('ok')
            setSongs(next)
            setToggleFailure(null)
            onFilterChange(EMPTY_FILTER)
          }}
        />
      )}

      <main
        ref={mainRef}
        // 정상 목록에서는 오른쪽 아래 '곡 추가' 버튼(아래에서 1rem + 높이 3.5rem + 아래쪽 안전 영역)이 끝까지 스크롤한
        // 마지막 카드를 가리지 않도록 버튼보다 2rem 더 높은 아래 여백을 둔다
        className={
          hasSongs
            ? 'px-4 pb-[calc(env(safe-area-inset-bottom,0px)_+_6.5rem)]'
            : 'px-4 pb-[calc(env(safe-area-inset-bottom,0px)_+_2rem)]'
        }
      >
        {loadStatus !== 'ok' && (
          <div className="pt-2">
            <LoadProblemNotice status={loadStatus} />
          </div>
        )}

        {hasNoSongs && (
          <div className="flex flex-col items-center gap-3 px-6 pt-20 text-center text-zinc-400">
            <ListMusic aria-hidden="true" className="size-10 text-zinc-500" />
            <p className="text-lg break-keep">저장된 곡이 없어요</p>
            <button
              ref={firstSongButtonRef}
              type="button"
              onClick={openNewSong}
              className="mt-3 inline-flex min-h-12 items-center gap-2 rounded-full bg-app-focus pr-6 pl-5 font-semibold text-zinc-950 transition-colors hover:bg-sky-300 focus-visible:outline-2 focus-visible:outline-offset-2 outline-app-focus active:bg-sky-400"
            >
              <Plus aria-hidden="true" className="size-5" />
              첫 번째 곡 등록하기
            </button>
          </div>
        )}

        {hasSongs && (
          <>
            {/*
              검색창은 스크롤해도 위에 붙어 있다(sticky). 아래로 지나가는 카드가 비치지 않게 배경을 칠하고,
              main의 좌우 여백(px-4)까지 배경이 닿도록 -mx-4 px-4로 넓힌다.
              위쪽 안전 영역(노치)만큼 띄워 붙었을 때도 입력창이 가리지 않게 한다. 높이는 4rem + 위쪽 안전 영역이다
              (index.css의 list-scroll-margin 위쪽 여백, 아래 목록 머리의 scroll-mt와 맞춘다).
            */}
            <div className="sticky top-0 z-10 -mx-4 bg-app-bg px-4 pt-[calc(env(safe-area-inset-top,0px)_+_0.5rem)] pb-2">
              <SearchBar query={filter.query} onQueryChange={handleQueryChange} />
            </div>

            {/*
              목록 머리. scroll-mt(= 고정 검색창 높이): 검색어·즐겨찾기만 보기를 바꿨을 때 이 줄을 검색창 바로 아래로
              올리는 위치(revealListHead). list-scroll-margin(1rem 더 띄움)을 쓰면 위 제목 글자 아랫부분이 검색창 위로 비친다
            */}
            <div
              ref={listHeadRef}
              className="flex scroll-mt-[calc(env(safe-area-inset-top,0px)_+_4rem)] flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-1 pb-3"
            >
              <button
                type="button"
                aria-pressed={filter.favoritesOnly}
                onClick={handleToggleFavoritesOnly}
                className={filter.favoritesOnly ? FAVORITES_TOGGLE_CLASS.on : FAVORITES_TOGGLE_CLASS.off}
              >
                <Star aria-hidden="true" className={filter.favoritesOnly ? 'size-5 fill-current' : 'size-5'} />
                즐겨찾기만 보기
              </button>
              {/* 결과 수. 입력할 때마다 바뀌는 수를 화면 읽기 프로그램이 방해하지 않는 때에 읽어 준다(role="status") */}
              <p role="status" className="text-sm text-zinc-400 tabular-nums">
                {filterActive ? `${songs.length}곡 중 ${visibleSongs.length}곡` : `전체 ${songs.length}곡`}
              </p>
            </div>

            {visibleSongs.length > 0 ? (
              // list-style: none인 목록은 Safari(VoiceOver)가 목록으로 알리지 않으므로 role="list"를 명시한다
              <ul role="list" aria-label="곡 목록" className="flex flex-col gap-3">
                {visibleSongs.map((song) => (
                  <li key={song.id}>
                    <SongCard song={song} onOpen={openSongFromList} onToggleFavorite={handleToggleFavorite} />
                    {toggleFailure?.songId === song.id && (
                      <ToggleFailureNotice
                        key={toggleFailure.seq}
                        boxRef={failureBoxRef}
                        detail={toggleFailure.detail}
                        reveal={toggleFailure.reveal}
                        onDismiss={(event) => handleDismissFailure(song.id, event)}
                      />
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex flex-col items-center gap-3 px-6 pt-16 text-center text-zinc-400">
                <SearchX aria-hidden="true" className="size-10 text-zinc-500" />
                <p className="text-lg break-keep">일치하는 곡이 없습니다</p>
                <button
                  ref={resetFilterRef}
                  type="button"
                  onClick={handleResetFilter}
                  className="list-scroll-margin mt-3 min-h-12 rounded-full bg-white/10 px-6 font-semibold text-app-fg transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 outline-app-focus active:bg-white/20"
                >
                  필터 초기화
                </button>
              </div>
            )}

            {/*
              곡 추가: 오른손 엄지가 닿는 오른쪽 아래에 고정한다. 바깥 상자는 화면 가운데 max-w-md 열과 같은 폭이라
              데스크톱에서도 버튼이 열의 오른쪽 안쪽에 놓인다. 바깥 상자는 누름을 통과시키고(pointer-events-none)
              버튼만 누를 수 있다. 아래쪽 안전 영역(홈 인디케이터) 위에 둔다.
              별 실패 안내와 겹치는 동안은 숨긴다(invisible = visibility: hidden. 이유는 syncAddSongHidden 참고)
            */}
            <div className="pointer-events-none fixed inset-x-0 bottom-0 z-10 mx-auto flex w-full max-w-md justify-end px-4 pb-[calc(env(safe-area-inset-bottom,0px)_+_1rem)]">
              <button
                ref={addSongButtonRef}
                type="button"
                onClick={openNewSong}
                onBlur={syncAddSongHidden}
                className={`pointer-events-auto inline-flex h-14 items-center gap-2 rounded-full bg-app-focus pr-6 pl-5 text-base font-semibold text-zinc-950 shadow-lg shadow-black/50 transition-colors hover:bg-sky-300 focus-visible:outline-2 focus-visible:outline-offset-2 outline-app-focus active:bg-sky-400${addSongHidden ? ' invisible' : ''}`}
              >
                <Plus aria-hidden="true" className="size-6" />곡 추가
              </button>
            </div>
          </>
        )}
      </main>
    </>
  )
}

interface ToggleFailureNoticeProps {
  /** 안내 상자. 목록 화면이 이 상자와 오른쪽 아래 '곡 추가' 버튼의 겹침을 잰다(syncAddSongHidden) */
  boxRef: RefObject<HTMLDivElement | null>
  detail: string
  /** 키보드로 누른 별이면 true. 안내가 화면 밖에 있으면 보이게 스크롤한다 */
  reveal: boolean
  onDismiss: (event: MouseEvent<HTMLButtonElement>) => void
}

/**
 * 별 저장 실패 안내. 실패한 카드 바로 아래에 둔다. 실패할 때만 그린다(빈 role="alert"를 두지 않는다).
 *
 * 왜 카드 바로 아래인가: 목록 위쪽에 두면 아래로 스크롤한 상태에서는 보이지 않고, 안내가 들어간 만큼 카드가 밀려
 * 다시 누르려던 별 자리에 다른 카드가 온다. 카드 아래에 넣으면 누른 별은 제자리에 있어 같은 자리를 다시 눌러 재시도할 수 있다.
 *
 * 왜 터치·마우스로 눌렀을 때는 스크롤하지 않는가: 스크롤하면 누른 별이 손가락·포인터 밑에서 움직이고 그 자리에 안내 본문·
 * '안내 닫기'·아래 카드의 링크가 들어와, 재시도하려던 누름이 아무 일도 하지 않거나 안내를 닫거나 다른 곡 뷰어를 연다.
 * '곡 추가' 버튼과 겹칠 때만 스크롤하던 때에 별이 화면 아래 약 100~260px에 있는 카드에서 실제로 그랬다.
 * 안내가 화면 아래쪽에 생겨 고정 '곡 추가' 버튼과 겹치면 목록 화면이 겹치는 동안 그 버튼을 숨긴다(syncAddSongHidden).
 * 그래서 화면 안에 있는 안내 부분과 '안내 닫기'는 가려지지 않는다. 안내 일부가 화면 아래로 나가면 사용자가 스크롤해 읽는다
 * (목록 아래 여백이 버튼 영역보다 커서 끝까지 내리면 안내 전체가 버튼 위로 올라오고, 그때는 버튼이 다시 보인다).
 *
 * 키보드로 눌렀을 때만(reveal) 안내가 보이게 가장 가까운 쪽으로 조금 스크롤한다. 키보드에는 '같은 자리를 다시 누르기'가
 * 없고 포커스는 누른 별에 그대로 있다. list-scroll-margin의 아래 여백이 버튼 영역보다 1rem 커서 보통 버튼과 겹치지 않고,
 * 그래도 겹치면(안내가 남은 화면보다 큰 경우 등) 터치·마우스 때처럼 버튼을 숨긴다. 이 스크롤은 목록 화면이 겹침을 재기
 * 전에 끝난다(자식의 효과가 부모의 효과보다 먼저 실행된다).
 */
function ToggleFailureNotice({ boxRef, detail, reveal, onDismiss }: ToggleFailureNoticeProps) {
  useLayoutEffect(() => {
    if (reveal) boxRef.current?.scrollIntoView({ block: 'nearest' })
  }, [reveal, boxRef])

  return (
    // list-scroll-margin(index.css): 키보드로 눌러 스크롤해 보일 때 위쪽 검색창·오른쪽 아래 '곡 추가' 버튼에 가리지 않게 한다
    <div
      ref={boxRef}
      className="list-scroll-margin mt-2 flex items-start gap-1 rounded-2xl border border-red-300/30 bg-red-400/10 py-2 pr-1 pl-4"
    >
      {/* 알림 내용만 role="alert"로 읽히게 닫기 버튼은 밖에 둔다 */}
      <div role="alert" className="min-w-0 flex-1 py-1.5 break-keep wrap-anywhere">
        <p className="font-semibold text-red-100">{SONG_ACTION_FAILURE_TITLE.favorite}</p>
        <p className="mt-1 text-sm leading-relaxed text-red-100/80">{detail}</p>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="안내 닫기"
        className="list-scroll-margin flex size-12 shrink-0 items-center justify-center rounded-full text-red-100/80 transition-colors hover:bg-white/10 hover:text-red-50 focus-visible:outline-2 focus-visible:-outline-offset-2 outline-app-focus active:bg-white/15"
      >
        <X aria-hidden="true" className="size-5" />
      </button>
    </div>
  )
}
