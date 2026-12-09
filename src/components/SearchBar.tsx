import { useRef } from 'react'
import { Search, X } from 'lucide-react'

interface SearchBarProps {
  /** 입력창의 검색어 원문. 트림하지 않고 그대로 보여 준다(비교할 때만 양끝 공백을 지우는 일은 filterAndSortSongs가 한다) */
  query: string
  /** 입력할 때마다·지울 때 새 검색어(원문)를 돌려준다 */
  onQueryChange: (next: string) => void
}

/**
 * 목록 상단의 곡 검색 입력창.
 * - 브라우저 기본 지우기(X)는 index.css에서 숨기고, 접근 가능한 이름이 있는 '검색어 지우기' 버튼을 검색어가 있을 때만 둔다.
 *   기본 X는 이름이 없고 브라우저마다 모양·동작이 달라서다.
 * - 지우기는 검색어만 비운다(즐겨찾기만 보기는 그대로). 이어서 다시 입력할 수 있게 입력창에 포커스를 돌려준다.
 *   지우기 버튼은 누르는 순간 사라지므로 포커스를 옮기지 않으면 문서 처음(body)으로 사라진다.
 */
export default function SearchBar({ query, onQueryChange }: SearchBarProps) {
  const inputRef = useRef<HTMLInputElement>(null)

  function handleClear() {
    onQueryChange('')
    inputRef.current?.focus()
  }

  // 검색어 기준: 공백만 입력한 경우도 입력창에 글자가 있으므로 지우기 버튼을 보인다(원문 기준)
  const hasQuery = query !== ''

  return (
    // role="search": 화면 읽기 프로그램의 랜드마크 목록에서 검색 영역으로 바로 이동할 수 있게 한다
    <div role="search" className="relative">
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-zinc-400"
      />
      {/*
        text-base(16px): iOS Safari는 16px보다 작은 입력창에 포커스하면 화면을 확대한다.
        자동 대문자·자동 고침·맞춤법 검사를 끈다. 곡 제목·가수·번호를 그대로 찾을 수 있게 한다(대소문자는 비교 때 무시).
        enterKeyHint 'search': 휴대폰 키보드의 Enter 키를 '검색'으로 보인다. 입력할 때마다 결과가 바뀌므로 따로 제출하지 않는다.
        경계 ring-white/40: 페이지 배경 대비 3:1 이상(곡 폼 입력칸과 같은 값, SongFormPage 주석 참고).
      */}
      <input
        ref={inputRef}
        type="search"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        aria-label="곡 검색"
        placeholder="제목·가수·번호 검색"
        enterKeyHint="search"
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className="h-12 w-full min-w-0 rounded-full bg-app-surface pr-12 pl-12 text-base text-app-fg ring-1 ring-white/40 transition-colors placeholder:text-zinc-400 hover:bg-app-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 outline-app-focus"
      />
      {hasQuery && (
        <button
          type="button"
          onClick={handleClear}
          aria-label="검색어 지우기"
          // 입력창 오른쪽 안쪽에 겹쳐 둔다(입력창 pr-12가 글자와 겹치지 않게 자리를 비워 둔다). 터치 영역 48px
          className="absolute top-0 right-0 flex size-12 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/10 hover:text-app-fg focus-visible:outline-2 focus-visible:-outline-offset-2 outline-app-focus active:bg-white/15"
        >
          <X aria-hidden="true" className="size-5" />
        </button>
      )}
    </div>
  )
}
