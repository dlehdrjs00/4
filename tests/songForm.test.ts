/**
 * 곡 추가·수정 폼 값 처리(src/lib/songForm.ts) 테스트 (vitest + jsdom).
 * QA 판정표 03(검증·이탈)의 입력 경우와 02(등록·수정)의 저장 규칙을 순수 함수로 확인하고,
 * jsdom localStorage의 실제 saveSong·toggleFavorite·deleteSong과 연결해 폼 값 → 저장값 왕복을 확인한다.
 * 수정 폼을 연 뒤 다른 탭·창에서 같은 곡을 저장한 경우의 칸 단위 합치기(planSongUpdate)도 표로 확인한다. 다른 탭은 같은
 * localStorage에 바로 쓰는 saveSong·toggleFavorite으로 흉내 낸다.
 * 화면 값은 jsdom의 실제 input·textarea에 넣었다가 읽어 만든다(input은 줄바꿈을 지우고, textarea는 CRLF·CR을 LF로 바꾼다).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Song, SongInput, StorageResult } from '../src/types/song.ts'
import {
  EMPTY_FORM_VALUES,
  formValuesFromSong,
  isFormDirty,
  planSongUpdate,
  toSongInput,
  validateSongForm,
} from '../src/lib/songForm.ts'
import type { FormField, SongFormValues } from '../src/lib/songForm.ts'
import {
  deleteSong,
  getSongById,
  getSongs,
  saveSong,
  toggleFavorite,
} from '../src/storage/songStorage.ts'

const SONGS_KEY = 'karaoke.songs.v1'
const TITLE_ERROR = '곡 제목을 입력해 주세요.'
const LYRICS_ERROR = '가사를 입력해 주세요.'

/** 들여쓰기·빈 줄·일한 혼합·앞뒤 공백·끝 개행이 있는 유효한 가사 */
const RICH_LYRICS = '  들여쓴 첫 줄\n\n紙の月をポケットに\n카미노 츠키오 포켓토니\n\t탭으로 시작\n끝 줄 공백   \n'
/** CRLF·CR이 섞인 저장 가사(다른 기기에서 붙여넣은 원문 등). 앞 들여쓰기·끝 공백·끝 CRLF까지 원문의 일부다 */
const CRLF_LYRICS = '  첫 줄 들여쓰기\r\n  들여쓴 둘째 줄\r\n\r\n빈 줄 뒤\r옛 맥 줄바꿈\r\n끝 줄 공백  \r\n'

const FORM_FIELDS = ['title', 'artist', 'tjNumber', 'kyNumber', 'lyrics'] as const

function formValues(overrides: Partial<SongFormValues> = {}): SongFormValues {
  return {
    title: '유리별',
    artist: 'Haru',
    tjNumber: '00123',
    kyNumber: '00541',
    lyrics: '첫 줄\n둘째 줄',
    ...overrides,
  }
}

/** 한 줄 입력(input type=text)에 넣었다가 읽은 값 */
function shownInInput(value: string): string {
  const input = document.createElement('input')
  input.type = 'text'
  input.value = value
  return input.value
}

/** textarea에 넣었다가 읽은 값 */
function shownInTextarea(value: string): string {
  const textarea = document.createElement('textarea')
  textarea.value = value
  return textarea.value
}

/** 폼이 초기값을 입력 요소에 넣었다가 그대로 읽은 값(사용자는 아무것도 바꾸지 않음) */
function shownInForm(values: SongFormValues): SongFormValues {
  return {
    title: shownInInput(values.title),
    artist: shownInInput(values.artist),
    tjNumber: shownInInput(values.tjNumber),
    kyNumber: shownInInput(values.kyNumber),
    lyrics: shownInTextarea(values.lyrics),
  }
}

function expectOk<T>(result: StorageResult<T>): T {
  if (!result.ok) throw new Error(`성공을 기대했지만 실패: ${result.error} (${result.message})`)
  return result.value
}

function readStoredSongs(): Record<string, unknown>[] {
  return JSON.parse(localStorage.getItem(SONGS_KEY) ?? 'null').songs
}

