/**
 * 목록 검색·필터·정렬(src/lib/songFilter.ts) 테스트 (vitest + jsdom).
 * QA 판정표 2절의 테스트 전용 데이터(A~D, 저장 순서 A·B·C·D, 모든 곡의 가사에 '반딧불')로 표의 행을 하나씩
 * 확인하고, 입력 불변·대소문자·양끝 공백·보이지 않는 문자·번호 없는 곡·isFilterActive를 덧붙여 확인한다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Song } from '../src/types/song.ts'
import { EMPTY_FILTER, filterAndSortSongs, isFilterActive } from '../src/lib/songFilter.ts'
import type { SongFilter } from '../src/lib/songFilter.ts'
import { getSongs } from '../src/storage/songStorage.ts'

const SONGS_KEY = 'karaoke.songs.v1'

/** 모든 곡의 일반 가사. 검색 대상에서 빠졌는지 확인할 낱말 '반딧불'이 들어 있다 */
const LYRICS = '반딧불이 날아오르는 밤\n  반딧불 아래에서 노래해'

/** 테스트가 실수로 고정 데이터를 바꾸지 못하게 얼린다(구현이 곡을 바꾸려 해도 예외로 드러난다) */
function frozenSong(song: Song): Song {
  return Object.freeze(song)
}

// QA 판정표 2절의 표 값 그대로. 번호가 빈 칸인 곡은 속성 자체가 없다(저장소가 빈 번호를 지우는 형태와 같다)
const A = frozenSong({
  id: 'A',
  title: '유리별',
  artist: 'Haru',
  tjNumber: '00123',
  kyNumber: '53001',
  lyrics: LYRICS,
  isFavorite: true,
  createdAt: 10,
  updatedAt: 100,
})
const B = frozenSong({
  id: 'B',
  title: 'Glass Moon',
  artist: '하루',
  tjNumber: '10020',
  kyNumber: '00541',
  lyrics: LYRICS,
  isFavorite: false,
  createdAt: 10,
  updatedAt: 400,
})
const C = frozenSong({
  id: 'C',
  title: '종이별',
  artist: 'Haru',
  kyNumber: '72009',
  lyrics: LYRICS,
  isFavorite: true,
  createdAt: 10,
  updatedAt: 300,
})
const D = frozenSong({
  id: 'D',
  title: '새벽길',
  artist: '미오',
  tjNumber: '81128',
  lyrics: LYRICS,
  isFavorite: false,
  createdAt: 10,
  updatedAt: 200,
})

/** 저장 배열(저장 순서 A, B, C, D) */
const STORED: readonly Song[] = Object.freeze([A, B, C, D])

function ids(songs: readonly Song[]): string[] {
  return songs.map((song) => song.id)
}

/** 빈 필터에 조건을 덧붙여 계산한 결과의 ID 순서 */
function run(filter: Partial<SongFilter>, songs: readonly Song[] = STORED): string[] {
  return ids(filterAndSortSongs(songs, { ...EMPTY_FILTER, ...filter }))
}

