/**
 * 곡 카드(SongCard) 별 버튼의 접근 가능한 이름 테스트 (vitest + jsdom). 카드 컴포넌트만 렌더한다.
 *
 * 별 버튼 이름은 '<곡 제목>, <가수> 즐겨찾기'이고, 가수가 없으면 '<곡 제목> 즐겨찾기'다(지시서 2절 '버튼에 곡을
 * 식별할 수 있는 이름'). 제목이 같은 곡(커버곡 등)도 화면 읽기 프로그램의 버튼 목록에서 서로 구분되어야 한다.
 * 가수가 있는지는 저장소·곡 폼과 같은 isBlank 기준이다. 저장소는 공백·보이지 않는 문자뿐인 가수를 빈 가수로 읽어
 * 주므로 그런 가수는 목록(App)으로는 만들 수 없어, 여기서 카드에 직접 넘겨 확인한다.
 * 목록 화면에서 이름으로 고른 곡의 별만 바뀌는지는 tests/songListPage.test.tsx가 확인한다.
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SongCard from '../src/components/SongCard.tsx'
import type { Song } from '../src/types/song.ts'

let root: Root | null = null
let container: HTMLElement | null = null

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(async () => {
  const mounted = root
  if (mounted) {
    await act(async () => {
      mounted.unmount()
    })
  }
  root = null
  container?.remove()
  container = null
  vi.unstubAllGlobals()
})

function song(id: string, title: string, artist: string): Song {
  return { id, title, artist, lyrics: `${title} 가사`, isFavorite: false, createdAt: 1, updatedAt: 1 }
}

/** 카드들을 목록처럼 렌더한다 */
async function renderCards(songs: Song[]): Promise<void> {
  const host = document.createElement('div')
  document.body.append(host)
  container = host
  const created = createRoot(host)
  root = created
  await act(async () => {
    created.render(
      createElement(
        'ul',
        null,
        songs.map((s) =>
          createElement(
            'li',
            { key: s.id },
            createElement(SongCard, { song: s, onOpen: () => {}, onToggleFavorite: () => {} }),
          ),
        ),
      ),
    )
  })
}

function scope(): HTMLElement {
  if (!container) throw new Error('renderCards() 먼저')
  return container
}

/** 별 버튼 이름(문서 순서) */
function starNames(): (string | null)[] {
  return Array.from(scope().querySelectorAll('button[data-favorite-for]')).map((el) => el.getAttribute('aria-label'))
}

/** 카드 링크의 글자(제목·가수·번호 배지 순서) */
function linkTexts(): (string | null)[] {
  return Array.from(scope().querySelectorAll('a[data-song-id]')).map((el) => el.textContent)
}

describe('카드 별 버튼 이름', () => {
  it("제목이 같아도 가수가 다르면 '<제목>, <가수> 즐겨찾기'로 이름이 서로 다르다", async () => {
    await renderCards([song('lemon-1', 'Lemon', '米津玄師'), song('lemon-2', 'Lemon', '커버 가수')])

    const names = starNames()
    expect(names).toEqual(['Lemon, 米津玄師 즐겨찾기', 'Lemon, 커버 가수 즐겨찾기'])
    expect(new Set(names).size).toBe(2)
  })

  it("가수가 없으면 '<제목> 즐겨찾기'다", async () => {
    await renderCards([song('solo', 'Lemon', '')])

    expect(starNames()).toEqual(['Lemon 즐겨찾기'])
    expect(linkTexts()).toEqual(['Lemon'])
  })

  it.each([
    ['공백뿐', ' \t '],
    ['전각 공백', '\u3000'],
    ['제로폭 공백', '\u200B'],
    ['한글 채움 문자', '\u3164'],
  ])("가수가 %s이면(isBlank) 가수가 없는 것으로 보고 '<제목> 즐겨찾기', 카드에도 가수 줄을 두지 않는다", async (_, artist) => {
    await renderCards([song('blank', 'Lemon', artist)])

    expect(starNames()).toEqual(['Lemon 즐겨찾기'])
    expect(linkTexts()).toEqual(['Lemon'])
  })

  it('제목·가수의 양끝 공백은 이름에 넣지 않는다', async () => {
    await renderCards([song('padded', '  Lemon ', ' 米津玄師  ')])

    expect(starNames()).toEqual(['Lemon, 米津玄師 즐겨찾기'])
  })
})