function putSongs(songs: Song[]): string {
  const raw = JSON.stringify({ initialized: true, songs })
  localStorage.setItem(SONGS_KEY, raw)
  return raw
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('테스트 전제: jsdom 입력 요소가 브라우저처럼 값을 바꾼다', () => {
  it('input은 줄바꿈(\\r, \\n)을 지우고, textarea는 \\r\\n과 \\r을 \\n으로 바꾼다', () => {
    expect(shownInInput('A\r\nB\nC\rD  ')).toBe('ABCD  ')
    expect(shownInTextarea('a\r\nb\rc\n\n  d')).toBe('a\nb\nc\n\n  d')
  })
})

describe('EMPTY_FORM_VALUES·formValuesFromSong', () => {
  it('신규 폼 초기값은 다섯 필드가 모두 ""이고 얼려 있다', () => {
    expect(EMPTY_FORM_VALUES).toStrictEqual({
      title: '',
      artist: '',
      tjNumber: '',
      kyNumber: '',
      lyrics: '',
    })
    expect(Object.isFrozen(EMPTY_FORM_VALUES)).toBe(true)
  })

  it('저장된 곡의 값을 원문 그대로 다섯 필드에 담는다(번호 문자열·앞뒤 공백·CRLF 유지, 다른 속성은 담지 않음)', () => {
    const song: Song = Object.freeze({
      id: 'x',
      title: '  앞뒤 공백 제목 ',
      artist: 'Haru',
      tjNumber: '00123',
      kyNumber: '00541',
      lyrics: CRLF_LYRICS,
      isFavorite: true,
      createdAt: 1,
      updatedAt: 2,
    })
    expect(formValuesFromSong(song)).toStrictEqual({
      title: '  앞뒤 공백 제목 ',
      artist: 'Haru',
      tjNumber: '00123',
      kyNumber: '00541',
      lyrics: CRLF_LYRICS,
    })
  })

  it('없는 번호는 ""로 채운다', () => {
    const song: Song = {
      id: 'x',
      title: '번호 없는 곡',
      artist: '',
      lyrics: '가사',
      isFavorite: false,
      createdAt: 1,
      updatedAt: 1,
    }
    expect(formValuesFromSong(song)).toStrictEqual({
      title: '번호 없는 곡',
      artist: '',
      tjNumber: '',
      kyNumber: '',
      lyrics: '가사',
    })
  })
})

describe('validateSongForm: QA 03 필수값 검사', () => {
  it('제목만 비우면 제목 오류만', () => {
    expect(validateSongForm(formValues({ title: '' }))).toStrictEqual({ title: TITLE_ERROR })
  })

  it('가사만 공백(공백·탭·빈 줄)이면 가사 오류만', () => {
    expect(validateSongForm(formValues({ lyrics: '   \n\t\n  ' }))).toStrictEqual({
      lyrics: LYRICS_ERROR,
    })
  })

  it('둘 다 비우면 오류도 둘 다', () => {
    expect(validateSongForm(EMPTY_FORM_VALUES)).toStrictEqual({
      title: TITLE_ERROR,
      lyrics: LYRICS_ERROR,
    })
    expect(validateSongForm(formValues({ title: ' ', lyrics: '\n' }))).toStrictEqual({
      title: TITLE_ERROR,
      lyrics: LYRICS_ERROR,
    })
  })

  it.each<[string, string]>([
    ['제로폭 공백(U+200B)', '\u{200B}'],
    ['한글 채움 문자(U+3164)', '\u{3164}'],
    ['BOM(U+FEFF)', '\u{FEFF}'],
    ['단어 결합자·제로폭 결합자(U+2060·U+200D)', '\u{2060}\u{200D}'],
    ['반각 한글 채움 문자·소프트 하이픈(U+FFA0·U+00AD)', '\u{FFA0}\u{00AD}'],
    ['공백·줄바꿈과 섞인 보이지 않는 문자', ' \u{200B}\n\u{3164}\t\u{FEFF}\u{3000}'],
  ])('보이지 않는 문자만(%s) 입력하면 제목·가사 오류를 각각 보인다', (_label, invisible) => {
    expect(validateSongForm(formValues({ title: invisible }))).toStrictEqual({ title: TITLE_ERROR })
    expect(validateSongForm(formValues({ lyrics: invisible }))).toStrictEqual({ lyrics: LYRICS_ERROR })
    expect(validateSongForm(formValues({ title: invisible, lyrics: invisible }))).toStrictEqual({
      title: TITLE_ERROR,
      lyrics: LYRICS_ERROR,
    })
  })

  it('일본어·이모지가 포함된 유효 입력은 오류가 없다', () => {
    expect(
      validateSongForm(
        formValues({ title: '紙の月 🌙', lyrics: '紙の月をポケットに\n카미노 츠키오 👨\u{200D}👩\u{200D}👧' }),
      ),
    ).toStrictEqual({})
    expect(validateSongForm(formValues({ title: '👍', lyrics: 'あ' }))).toStrictEqual({})
    // 보이지 않는 문자가 섞여 있어도 보이는 글자가 있으면 유효하다
    expect(validateSongForm(formValues({ title: '\u{200B}제목', lyrics: '\u{3164}들여쓰기' }))).toStrictEqual(
      {},
    )
  })

  it('검사는 값을 고치지 않는다(앞뒤 공백·들여쓰기·빈 줄이 그대로, 결과는 별도 객체)', () => {
    const values = Object.freeze(formValues({ title: '  제목  ', artist: ' 가수 ', lyrics: RICH_LYRICS }))
    const snapshot = { ...values }
    const errors = validateSongForm(values)
    expect(errors).toStrictEqual({})
    expect(errors).not.toBe(values)
    expect(values).toStrictEqual(snapshot)
    expect(values.lyrics).toBe(RICH_LYRICS)

    const invalid = Object.freeze(formValues({ title: '\u{3000}', lyrics: '\n\n' }))
    validateSongForm(invalid)
    expect(invalid.title).toBe('\u{3000}')
    expect(invalid.lyrics).toBe('\n\n')
  })

  it.each<[string, Partial<SongFormValues>]>([
    ['제목만 비움', { title: '' }],
    ['가사만 공백', { lyrics: '   \n ' }],
    ['둘 다 비움', { title: '', lyrics: '' }],
    ['보이지 않는 문자만', { title: '\u{200B}\u{3164}', lyrics: '\u{FEFF}' }],
    ['일본어·이모지 유효 입력', { title: '紙の月 🌙', lyrics: '紙の月\n👨\u{200D}👩\u{200D}👧' }],
    ['앞뒤 공백·들여쓰기 유효 입력', { title: '  제목 ', lyrics: RICH_LYRICS }],
  ])('%s: 폼 검사와 저장소 검사가 같은 판정을 내린다(폼 오류가 있으면 저장소도 거부하고 아무것도 쓰지 않음)', (_label, overrides) => {
    getSongs()
    const before = localStorage.getItem(SONGS_KEY)
    const values = formValues(overrides)
    const hasErrors = Object.keys(validateSongForm(values)).length > 0
    const setItem = vi.spyOn(Storage.prototype, 'setItem')

    const result = saveSong(toSongInput(values, EMPTY_FORM_VALUES))
    if (hasErrors) {
      expect(result).toMatchObject({ ok: false, error: 'invalid-input' })
      expect(setItem).not.toHaveBeenCalled()
      expect(localStorage.getItem(SONGS_KEY)).toBe(before)
    } else {
      expect(expectOk(result)).toMatchObject({ title: values.title, lyrics: values.lyrics })
    }
  })
})

describe('isFormDirty: 이탈 확인 기준', () => {
  it('초기값과 같으면 false(신규 빈 폼, 수정 폼 모두)', () => {
    expect(isFormDirty(EMPTY_FORM_VALUES, { ...EMPTY_FORM_VALUES })).toBe(false)
    expect(isFormDirty(formValues(), formValues())).toBe(false)
  })

  it.each(FORM_FIELDS)('%s 하나만 바꾸면 true', (field) => {
    const initial = formValues()
    expect(isFormDirty(initial, { ...initial, [field]: `${initial[field]}x` })).toBe(true)
  })

  it('입력했다가 원래 값으로 되돌리면 false(신규·수정)', () => {
    const initial = formValues()
    const typed = { ...initial, title: '유리별 2', lyrics: `${initial.lyrics}\n셋째 줄` }
    expect(isFormDirty(initial, typed)).toBe(true)
    expect(isFormDirty(initial, { ...typed, title: initial.title, lyrics: initial.lyrics })).toBe(false)

    const typedNew = { ...EMPTY_FORM_VALUES, title: '새 곡' }
    expect(isFormDirty(EMPTY_FORM_VALUES, typedNew)).toBe(true)
    expect(isFormDirty(EMPTY_FORM_VALUES, { ...typedNew, title: '' })).toBe(false)
  })

  it('CRLF 가사와 textarea가 돌려준 LF 가사는 화면에서 같으므로 false', () => {
    const initial = formValues({ lyrics: CRLF_LYRICS })
    const current = { ...initial, lyrics: shownInTextarea(CRLF_LYRICS) }
    expect(current.lyrics).not.toBe(CRLF_LYRICS)
    expect(isFormDirty(initial, current)).toBe(false)
    expect(
      isFormDirty(initial, {
        ...initial,
        lyrics: '  첫 줄 들여쓰기\n  들여쓴 둘째 줄\n\n빈 줄 뒤\n옛 맥 줄바꿈\n끝 줄 공백  \n',
      }),
    ).toBe(false)
  })

  it('줄바꿈이 든 저장값을 input이 줄바꿈 없이 보여 줘도 false(제목·가수·번호)', () => {
    const initial = formValues({ title: '두 줄\r\n제목', artist: '가\n수', tjNumber: '001\n23', kyNumber: '\r00541' })
    expect(isFormDirty(initial, shownInForm(initial))).toBe(false)
  })

  it('저장된 곡을 수정 폼에 그대로 띄운 상태는 false(CRLF 가사·줄바꿈 제목 포함)', () => {
    const song: Song = {
      id: 'x',
      title: 'A\nB',
      artist: '',
      lyrics: CRLF_LYRICS,
      isFavorite: false,
      createdAt: 1,
      updatedAt: 1,
    }
    const initial = formValuesFromSong(song)
    expect(isFormDirty(initial, shownInForm(initial))).toBe(false)
  })

  it('기존 가수를 지우면 true', () => {
    const initial = formValues({ artist: 'Haru' })
    expect(isFormDirty(initial, { ...initial, artist: '' })).toBe(true)
  })

  it('가사의 공백·들여쓰기·빈 줄·줄 나눔 차이는 실제 변경이라 true', () => {
    const initial = formValues({ lyrics: '  들여쓴 줄\n둘째 줄' })
    for (const lyrics of [
      '  들여쓴 줄\n둘째 줄 ',
      '들여쓴 줄\n둘째 줄',
      '  들여쓴 줄\n\n둘째 줄',
      '  들여쓴 줄 둘째 줄',
      '  들여쓴 줄\n둘째 줄\n',
    ]) {
      expect(isFormDirty(initial, { ...initial, lyrics }), JSON.stringify(lyrics)).toBe(true)
    }
  })

  it('번호의 앞자리 0을 지우면 true(숫자로 비교하지 않음)', () => {
    const initial = formValues({ tjNumber: '00123' })
    expect(isFormDirty(initial, { ...initial, tjNumber: '123' })).toBe(true)
  })
})

describe('toSongInput: 신규', () => {
  it('다섯 필드를 원문 그대로 넘긴다(트림하지 않음, id·isFavorite·시각 없음)', () => {
    const values = formValues({ title: '  앞뒤 공백 ', artist: ' Haru ', lyrics: RICH_LYRICS })
    const input = toSongInput(values, EMPTY_FORM_VALUES)
    expect(input).toStrictEqual({
      title: '  앞뒤 공백 ',
      artist: ' Haru ',
      tjNumber: '00123',
      kyNumber: '00541',
      lyrics: RICH_LYRICS,
    })
    for (const key of ['id', 'isFavorite', 'createdAt', 'updatedAt']) {
      expect(key in input, key).toBe(false)
    }
  })

  it('비운 선택 필드는 ""로 넘긴다', () => {
    const input = toSongInput(formValues({ artist: '', tjNumber: '', kyNumber: '' }), EMPTY_FORM_VALUES)
    expect(input).toMatchObject({ artist: '', tjNumber: '', kyNumber: '' })
  })

  it('신규에서는 초기값과 관계없이 현재 값을 넘긴다(CRLF 가사도 그대로)', () => {
    const values = formValues({ lyrics: CRLF_LYRICS })
    const otherInitial = formValues({ title: '다른 제목', lyrics: shownInTextarea(CRLF_LYRICS) })
    expect(toSongInput(values, otherInitial)).toStrictEqual({
      title: values.title,
      artist: values.artist,
      tjNumber: values.tjNumber,
      kyNumber: values.kyNumber,
      lyrics: CRLF_LYRICS,
    })
  })

  it('입력 객체를 바꾸지 않는다', () => {
    const values = Object.freeze(formValues({ title: ' 제목 ', lyrics: RICH_LYRICS }))
    const initial = Object.freeze({ ...EMPTY_FORM_VALUES })
    expect(() => toSongInput(values, initial)).not.toThrow()
    expect(() => toSongInput(values, initial, 'x')).not.toThrow()
    expect(values).toStrictEqual(formValues({ title: ' 제목 ', lyrics: RICH_LYRICS }))
  })
})

describe('toSongInput: 수정', () => {
  it('원래 ID와 다섯 필드를 모두 넘기고 isFavorite·시각은 넣지 않는다', () => {
    const initial = formValues()
    const input = toSongInput({ ...initial, title: '바뀐 제목' }, initial, 'song-1')
    expect(input).toStrictEqual({
      id: 'song-1',
      title: '바뀐 제목',
      artist: 'Haru',
      tjNumber: '00123',
      kyNumber: '00541',
      lyrics: '첫 줄\n둘째 줄',
    })
    for (const key of ['isFavorite', 'createdAt', 'updatedAt']) {
      expect(key in input, key).toBe(false)
    }
  })

  it('지운 선택 필드(가수·TJ·금영)는 생략하지 않고 ""로 넘긴다', () => {
    const initial = formValues()
    const input = toSongInput({ ...initial, artist: '', tjNumber: '', kyNumber: '' }, initial, 'song-1')
    expect(input.artist).toBe('')
    expect(input.tjNumber).toBe('')
    expect(input.kyNumber).toBe('')
  })

  it('바뀌지 않은 가사는 textarea가 돌려준 LF 값이 아니라 초기값 원문(CRLF)을 넘긴다', () => {
    const initial = formValues({ lyrics: CRLF_LYRICS })
    const current = { ...shownInForm(initial), title: '제목만 수정' }
    expect(current.lyrics).not.toBe(CRLF_LYRICS)
    const input = toSongInput(current, initial, 'song-1')
    expect(input.lyrics).toBe(CRLF_LYRICS)
    expect(input.title).toBe('제목만 수정')
  })

  it('바뀌지 않은 필드는 앞뒤 공백·끝 줄바꿈까지 초기값 원문을 그대로 넘긴다(트림하지 않음)', () => {
    const initial = formValues({
      title: '  앞뒤 공백 제목 ',
      artist: ' Haru ',
      tjNumber: ' 00123 ',
      lyrics: CRLF_LYRICS,
    })
    const input = toSongInput({ ...shownInForm(initial), kyNumber: '99999' }, initial, 'song-1')
    expect(input).toStrictEqual({
      id: 'song-1',
      title: '  앞뒤 공백 제목 ',
      artist: ' Haru ',
      tjNumber: ' 00123 ',
      kyNumber: '99999',
      lyrics: CRLF_LYRICS,
    })
  })

  it('줄바꿈이 든 제목도 화면에서 바뀌지 않았으면 초기값 원문을 넘긴다', () => {
    const initial = formValues({ title: 'A\nB', artist: '가\r\n수' })
    const input = toSongInput(shownInForm(initial), initial, 'song-1')
    expect(input.title).toBe('A\nB')
    expect(input.artist).toBe('가\r\n수')
  })

  it('바뀐 필드는 현재 값을 넘긴다(가사의 공백만 바뀌어도 현재 값)', () => {
    const initial = formValues({ lyrics: CRLF_LYRICS })
    const editedLyrics = `${shownInTextarea(CRLF_LYRICS)}\n추가한 줄`
    const input = toSongInput(
      { ...initial, artist: '새 가수', tjNumber: '00999', lyrics: editedLyrics },
      initial,
      'song-1',
    )
    expect(input).toMatchObject({ artist: '새 가수', tjNumber: '00999', lyrics: editedLyrics })

    const spaced = toSongInput({ ...initial, lyrics: `${CRLF_LYRICS} ` }, initial, 'song-1')
    expect(spaced.lyrics).toBe(`${CRLF_LYRICS} `)
  })

  it("editingId가 ''여도 신규가 아니라 수정 입력(id: '')을 만든다(저장소가 not-found로 거부해 새 곡이 생기지 않음)", () => {
    const initial = formValues()
    const input: SongInput = toSongInput({ ...initial, title: '바뀐 제목' }, initial, '')
    expect(input.id).toBe('')
    expect('id' in input).toBe(true)

    getSongs()
    const before = localStorage.getItem(SONGS_KEY)
    expect(saveSong(input)).toMatchObject({ ok: false, error: 'not-found' })
    expect(localStorage.getItem(SONGS_KEY)).toBe(before)
    expect(getSongs()).toHaveLength(2)
  })
})

describe('실제 저장소와 왕복(jsdom localStorage)', () => {
  it('QA 02 등록: 가수 없이 TJ 00123·금영 00541·들여쓰기·빈 줄·일한 혼합 가사를 폼으로 등록하면 원문 그대로 저장된다', () => {
    const values = formValues({ artist: '', tjNumber: '00123', kyNumber: '00541', lyrics: RICH_LYRICS })
    expect(validateSongForm(values)).toStrictEqual({})
    const saved = expectOk(saveSong(toSongInput(values, EMPTY_FORM_VALUES)))

    expect(saved).toMatchObject({
      title: values.title,
      artist: '',
      tjNumber: '00123',
      kyNumber: '00541',
      lyrics: RICH_LYRICS,
      isFavorite: false,
    })
    expect(getSongById(saved.id)).toStrictEqual(saved)
    const stored = readStoredSongs().find((song) => song.id === saved.id)
    expect(stored).toMatchObject({ artist: '', tjNumber: '00123', kyNumber: '00541', lyrics: RICH_LYRICS })
    // 다시 수정 폼을 열면 저장한 값이 그대로 보이고, 아무것도 바꾸지 않은 상태다
    expect(formValuesFromSong(saved)).toStrictEqual(values)
    expect(isFormDirty(formValuesFromSong(saved), shownInForm(formValuesFromSong(saved)))).toBe(false)
  })

  it('신규 저장 → 수정에서 가수·번호를 지우면 저장값에서 지워지고(가수 "", 번호 속성 없음) 같은 ID·createdAt·별은 유지, updatedAt은 증가', () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000)
    const created = expectOk(
      saveSong(
        toSongInput(
          formValues({ artist: 'Haru', tjNumber: '00123', kyNumber: '00541' }),
          EMPTY_FORM_VALUES,
        ),
      ),
    )
    vi.setSystemTime(2_000)
    const favorite = expectOk(toggleFavorite(created.id))
    expect(favorite.isFavorite).toBe(true)
    const songCount = getSongs().length

    // 수정 폼: 저장된 곡으로 채운 뒤 가수·번호를 지운다
    vi.setSystemTime(3_000)
    const initial = formValuesFromSong(favorite)
    const current = { ...shownInForm(initial), artist: '', tjNumber: '', kyNumber: '' }
    expect(isFormDirty(initial, current)).toBe(true)
    const edited = expectOk(saveSong(toSongInput(current, initial, created.id)))

    expect(edited.id).toBe(created.id)
    expect(edited.createdAt).toBe(1_000)
    expect(edited.isFavorite).toBe(true)
    expect(edited.updatedAt).toBe(3_000)
    expect(edited.updatedAt).toBeGreaterThan(favorite.updatedAt)
    expect(edited.artist).toBe('')
    expect('tjNumber' in edited).toBe(false)
    expect('kyNumber' in edited).toBe(false)

    const stored = readStoredSongs().find((song) => song.id === created.id)
    expect(stored?.artist).toBe('')
    expect(Object.keys(stored ?? {})).not.toContain('tjNumber')
    expect(Object.keys(stored ?? {})).not.toContain('kyNumber')
    expect(stored).toMatchObject({ id: created.id, createdAt: 1_000, isFavorite: true, updatedAt: 3_000 })
    // 수정은 새 곡을 만들지 않는다
    expect(getSongs()).toHaveLength(songCount)
    expect(getSongs().filter((song) => song.id === created.id)).toHaveLength(1)
  })

  it('수정 폼을 연 뒤 다른 화면에서 별을 켜도 수정 저장이 별을 끄지 않는다(isFavorite를 넘기지 않음)', () => {
    const created = expectOk(saveSong(toSongInput(formValues(), EMPTY_FORM_VALUES)))
    const initial = formValuesFromSong(created)
    expect(expectOk(toggleFavorite(created.id)).isFavorite).toBe(true)

    const edited = expectOk(saveSong(toSongInput({ ...initial, title: '바뀐 제목' }, initial, created.id)))
    expect(edited.isFavorite).toBe(true)
    expect(getSongById(created.id)?.isFavorite).toBe(true)
  })

  it('CRLF 가사 곡의 제목만 수정하면 저장 원문의 가사가 바이트 그대로 남는다', () => {
    const song: Song = {
      id: 'crlf',
      title: '원래 제목',
      artist: '',
      lyrics: CRLF_LYRICS,
      isFavorite: false,
      createdAt: 1,
      updatedAt: 1,
    }
    putSongs([song])
    const loaded = getSongById('crlf')
    if (!loaded) throw new Error('곡을 읽지 못했어요')
    const initial = formValuesFromSong(loaded)
    expect(initial.lyrics).toBe(CRLF_LYRICS)

    // 화면: textarea는 LF로 바뀐 가사를 보여 주고, 사용자는 제목만 고친다
    const current = { ...shownInForm(initial), title: '바뀐 제목' }
    expect(isFormDirty(initial, current)).toBe(true)
    expectOk(saveSong(toSongInput(current, initial, 'crlf')))

    const [stored] = readStoredSongs()
    expect(stored.title).toBe('바뀐 제목')
    expect(stored.lyrics).toBe(CRLF_LYRICS)
    // 저장 원문(JSON 문자열)에 CRLF·CR 이스케이프가 그대로 있다
    expect(localStorage.getItem(SONGS_KEY)).toContain(JSON.stringify(CRLF_LYRICS))
    expect(getSongById('crlf')?.lyrics).toBe(CRLF_LYRICS)
  })

  it('가사 외 필드(가수)만 수정하면 제목·가사 원문(앞뒤 공백·들여쓰기·CRLF)이 저장값에 바이트 그대로 남는다', () => {
    const song: Song = {
      id: 'raw',
      title: '  앞뒤 공백 제목 ',
      artist: '원래 가수',
      tjNumber: '00123',
      lyrics: CRLF_LYRICS,
      isFavorite: true,
      createdAt: 1,
      updatedAt: 1,
    }
    putSongs([song])
    const initial = formValuesFromSong(song)
    const current = { ...shownInForm(initial), artist: '바뀐 가수' }
    expect(isFormDirty(initial, current)).toBe(true)
    const edited = expectOk(saveSong(toSongInput(current, initial, 'raw')))

    const [stored] = readStoredSongs()
    expect(stored.title).toBe('  앞뒤 공백 제목 ')
    expect(stored.lyrics).toBe(CRLF_LYRICS)
    expect(stored.artist).toBe('바뀐 가수')
    expect(stored.tjNumber).toBe('00123')
    expect(stored.isFavorite).toBe(true)
    expect(edited).toMatchObject({ title: song.title, lyrics: CRLF_LYRICS, artist: '바뀐 가수' })
  })

  it('열린 수정 폼의 곡이 삭제된 뒤 저장하면 not-found이고 새 곡이 생기지 않는다(곡 수 그대로)', () => {
    const created = expectOk(saveSong(toSongInput(formValues({ title: '지울 곡' }), EMPTY_FORM_VALUES)))
    const initial = formValuesFromSong(created)
    const current = { ...initial, title: '지운 뒤 수정한 제목' }

    // 폼이 열려 있는 동안 다른 화면(다른 탭)에서 삭제된다
    expectOk(deleteSong(created.id))
    const countAfterDelete = getSongs().length
    const rawAfterDelete = localStorage.getItem(SONGS_KEY)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')

    const result = saveSong(toSongInput(current, initial, created.id))
    expect(result).toMatchObject({ ok: false, error: 'not-found' })
    expect(setItem).not.toHaveBeenCalled()
    expect(localStorage.getItem(SONGS_KEY)).toBe(rawAfterDelete)
    expect(getSongs()).toHaveLength(countAfterDelete)
    expect(getSongs().some((song) => song.title === '지운 뒤 수정한 제목')).toBe(false)
    expect(getSongById(created.id)).toBeUndefined()
  })
})
// ---------------------------------------------------------------------------
// planSongUpdate: 수정 폼을 연 뒤 다른 탭·창에서 같은 곡을 저장한 경우
// ---------------------------------------------------------------------------