/** 여러 테스트가 돌려 보는 대표 필터 */
const SAMPLE_FILTERS: SongFilter[] = [
  { query: '', favoritesOnly: false },
  { query: '   ', favoritesOnly: false },
  { query: ' 별 ', favoritesOnly: false },
  { query: 'hARu', favoritesOnly: false },
  { query: '0054', favoritesOnly: false },
  { query: 'moon', favoritesOnly: true },
  { query: '', favoritesOnly: true },
  { query: '반딧불', favoritesOnly: false },
]

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('QA 판정표 2절: 검색·즐겨찾기·정렬', () => {
  it('초기 목록(빈 필터) → C, A, B, D: 즐겨찾기 그룹이 가장 최근에 수정한 비즐겨찾기 B보다 앞선다', () => {
    expect(run({})).toEqual(['C', 'A', 'B', 'D'])
  })

  it('검색어가 공백뿐이면(반각·탭·전각·줄바꿈) 전체에 일치해 초기 목록과 같다 → C, A, B, D', () => {
    for (const query of [' ', '   ', '\t', '\u{3000}', ' \t\u{3000}\n ']) {
      expect(run({ query }), JSON.stringify(query)).toEqual(['C', 'A', 'B', 'D'])
    }
  })

  it("제목 ' 별 ' → C, A (양끝 공백은 비교할 때만 지운다)", () => {
    expect(run({ query: ' 별 ' })).toEqual(['C', 'A'])
  })

  it("가수 'hARu' → C, A (영문 대소문자 무시)", () => {
    expect(run({ query: 'hARu' })).toEqual(['C', 'A'])
  })

  it("제목 'moon' → B만", () => {
    expect(run({ query: 'moon' })).toEqual(['B'])
  })

  it("TJ '0012' → A (번호를 문자열로 부분 일치시켜 선행 0이 살아 있다)", () => {
    expect(run({ query: '0012' })).toEqual(['A'])
  })

  it("금영 '0054' → B (선행 0 유지)", () => {
    expect(run({ query: '0054' })).toEqual(['B'])
  })

  it("'moon' + 즐겨찾기만 보기 → 0건(곡은 있고 필터가 걸린 상태: '일치하는 곡이 없습니다'를 보일 조건)", () => {
    const filter: SongFilter = { query: 'moon', favoritesOnly: true }
    expect(filterAndSortSongs(STORED, filter)).toEqual([])
    expect(STORED.length).toBeGreaterThan(0)
    expect(isFilterActive(filter)).toBe(true)
  })

  it("'moon' + 즐겨찾기만 보기 0건 상태에서 X(검색어만 지움)를 고른 뒤의 조건(검색어 '', 즐겨찾기만 보기 유지) → C, A", () => {
    // 이 파일은 조건별 결과만 본다. X가 검색어만 지우고 즐겨찾기만 보기를 남기는지(목록 화면의 처리)는
    // tests/songListPage.test.tsx가 실제 검색창과 '검색어 지우기' 버튼으로 확인한다
    expect(run({ query: 'moon', favoritesOnly: true })).toEqual([])
    expect(run({ query: '', favoritesOnly: true })).toEqual(['C', 'A'])
  })

  it("같은 0건 상태에서 필터 초기화(검색어와 즐겨찾기만 보기 모두 해제)를 고르면 → C, A, B, D", () => {
    const zero: SongFilter = { query: 'moon', favoritesOnly: true }
    expect(run(zero)).toEqual([])
    expect(run(EMPTY_FILTER)).toEqual(['C', 'A', 'B', 'D'])
    expect(isFilterActive(EMPTY_FILTER)).toBe(false)
  })

  it("가사에만 있는 '반딧불' → 0건이고, 검색하는 동안 저장소에 쓰지 않는다(setItem 0회, 읽기도 0회)", () => {
    // 실제 목록 화면처럼 저장소가 돌려준 곡 배열로 검색한다
    const raw = JSON.stringify({ initialized: true, songs: STORED })
    localStorage.setItem(SONGS_KEY, raw)
    const songs = getSongs()
    expect(ids(songs)).toEqual(['A', 'B', 'C', 'D'])
    expect(songs.every((song) => song.lyrics.includes('반딧불'))).toBe(true)

    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem')
    const getItem = vi.spyOn(Storage.prototype, 'getItem')
    // 입력할 때마다 다시 계산하는 흐름(한 글자씩 입력)과 즐겨찾기만 보기를 켠 경우까지
    for (const query of ['반', '반딧', '반딧불']) {
      expect(ids(filterAndSortSongs(songs, { query, favoritesOnly: false })), query).toEqual([])
    }
    expect(ids(filterAndSortSongs(songs, { query: '반딧불', favoritesOnly: true }))).toEqual([])

    expect(setItem).not.toHaveBeenCalled()
    expect(removeItem).not.toHaveBeenCalled()
    expect(getItem).not.toHaveBeenCalled()
    vi.restoreAllMocks()
    expect(localStorage.getItem(SONGS_KEY)).toBe(raw)
  })

  it('C와 A의 updatedAt을 같게 설정하면(둘 다 300) 두 곡의 원래 상대 순서 A, C를 유지한다', () => {
    const sameA = { ...A, updatedAt: C.updatedAt }
    expect(run({}, [sameA, B, C, D])).toEqual(['A', 'C', 'B', 'D'])
  })

  it('C와 A의 updatedAt을 같게 설정하면(둘 다 100) 두 곡의 원래 상대 순서 A, C를 유지한다', () => {
    const sameC = { ...C, updatedAt: A.updatedAt }
    expect(run({}, [A, B, sameC, D])).toEqual(['A', 'C', 'B', 'D'])
  })
})

