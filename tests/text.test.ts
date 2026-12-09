/**
 * 공용 빈 값 판정(src/lib/text.ts의 isBlank) 테스트 (vitest + jsdom).
 * 곡 폼(제목·가사 필수값)·목록 검색(빈 검색어)·저장소(saveSong 입력 검증, 저장값 읽기, 빈 가수·번호 정규화)가
 * 모두 이 함수를 쓴다. 판정표의 값마다 결과를 확인하고, 저장소가 같은 입력에 같은 판정을 내리는지와
 * 실제로 이 함수를 불러 판정하는지(저장소 안에 복사본을 따로 두지 않는지)도 확인한다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Song } from '../src/types/song.ts'
import { isBlank } from '../src/lib/text.ts'
import { getSongLoadStatus, getSongs, saveSong } from '../src/storage/songStorage.ts'

const SONGS_KEY = 'karaoke.songs.v1'

/** 빈 값: 화면에 아무것도 보이지 않는 문자열(공백과 Default_Ignorable_Code_Point만 있음) */
const BLANK_CASES: [string, string][] = [
  ['빈 문자열', ''],
  ['반각 공백', '   '],
  ['탭과 줄바꿈(LF·CRLF·CR)', '\t\n\r\n\r'],
  ['전각 공백(U+3000)', '\u{3000}\u{3000}'],
  ['줄 바꿈 없는 공백(U+00A0)', '\u{00A0}'],
  ['제로폭 공백(U+200B)', '\u{200B}'],
  ['한글 채움 문자(U+3164)', '\u{3164}'],
  ['반각 한글 채움 문자(U+FFA0)', '\u{FFA0}'],
  ['한글 초성·중성 채움 문자(U+115F·U+1160)', '\u{115F}\u{1160}'],
  ['BOM(U+FEFF)', '\u{FEFF}'],
  ['단어 결합자(U+2060)', '\u{2060}'],
  ['제로폭 결합자(U+200D)만', '\u{200D}'],
  ['소프트 하이픈(U+00AD)', '\u{00AD}'],
  ['방향 표시(U+200E·U+200F)', '\u{200E}\u{200F}'],
  ['변형 선택자(U+FE0F)만', '\u{FE0F}'],
  ['보충 평면의 태그 문자(U+E0020, 서로게이트 쌍)', '\u{E0020}'],
  ['공백·줄바꿈과 보이지 않는 문자 혼합', ' \u{200B}\n\u{3164}\t\r\n\u{FEFF}\u{3000}'],
]

/** 빈 값이 아님: 보이는 글자가 하나라도 있다 */
const NOT_BLANK_CASES: [string, string][] = [
  ['영문 한 글자', 'a'],
  ['숫자 0', '0'],
  ['문장부호', '.'],
  ['앞뒤 공백이 있는 한글', '  제목  '],
  ['일본어', '紙の月'],
  ['일본어 가나 한 글자', 'あ'],
  ['한글 자모', 'ㄱ'],
  ['이모지', '👍'],
  ['이모지 ZWJ 시퀀스(👨 U+200D 👩 U+200D 👧)', '👨\u{200D}👩\u{200D}👧'],
  ['변형 선택자가 붙은 이모지(❤ U+FE0F)', '❤\u{FE0F}'],
  ['보이지 않는 문자 뒤의 글자', '\u{200B}가'],
  ['한글 채움 문자로 들여쓴 줄', '\u{3164}들여쓰기'],
  ['빈 줄 사이의 가사', '\n\n첫 줄\n\n'],
  ['전각 공백으로 들여쓴 일한 혼합 가사', '\u{3000}紙の月\n카미노 츠키'],
]

/** [설명, 값, 빈 값인지] */
const ALL_CASES: [string, string, boolean][] = [
  ...BLANK_CASES.map(([label, value]): [string, string, boolean] => [label, value, true]),
  ...NOT_BLANK_CASES.map(([label, value]): [string, string, boolean] => [label, value, false]),
]