/** 수정 폼을 열 때 저장돼 있던 곡. 폼 초기값(formValuesFromSong)이 formValues()의 기본값과 같다 */
const OPENED: Song = {
  id: 'song-1',
  title: '유리별',
  artist: 'Haru',
  tjNumber: '00123',
  kyNumber: '00541',
  lyrics: '첫 줄\n둘째 줄',
  isFavorite: false,
  createdAt: 1_000,
  updatedAt: 2_000,
}

/** 칸마다 다른 탭이 저장한 값(theirs)과 이 폼에서 고친 값(mine). 폼을 열 때 값은 OPENED */
const FIELD_EDITS: Record<FormField, { theirs: string; mine: string }> = {
  title: { theirs: '다른 탭 제목', mine: '이 폼 제목' },
  artist: { theirs: '다른 탭 가수', mine: '이 폼 가수' },
  tjNumber: { theirs: '00777', mine: '00999' },
  kyNumber: { theirs: '00888', mine: '00666' },
  lyrics: { theirs: '다른 탭 가사\n둘째 줄', mine: '이 폼 가사\n둘째 줄' },
}

/** 다른 탭이 한 칸을 바꿔 저장한 뒤의 저장값(지운 번호는 저장소처럼 속성을 뺀다) */
function storedWithField(field: FormField, value: string): Song {
  const song: Song = { ...OPENED, updatedAt: 3_000 }
  if ((field === 'tjNumber' || field === 'kyNumber') && value === '') delete song[field]
  else song[field] = value
  return song
}