describe('정렬: 동률이면 입력(저장 배열) 순서', () => {
  it('동률의 순서는 ID가 아니라 입력 순서를 따른다(저장 순서가 D, C, B, A이고 C·A 동률이면 C, A)', () => {
    const sameA = { ...A, updatedAt: C.updatedAt }
    expect(run({}, [D, C, B, sameA])).toEqual(['C', 'A', 'B', 'D'])
  })

  it('비즐겨찾기 그룹의 동률도 입력 순서를 유지한다(B·D 동률)', () => {
    const sameD = { ...D, updatedAt: B.updatedAt }
    expect(run({}, [A, B, C, sameD])).toEqual(['C', 'A', 'B', 'D'])
    expect(run({}, [A, sameD, C, B])).toEqual(['C', 'A', 'D', 'B'])
  })

  it('모든 곡의 updatedAt이 같으면 각 그룹 안에서 입력 순서를 그대로 유지한다(12곡, ID 사전순과 다른 순서)', () => {
    // 입력 순서 s0, s1, …, s11. ID 사전순(s0, s1, s10, s11, s2 …)과 다르므로 ID로 가르면 드러난다
    const songs = Array.from({ length: 12 }, (_, i) => ({
      ...A,
      id: `s${i}`,
      isFavorite: i % 3 === 0,
      updatedAt: 500,
    }))
    expect(run({}, songs)).toEqual([
      's0', 's3', 's6', 's9',
      's1', 's2', 's4', 's5', 's7', 's8', 's10', 's11',
    ])
  })

  it('정렬 구현이 비교 함수를 (앞 원소, 뒤 원소) 순서로 불러도 결과가 같다(엔진에 따라 결과가 달라지지 않음)', () => {
    // V8의 정렬은 비교 함수를 (뒤 원소, 앞 원소) 순서로 불러서, 비교 함수가 동률에 0이 아닌 값을 돌려주는 실수가 있어도
    // 우연히 입력 순서가 유지된다. 인자를 반대 순서로 넘기는 정렬 구현에서는 그 실수가 동률 순서를 뒤집으므로,
    // 그런 안정 정렬(삽입 정렬)로 바꿔 계산해도 같은 결과인지 확인한다.
    function insertionSort(items: unknown[], compare: (a: unknown, b: unknown) => number): void {
      for (let i = 1; i < items.length; i += 1) {
        for (let j = i; j > 0 && compare(items[j - 1], items[j]) > 0; j -= 1) {
          ;[items[j - 1], items[j]] = [items[j], items[j - 1]]
        }
      }
    }
    const sameA = { ...A, updatedAt: C.updatedAt }
    const sameD = { ...D, updatedAt: B.updatedAt }
    const twelve = Array.from({ length: 12 }, (_, i) => ({
      ...A,
      id: `s${i}`,
      isFavorite: i % 3 === 0,
      updatedAt: 500,
    }))

    const realSort = Array.prototype.sort
    let sortCalls = 0
    let results: string[][]
    Array.prototype.sort = function (
      this: unknown[],
      compare?: (a: unknown, b: unknown) => number,
    ): unknown[] {
      sortCalls += 1
      if (compare === undefined) throw new Error('비교 함수 없이 정렬했어요')
      insertionSort(this, compare)
      return this
    }
    try {
      results = [
        run({}),
        run({}, [sameA, B, C, D]),
        run({}, [D, C, B, sameA]),
        run({}, [A, sameD, C, B]),
        run({}, twelve),
      ]
    } finally {
      Array.prototype.sort = realSort
    }

    expect(sortCalls).toBeGreaterThan(0)
    expect(results).toEqual([
      ['C', 'A', 'B', 'D'],
      ['A', 'C', 'B', 'D'],
      ['C', 'A', 'B', 'D'],
      ['C', 'A', 'D', 'B'],
      ['s0', 's3', 's6', 's9', 's1', 's2', 's4', 's5', 's7', 's8', 's10', 's11'],
    ])
  })

  it('검색 결과도 같은 규칙으로 정렬한다(번호 부분 일치 "00" → C, A, B)', () => {
    // A(00123·53001), B(10020·00541), C(72009)가 일치하고 D(81128)는 빠진다
    expect(run({ query: '00' })).toEqual(['C', 'A', 'B'])
  })

  it('즐겨찾기만 보기만 켜면 즐겨찾기 곡을 updatedAt 내림차순으로 → C, A', () => {
    expect(run({ favoritesOnly: true })).toEqual(['C', 'A'])
  })

  it('검색 조건과 즐겨찾기만 보기를 동시에 만족하는 곡만 남긴다', () => {
    expect(run({ query: 'haru', favoritesOnly: true })).toEqual(['C', 'A'])
    // B는 가수 '하루'로 검색되지만 즐겨찾기가 아니다
    expect(run({ query: '하루' })).toEqual(['B'])
    expect(run({ query: '하루', favoritesOnly: true })).toEqual([])
    expect(run({ query: '0054', favoritesOnly: true })).toEqual([])
    expect(run({ query: '72009', favoritesOnly: true })).toEqual(['C'])
  })

  it('빈 목록이면 빈 배열', () => {
    expect(filterAndSortSongs([], EMPTY_FILTER)).toEqual([])
    expect(filterAndSortSongs([], { query: 'moon', favoritesOnly: true })).toEqual([])
  })
})