/** 제목·가사가 정상인 저장 곡 하나 */
function storedSong(fields: Partial<Song>): Song {
  return {
    id: 'a',
    title: '제목',
    artist: '',
    lyrics: '가사',
    isFavorite: false,
    createdAt: 1,
    updatedAt: 1,
    ...fields,
  }
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('isBlank 판정표', () => {
  it.each(BLANK_CASES)('%s → 빈 값(true)', (_label, value) => {
    expect(isBlank(value)).toBe(true)
  })

  it.each(NOT_BLANK_CASES)('%s → 빈 값 아님(false)', (_label, value) => {
    expect(isBlank(value)).toBe(false)
  })

  it('같은 값을 이어서 물어도 결과가 같다(정규식에 이전 호출의 상태가 남지 않음)', () => {
    // 긴 값 다음 짧은 값처럼 순서를 섞어 두 번씩 묻는다. g 플래그 정규식이면 lastIndex 때문에 결과가 흔들린다
    for (const [, value, blank] of [...ALL_CASES, ...[...ALL_CASES].reverse()]) {
      expect(isBlank(value)).toBe(blank)
      expect(isBlank(value)).toBe(blank)
    }
  })
})

// 아래 세 테스트는 판정표 전체(빈 값 17개·빈 값 아님 14개)를 돌며, 실패하면 어느 값인지 메시지에 적는다
describe('저장소와 같은 판정(같은 입력 → 같은 결과)', () => {
  it('saveSong 입력 검증: 판정표의 빈 값은 제목·가사 어느 쪽이든 invalid-input으로 거부하고 아무것도 쓰지 않으며, 나머지는 받아들인다', () => {
    getSongs()
    for (const [label, value, blank] of ALL_CASES) {
      expect(isBlank(value), label).toBe(blank)
      for (const field of ['title', 'lyrics'] as const) {
        const before = localStorage.getItem(SONGS_KEY)
        const result = saveSong({ title: '제목', lyrics: '가사', [field]: value })
        if (blank) {
          expect(result, `${label} → ${field}`).toMatchObject({ ok: false, error: 'invalid-input' })
          expect(localStorage.getItem(SONGS_KEY), `${label} → ${field}`).toBe(before)
        } else {
          expect(result.ok, `${label} → ${field}`).toBe(true)
        }
      }
    }
  })

  it('저장값 읽기: 제목이나 가사가 판정표의 빈 값인 저장 곡이 있으면 corrupted, 나머지는 ok', () => {
    for (const [label, value, blank] of ALL_CASES) {
      for (const field of ['title', 'lyrics'] as const) {
        localStorage.setItem(
          SONGS_KEY,
          JSON.stringify({ initialized: true, songs: [storedSong({ [field]: value })] }),
        )
        expect(getSongLoadStatus(), `${label} → ${field}`).toBe(blank ? 'corrupted' : 'ok')
      }
    }
  })

  it('선택 필드 정규화: 판정표의 빈 값인 가수는 "", 번호는 속성 제거로 저장하고 나머지는 원문 그대로 저장한다', () => {
    for (const [label, value, blank] of ALL_CASES) {
      const saved = saveSong({
        title: '제목',
        lyrics: '가사',
        artist: value,
        tjNumber: value,
        kyNumber: value,
      })
      if (!saved.ok) throw new Error(`${label}: 저장 실패(${saved.message})`)
      expect(saved.value.artist, label).toBe(blank ? '' : value)
      expect(saved.value.tjNumber, label).toBe(blank ? undefined : value)
      expect('tjNumber' in saved.value, label).toBe(!blank)
      expect('kyNumber' in saved.value, label).toBe(!blank)
    }
  })
})

describe('저장소가 이 함수를 직접 부른다', () => {
  it('saveSong 입력 검증과 저장값 읽기가 src/lib/text.ts의 isBlank로 판정한다(저장소에 복사본이 없다)', async () => {
    // 호출을 기록하는 래퍼로 바꾼 text 모듈을 저장소가 다시 불러오게 한다. 저장소가 자기 복사본을 쓰면 기록이 비어 있다
    const seen: string[] = []
    vi.resetModules()
    vi.doMock('../src/lib/text.ts', async (importOriginal) => {
      const actual = await importOriginal<typeof import('../src/lib/text.ts')>()
      return {
        ...actual,
        isBlank: (value: string) => {
          seen.push(value)
          return actual.isBlank(value)
        },
      }
    })
    try {
      const storage = await import('../src/storage/songStorage.ts')

      const saved = storage.saveSong({ title: '배선 확인 제목', lyrics: '배선 확인 가사' })
      expect(saved.ok).toBe(true)
      expect(seen).toContain('배선 확인 제목')
      expect(seen).toContain('배선 확인 가사')

      // 저장값 읽기(목록 전체 검증)도 같은 함수로 제목·가사를 검사한다
      seen.length = 0
      expect(storage.getSongs().some((song) => song.title === '배선 확인 제목')).toBe(true)
      expect(seen).toContain('배선 확인 제목')
      expect(seen).toContain('배선 확인 가사')
    } finally {
      vi.doUnmock('../src/lib/text.ts')
      vi.resetModules()
    }
  })
})