interface MergeCase {
  name: string
  /** 그 칸의 화면 값: 폼을 열 때 그대로(base), 이 폼에서 고침(mine), 다른 탭과 같은 값으로 고침(theirs) */
  screen: 'base' | 'mine' | 'theirs'
  /** 그 칸의 저장값: 폼을 연 뒤 그대로(base), 다른 탭이 고침(theirs) */
  stored: 'base' | 'theirs'
  /** 저장값 유지(제목·가사는 저장값 원문, 가수·번호는 넣지 않음), 화면 값을 넣음, 충돌 */
  expected: 'keep' | 'mine' | 'conflict'
}

// 설계 메모의 표: 이 폼이 안 바꿈 → 유지, 이 폼만 바꿈 → 화면 값, 양쪽이 같은 값 → 유지, 양쪽이 다른 값 → 충돌
const MERGE_CASES: MergeCase[] = [
  { name: '이 폼이 안 바꿈·저장값 그대로 → 저장값 유지', screen: 'base', stored: 'base', expected: 'keep' },
  { name: '이 폼이 안 바꿈·다른 탭이 바꿈 → 저장값(다른 탭 값) 유지', screen: 'base', stored: 'theirs', expected: 'keep' },
  { name: '이 폼만 바꿈 → 화면 값', screen: 'mine', stored: 'base', expected: 'mine' },
  { name: '양쪽이 같은 값으로 바꿈 → 충돌 아님, 저장값 유지', screen: 'theirs', stored: 'theirs', expected: 'keep' },
  { name: '양쪽이 다른 값으로 바꿈 → 충돌', screen: 'mine', stored: 'theirs', expected: 'conflict' },
]