describe('검색 규칙', () => {
  it('영문 대소문자를 섞어도(검색어·곡 데이터 양쪽) 일치한다', () => {
    expect(run({ query: 'GLASS moon' })).toEqual(['B'])
    expect(run({ query: 'gLaSs MoOn' })).toEqual(['B'])
    expect(run({ query: 'glass' })).toEqual(['B'])
    expect(run({ query: 'HARU' })).toEqual(['C', 'A'])
    expect(run({ query: 'haru' })).toEqual(['C', 'A'])
  })

  it('검색어 양끝의 탭·전각 공백·줄바꿈은 지우고 비교한다', () => {
    expect(run({ query: '\t별\u{3000}' })).toEqual(['C', 'A'])
    expect(run({ query: '\u{3000}moon\t' })).toEqual(['B'])
    expect(run({ query: '\n0054\r\n' })).toEqual(['B'])
    expect(run({ query: '\u{3000} hARu \t' })).toEqual(['C', 'A'])
  })

  it('검색어 가운데의 공백은 지우지 않는다(양끝만 지움)', () => {
    expect(run({ query: 'glass moon' })).toEqual(['B'])
    expect(run({ query: 'glassmoon' })).toEqual([])
    expect(run({ query: '유리 별' })).toEqual([])
  })

  it('보이지 않는 문자(U+200B·U+3164·U+FEFF 등)뿐인 검색어는 빈 검색어처럼 전체에 일치한다', () => {
    for (const query of ['\u{200B}', '\u{3164}', '\u{FEFF}', '\u{2060}\u{200D}', '\u{200B}\u{3164} \u{FEFF}\t']) {
      expect(run({ query }), JSON.stringify(query)).toEqual(['C', 'A', 'B', 'D'])
      expect(run({ query, favoritesOnly: true }), JSON.stringify(query)).toEqual(['C', 'A'])
    }
  })

  it('가사는 검색하지 않는다(다른 곡의 가사에 검색어가 대소문자만 달리 들어 있어도 제외)', () => {
    const noisyD = { ...D, lyrics: 'Moonlight HARU 00123 유리별\n반딧불' }
    const songs = [A, B, C, noisyD]
    expect(run({ query: 'moon' }, songs)).toEqual(['B'])
    expect(run({ query: 'haru' }, songs)).toEqual(['C', 'A'])
    expect(run({ query: '00123' }, songs)).toEqual(['A'])
    expect(run({ query: '유리별' }, songs)).toEqual(['A'])
  })

  it('번호는 숫자로 바꾸지 않고 문자열로 부분 일치시킨다', () => {
    expect(run({ query: '00123' })).toEqual(['A'])
    expect(run({ query: '123' })).toEqual(['A'])
    expect(run({ query: '541' })).toEqual(['B'])
    expect(run({ query: '00541' })).toEqual(['B'])
    // 검색어를 숫자로 바꾸면 '000123'도 123이 되어 A에 걸리지만, 문자열로는 어느 번호에도 들어 있지 않다
    expect(run({ query: '000123' })).toEqual([])
  })

  it('번호가 없는 곡: 있는 번호로만 찾고, 없는 번호가 "undefined"·"null" 같은 글자로 검색되지 않는다', () => {
    expect(run({ query: '72009' })).toEqual(['C'])
    expect(run({ query: '81128' })).toEqual(['D'])
    expect(run({ query: 'undefined' })).toEqual([])
    expect(run({ query: 'null' })).toEqual([])
    const noNumbers: Song = {
      id: 'N',
      title: '번호 없는 곡',
      artist: '',
      lyrics: LYRICS,
      isFavorite: false,
      createdAt: 10,
      updatedAt: 50,
    }
    expect(run({ query: '1' }, [noNumbers])).toEqual([])
    expect(run({ query: 'undefined' }, [noNumbers])).toEqual([])
    expect(run({ query: '번호' }, [noNumbers])).toEqual(['N'])
    expect(run({}, [...STORED, noNumbers])).toEqual(['C', 'A', 'B', 'D', 'N'])
  })
})