describe('planSongUpdate: 저장 직전 저장값과 칸 단위로 합친다(수정 폼을 연 뒤 다른 탭·창에서 저장한 경우)', () => {
  it.each(MERGE_CASES)('표: $name (다섯 칸 각각, 다른 칸은 그대로)', (c) => {
    const base = formValuesFromSong(OPENED)
    for (const field of FORM_FIELDS) {
      const current = c.stored === 'base' ? OPENED : storedWithField(field, FIELD_EDITS[field].theirs)
      const shown = c.screen === 'base' ? base[field] : FIELD_EDITS[field][c.screen]
      const values: SongFormValues = { ...shownInForm(base), [field]: shown }
      const plan = planSongUpdate(base, values, current, 'song-1')
      if (c.expected === 'conflict') {
        expect(plan, field).toStrictEqual({ ok: false, conflicts: [field] })
        continue
      }
      // 제목·가사는 늘 저장값 원문이 기본이고, 가수·번호는 넣지 않는 것이 기본이다
      const input: SongInput = { id: 'song-1', title: current.title, lyrics: current.lyrics }
      if (c.expected === 'mine') input[field] = shown
      expect(plan, field).toStrictEqual({ ok: true, input })
    }
  })

  it('검수 순서: 다른 탭이 가사를 고쳐 저장한 뒤 이 폼에서 제목만 고치면 제목은 화면 값, 가사는 저장값 원문(가수·번호·별·시각은 넣지 않음)', () => {
    const base = formValuesFromSong(OPENED)
    const current: Song = { ...OPENED, lyrics: '다른 탭에서 고친 가사\r\n둘째 줄', updatedAt: 3_000 }
    const values = { ...shownInForm(base), title: '이 폼에서 고친 제목' }

    const plan = planSongUpdate(base, values, current, 'song-1')

    expect(plan).toStrictEqual({
      ok: true,
      input: { id: 'song-1', title: '이 폼에서 고친 제목', lyrics: '다른 탭에서 고친 가사\r\n둘째 줄' },
    })
    if (!plan.ok) return
    for (const key of ['artist', 'tjNumber', 'kyNumber', 'isFavorite', 'createdAt', 'updatedAt']) {
      expect(key in plan.input, key).toBe(false)
    }
  })

  it('칸마다 따로 판단한다: 다른 탭이 가수·가사를, 이 폼이 제목·TJ 번호를 고쳤으면 네 변경이 모두 들어간다', () => {
    const base = formValuesFromSong(OPENED)
    const current: Song = { ...OPENED, artist: '다른 탭 가수', lyrics: '다른 탭 가사', updatedAt: 3_000 }
    const values = { ...shownInForm(base), title: '이 폼 제목', tjNumber: '00999' }

    expect(planSongUpdate(base, values, current, 'song-1')).toStrictEqual({
      ok: true,
      // 가수는 넣지 않아 저장소가 다른 탭 값을 유지한다
      input: { id: 'song-1', title: '이 폼 제목', tjNumber: '00999', lyrics: '다른 탭 가사' },
    })
  })

  it('충돌한 칸은 모두, 폼 순서로 돌려준다(입력은 만들지 않는다)', () => {
    const base = formValuesFromSong(OPENED)
    // 다른 탭은 가사·제목·가수를, 이 폼은 가사·제목을 다르게 고치고 금영 번호를 고쳤다(가수·금영은 겹치지 않음)
    const current: Song = { ...OPENED, lyrics: '다른 탭 가사', title: '다른 탭 제목', artist: '다른 탭 가수' }
    const values = { ...shownInForm(base), lyrics: '이 폼 가사', title: '이 폼 제목', kyNumber: '00666' }
    expect(planSongUpdate(base, values, current, 'song-1')).toStrictEqual({
      ok: false,
      conflicts: ['title', 'lyrics'],
    })

    // 다섯 칸이 모두 겹침
    const theirs: Song = { ...OPENED }
    const mine: SongFormValues = { ...shownInForm(base) }
    for (const field of FORM_FIELDS) {
      theirs[field] = FIELD_EDITS[field].theirs
      mine[field] = FIELD_EDITS[field].mine
    }
    expect(planSongUpdate(base, mine, theirs, 'song-1')).toStrictEqual({
      ok: false,
      conflicts: ['title', 'artist', 'tjNumber', 'kyNumber', 'lyrics'],
    })
  })

  it('줄바꿈 표기만 다른 저장값(가사의 CRLF·CR, 한 줄 칸에 든 줄바꿈)은 다른 탭이 바꾼 것으로 보지 않는다: 고친 칸은 화면 값, 안 고친 칸은 저장값 원문', () => {
    const base = formValuesFromSong(OPENED)
    // 폼을 열 때와 화면에 똑같이 보이는 저장값(다른 기기·다른 경로에서 쓴 원문 등)
    const current: Song = { ...OPENED, title: '유리\r\n별', artist: 'Ha\nru', lyrics: '첫 줄\r\n둘째 줄' }
    expect(shownInForm(formValuesFromSong(current))).toStrictEqual(shownInForm(base))

    expect(
      planSongUpdate(base, { ...shownInForm(base), artist: '새 가수', lyrics: '첫 줄\n고친 줄' }, current, 'song-1'),
    ).toStrictEqual({
      ok: true,
      input: { id: 'song-1', title: '유리\r\n별', artist: '새 가수', lyrics: '첫 줄\n고친 줄' },
    })
    // 가사를 안 고쳤으면 저장값 원문(CRLF)이 그대로 간다
    expect(planSongUpdate(base, { ...shownInForm(base), title: '새 제목' }, current, 'song-1')).toStrictEqual({
      ok: true,
      input: { id: 'song-1', title: '새 제목', lyrics: '첫 줄\r\n둘째 줄' },
    })
    // CR(옛 맥 줄바꿈)만 다른 가사도 같다
    const crLyrics: Song = { ...OPENED, lyrics: '첫 줄\r둘째 줄' }
    expect(planSongUpdate(base, { ...shownInForm(base), lyrics: '첫 줄\n고친 줄' }, crLyrics, 'song-1')).toStrictEqual({
      ok: true,
      input: { id: 'song-1', title: OPENED.title, lyrics: '첫 줄\n고친 줄' },
    })
  })

  it('양쪽이 고친 값이 화면에서 같으면(한 줄 칸의 줄바꿈, 가사의 CRLF만 다름) 충돌이 아니고 저장값 원문을 그대로 둔다', () => {
    const base = formValuesFromSong(OPENED)
    const current: Song = { ...OPENED, title: '새\n제목', tjNumber: '00\r\n999', lyrics: '새 가사\r\n둘째 줄' }
    // 화면: 같은 글을 입력했다(input은 줄바꿈을 지우고 textarea는 LF로 돌려준다)
    const values = {
      ...shownInForm(base),
      title: shownInInput('새\n제목'),
      tjNumber: shownInInput('00\r\n999'),
      lyrics: shownInTextarea('새 가사\r\n둘째 줄'),
    }
    expect(values).toMatchObject({ title: '새제목', tjNumber: '00999', lyrics: '새 가사\n둘째 줄' })

    expect(planSongUpdate(base, values, current, 'song-1')).toStrictEqual({
      ok: true,
      input: { id: 'song-1', title: '새\n제목', lyrics: '새 가사\r\n둘째 줄' },
    })
  })

  it('지운 선택 칸: 이 폼만 지웠으면 ""를 넣고, 다른 탭만 지웠으면 넣지 않는다. 양쪽이 지웠으면 충돌이 아니고, 한쪽은 지우고 다른 쪽은 고쳤으면 충돌이다', () => {
    const base = formValuesFromSong(OPENED)
    // 이 폼만 지움(생략하면 저장소가 종전 값을 유지해 지운 값이 되살아난다)
    expect(
      planSongUpdate(base, { ...shownInForm(base), artist: '', tjNumber: '', kyNumber: '' }, OPENED, 'song-1'),
    ).toStrictEqual({
      ok: true,
      input: { id: 'song-1', title: OPENED.title, artist: '', tjNumber: '', kyNumber: '', lyrics: OPENED.lyrics },
    })

    // 다른 탭만 지움: 저장소는 지운 가수를 "", 지운 번호는 속성 없이 저장한다
    const cleared: Song = { ...OPENED, artist: '' }
    delete cleared.tjNumber
    expect(planSongUpdate(base, { ...shownInForm(base), title: '새 제목' }, cleared, 'song-1')).toStrictEqual({
      ok: true,
      input: { id: 'song-1', title: '새 제목', lyrics: OPENED.lyrics },
    })
    // 양쪽이 지움
    expect(
      planSongUpdate(base, { ...shownInForm(base), title: '새 제목', artist: '', tjNumber: '' }, cleared, 'song-1'),
    ).toStrictEqual({ ok: true, input: { id: 'song-1', title: '새 제목', lyrics: OPENED.lyrics } })
    // 한쪽은 지우고 다른 쪽은 고침
    expect(planSongUpdate(base, { ...shownInForm(base), tjNumber: '00999' }, cleared, 'song-1')).toStrictEqual({
      ok: false,
      conflicts: ['tjNumber'],
    })
    expect(
      planSongUpdate(base, { ...shownInForm(base), artist: '' }, { ...OPENED, artist: '다른 탭 가수' }, 'song-1'),
    ).toStrictEqual({ ok: false, conflicts: ['artist'] })
  })

  it("editingId가 ''여도 그대로 수정 입력(id: '')을 만든다", () => {
    const base = formValuesFromSong(OPENED)
    const plan = planSongUpdate(base, { ...shownInForm(base), title: '새 제목' }, OPENED, '')
    expect(plan).toStrictEqual({ ok: true, input: { id: '', title: '새 제목', lyrics: OPENED.lyrics } })
    if (plan.ok) expect('id' in plan.input).toBe(true)
  })

  it('input에는 id와 폼 칸만 넣는다: 다른 탭이 별을 켜고 시각이 바뀌었어도 isFavorite·createdAt·updatedAt 키가 없다', () => {
    const base = formValuesFromSong(OPENED)
    const current: Song = { ...OPENED, isFavorite: true, createdAt: 500, updatedAt: 9_000 }
    const values: SongFormValues = { title: '새 제목', artist: '새 가수', tjNumber: '1', kyNumber: '2', lyrics: '새 가사' }

    const plan = planSongUpdate(base, values, current, 'song-1')

    if (!plan.ok) throw new Error('충돌을 기대하지 않음')
    expect(Object.keys(plan.input).sort()).toEqual(['artist', 'id', 'kyNumber', 'lyrics', 'title', 'tjNumber'])
    for (const key of ['isFavorite', 'createdAt', 'updatedAt']) expect(key in plan.input, key).toBe(false)
  })

  it('입력 객체를 고치지 않는다', () => {
    const base = Object.freeze(formValuesFromSong(OPENED))
    const values = Object.freeze({ ...shownInForm(base), title: '새 제목', lyrics: '이 폼 가사' })
    const current = Object.freeze({ ...OPENED, lyrics: '다른 탭 가사', artist: '다른 탭 가수' })
    expect(() => planSongUpdate(base, values, current, 'song-1')).not.toThrow()
    expect(base).toStrictEqual(formValuesFromSong(OPENED))
    expect(values).toStrictEqual({ ...shownInForm(formValuesFromSong(OPENED)), title: '새 제목', lyrics: '이 폼 가사' })
    expect(current).toStrictEqual({ ...OPENED, lyrics: '다른 탭 가사', artist: '다른 탭 가수' })
  })
})

describe('실제 저장소와 왕복: 다른 탭이 먼저 저장한 뒤 이 폼 저장(getSongById → planSongUpdate → saveSong)', () => {
  /** 수정 폼 저장 직전의 순서 그대로: 저장값을 읽어 합친 입력을 저장한다 */
  function saveMerged(base: SongFormValues, values: SongFormValues, id: string): Song {
    const current = getSongById(id)
    if (!current) throw new Error('곡을 읽지 못했어요')
    const plan = planSongUpdate(base, values, current, id)
    if (!plan.ok) throw new Error(`충돌을 기대하지 않음: ${plan.conflicts.join(', ')}`)
    return expectOk(saveSong(plan.input))
  }

  it('검수 순서: 다른 탭이 가사를 고쳐 저장하고 별을 켠 뒤, 먼저 열어 둔 폼에서 제목만 고쳐 저장하면 제목·가사·별이 모두 남고 createdAt 유지, updatedAt 증가', () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000)
    const created = expectOk(saveSong(toSongInput(formValues(), EMPTY_FORM_VALUES)))
    // 이 폼(탭 A)과 다른 탭(탭 B)이 같은 곡의 수정 폼을 연다
    const baseA = formValuesFromSong(created)
    const baseB = formValuesFromSong(created)

    // 탭 B: 가사를 고쳐 저장하고 별을 켠다
    vi.setSystemTime(2_000)
    const lyricsB = '다른 탭에서 고친 가사\n둘째 줄'
    saveMerged(baseB, { ...shownInForm(baseB), lyrics: lyricsB }, created.id)
    vi.setSystemTime(2_500)
    const favorite = expectOk(toggleFavorite(created.id))
    expect(favorite).toMatchObject({ lyrics: lyricsB, isFavorite: true })
    const songCount = getSongs().length

    // 탭 A: 처음 연 화면에서 제목만 고쳐 저장한다
    vi.setSystemTime(3_000)
    const edited = saveMerged(baseA, { ...shownInForm(baseA), title: '이 폼에서 고친 제목' }, created.id)

    expect(edited).toMatchObject({
      id: created.id,
      title: '이 폼에서 고친 제목',
      artist: 'Haru',
      tjNumber: '00123',
      kyNumber: '00541',
      lyrics: lyricsB,
      isFavorite: true,
      createdAt: 1_000,
      updatedAt: 3_000,
    })
    expect(edited.updatedAt).toBeGreaterThan(favorite.updatedAt)
    const stored = readStoredSongs().find((song) => song.id === created.id)
    expect(stored).toMatchObject({ title: '이 폼에서 고친 제목', lyrics: lyricsB, isFavorite: true, createdAt: 1_000 })
    expect(getSongs()).toHaveLength(songCount)
  })

  it('이 폼이 지운 가수·TJ 번호는 지워지고, 다른 탭이 고친 가사는 남는다', () => {
    const created = expectOk(saveSong(toSongInput(formValues(), EMPTY_FORM_VALUES)))
    const base = formValuesFromSong(created)
    expectOk(saveSong({ id: created.id, title: created.title, lyrics: '다른 탭 가사' }))

    const edited = saveMerged(base, { ...shownInForm(base), artist: '', tjNumber: '' }, created.id)

    expect(edited).toMatchObject({ artist: '', kyNumber: '00541', lyrics: '다른 탭 가사' })
    expect('tjNumber' in edited).toBe(false)
    const stored = readStoredSongs().find((song) => song.id === created.id)
    expect(stored?.artist).toBe('')
    expect(Object.keys(stored ?? {})).not.toContain('tjNumber')
  })

  it('다른 탭이 지운 금영 번호는 이 폼이 제목만 고쳐 저장해도 되살아나지 않는다', () => {
    const created = expectOk(saveSong(toSongInput(formValues(), EMPTY_FORM_VALUES)))
    const base = formValuesFromSong(created)
    expectOk(saveSong({ id: created.id, title: created.title, kyNumber: '', lyrics: created.lyrics }))
    expect('kyNumber' in (getSongById(created.id) ?? {})).toBe(false)

    const edited = saveMerged(base, { ...shownInForm(base), title: '새 제목' }, created.id)

    expect(edited).toMatchObject({ title: '새 제목', tjNumber: '00123' })
    expect('kyNumber' in edited).toBe(false)
    const stored = readStoredSongs().find((song) => song.id === created.id)
    expect(Object.keys(stored ?? {})).not.toContain('kyNumber')
  })

  it('다른 탭이 가수만 고친 CRLF 가사 곡의 제목을 이 폼에서 고치면 가사 원문(CRLF·CR)이 바이트 그대로 남는다', () => {
    const song: Song = {
      id: 'crlf',
      title: '원래 제목',
      artist: '원래 가수',
      lyrics: CRLF_LYRICS,
      isFavorite: false,
      createdAt: 1,
      updatedAt: 1,
    }
    putSongs([song])
    const base = formValuesFromSong(song)
    expectOk(saveSong({ id: 'crlf', title: song.title, artist: '다른 탭 가수', lyrics: song.lyrics }))

    saveMerged(base, { ...shownInForm(base), title: '바뀐 제목' }, 'crlf')

    const [stored] = readStoredSongs()
    expect(stored).toMatchObject({ title: '바뀐 제목', artist: '다른 탭 가수' })
    expect(stored.lyrics).toBe(CRLF_LYRICS)
    expect(localStorage.getItem(SONGS_KEY)).toContain(JSON.stringify(CRLF_LYRICS))
  })
})