describe('입력 불변·새 배열', () => {
  it('입력 배열과 곡 객체를 바꾸지 않는다(깊은 비교와 참조), 결과는 새 배열이고 곡은 복사 없이 입력 객체 그대로 담는다', () => {
    const songs = STORED.map((song) => ({ ...song }))
    const snapshot = structuredClone(songs)
    const refs = [...songs]
    for (const filter of SAMPLE_FILTERS) {
      const label = JSON.stringify(filter)
      const result = filterAndSortSongs(songs, filter)
      expect(result, label).not.toBe(songs)
      expect(songs, label).toStrictEqual(snapshot)
      expect(songs, label).toHaveLength(refs.length)
      songs.forEach((song, i) => expect(song, label).toBe(refs[i]))
      for (const song of result) expect(refs, label).toContain(song)
    }
  })

  it('조건이 없어 모든 곡이 남아도 입력 배열 자체가 아니라 새 배열을 돌려준다', () => {
    const songs = [...STORED]
    const result = filterAndSortSongs(songs, EMPTY_FILTER)
    expect(result).not.toBe(songs)
    // 결과를 바꿔도 입력은 그대로다
    result.reverse()
    result.pop()
    expect(ids(songs)).toEqual(['A', 'B', 'C', 'D'])
    expect(run(EMPTY_FILTER, songs)).toEqual(['C', 'A', 'B', 'D'])
  })

  it('입력이 이미 표시 순서여서 순서가 바뀌지 않아도 새 배열을 돌려준다', () => {
    const sorted = [C, A, B, D]
    const result = filterAndSortSongs(sorted, EMPTY_FILTER)
    expect(ids(result)).toEqual(['C', 'A', 'B', 'D'])
    expect(result).not.toBe(sorted)
    result.length = 0
    expect(ids(sorted)).toEqual(['C', 'A', 'B', 'D'])
  })

  it('얼린(Object.freeze) 배열·곡으로도 예외 없이 계산한다(제자리 정렬이나 곡 수정을 하지 않음)', () => {
    expect(Object.isFrozen(STORED)).toBe(true)
    expect(STORED.every((song) => Object.isFrozen(song))).toBe(true)
    for (const filter of SAMPLE_FILTERS) {
      expect(() => filterAndSortSongs(STORED, filter), JSON.stringify(filter)).not.toThrow()
    }
  })

  it('필터 객체도 바꾸지 않는다(입력창의 검색어 원문 유지)', () => {
    const filter: SongFilter = { query: '  hARu\t', favoritesOnly: true }
    filterAndSortSongs(STORED, filter)
    expect(filter).toStrictEqual({ query: '  hARu\t', favoritesOnly: true })
    expect(EMPTY_FILTER).toStrictEqual({ query: '', favoritesOnly: false })
    expect(Object.isFrozen(EMPTY_FILTER)).toBe(true)
  })
})

describe('isFilterActive', () => {
  it('빈 필터는 조건이 없다', () => {
    expect(isFilterActive(EMPTY_FILTER)).toBe(false)
  })

  it('공백·보이지 않는 문자뿐인 검색어는 조건으로 치지 않는다(isBlank 기준)', () => {
    for (const query of ['   ', '\t\u{3000}\n', '\u{200B}', '\u{3164}\u{FEFF}', ' \u{200B}\t']) {
      expect(isFilterActive({ query, favoritesOnly: false }), JSON.stringify(query)).toBe(false)
    }
  })

  it('보이는 글자가 있는 검색어나 즐겨찾기만 보기 중 하나라도 있으면 조건이 걸려 있다', () => {
    expect(isFilterActive({ query: 'a', favoritesOnly: false })).toBe(true)
    expect(isFilterActive({ query: ' 별 ', favoritesOnly: false })).toBe(true)
    expect(isFilterActive({ query: '', favoritesOnly: true })).toBe(true)
    expect(isFilterActive({ query: '\u{200B}', favoritesOnly: true })).toBe(true)
    expect(isFilterActive({ query: 'moon', favoritesOnly: true })).toBe(true)
  })

  it('조건이 없다고 판정한 필터는 filterAndSortSongs에서도 전체 목록(빈 필터와 같은 결과)이 된다', () => {
    const all = run(EMPTY_FILTER)
    for (const query of ['', '  ', '\u{3000}\t', '\u{200B}', '\u{FEFF}\u{3164}']) {
      const filter: SongFilter = { query, favoritesOnly: false }
      expect(isFilterActive(filter)).toBe(false)
      expect(run(filter), JSON.stringify(query)).toEqual(all)
    }
  })
})
