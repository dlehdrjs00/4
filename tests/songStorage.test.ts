/**
 * 저장소 모듈 테스트 (vitest + jsdom).
 * 지시서 2장(타입과 저장 규칙)·3장(샘플 두 곡)의 표와 엣지 케이스를 저장소 함수를 직접 호출해 검증한다.
 * 저장소는 캐시가 없으므로 각 테스트 전후에 localStorage.clear()만 하면 초기 상태가 된다.
 */
import { act, createElement, StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AppSettings,
  Song,
  SongInput,
  StorageErrorCode,
  StorageResult,
} from '../src/types/song.ts'
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  SONGS_STORAGE_KEY,
  deleteSong,
  getSettings,
  getSongById,
  getSongLoadStatus,
  getSongs,
  readSongForEdit,
  saveSettings,
  saveSong,
  toggleFavorite,
} from '../src/storage/songStorage.ts'

const SONGS_KEY = 'karaoke.songs.v1'
const SETTINGS_KEY = 'karaoke.settings.v1'
const PAPER_ID = 'sample-paper-moon-walk'
const UMBRELLA_ID = 'sample-blue-umbrella'

// 지시서 3장 코드 블록의 개행을 그대로 옮긴 기대값(빈 줄 포함, 앞뒤 개행 없음)
const PAPER_LYRICS =
  '紙の月をポケットに\n카미노 츠키오 포켓토니\n\n小さな夜を持ち帰る\n치이사나 요루오 모치카에루'
const UMBRELLA_LYRICS = '아오이 카사오 히라이테\n아메노 리즈무데 아루쿠'

// 원문 보존 확인용 입력(앞뒤 공백, 들여쓰기·탭, 연속 빈 줄, CRLF, 줄 끝 공백, 전각 공백, 끝 개행)
const RAW_TITLE = '  앞뒤 공백이 있는 제목 '
const RAW_LYRICS =
  '  들여쓴 첫 줄\n\t탭으로 시작\n\n\n빈 줄 두 개 뒤\r\nCRLF 줄   \n　전각 공백 줄\n끝 줄 뒤 개행\n'

const DEFAULTS: AppSettings = { fontSize: 22, showOriginal: true, autoStyleLyrics: true }

const originalLocalStorage = Object.getOwnPropertyDescriptor(window, 'localStorage')

function restoreLocalStorage(): void {
  if (originalLocalStorage) Object.defineProperty(window, 'localStorage', originalLocalStorage)
}

/** window.localStorage getter 자체를 바꾼다(afterEach에서 원래대로 복구) */
function replaceLocalStorageGetter(get: () => Storage | null): void {
  Object.defineProperty(window, 'localStorage', { configurable: true, get })
}

/** 저장값을 직접 넣을 때 쓰는 곡 */
function makeSong(overrides: Partial<Song> = {}): Song {
  return {
    id: 'song-1',
    title: '테스트 곡',
    artist: '테스트 가수',
    lyrics: '첫 줄\n둘째 줄',
    isFavorite: false,
    createdAt: 1_000,
    updatedAt: 1_000,
    ...overrides,
  }
}

function putSongs(songs: Song[]): void {
  localStorage.setItem(SONGS_KEY, JSON.stringify({ initialized: true, songs }))
}

function readSongsRaw(): string | null {
  return localStorage.getItem(SONGS_KEY)
}

function readStoredStore(): { initialized: boolean; songs: Song[] } {
  return JSON.parse(readSongsRaw() ?? 'null')
}

function readStoredSettings(): unknown {
  return JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null')
}

/** setItem 호출을 감시한다(실제 기록은 그대로 수행) */
function spyOnSetItem() {
  return vi.spyOn(Storage.prototype, 'setItem')
}

/** 저장 공간 부족(QuotaExceededError)을 흉내 낸다 */
function failSetItem() {
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('저장 공간이 부족합니다', 'QuotaExceededError')
  })
}

function songKeyWrites(spy: ReturnType<typeof spyOnSetItem>) {
  return spy.mock.calls.filter(([key]) => key === SONGS_KEY)
}

function expectOk<T>(result: StorageResult<T>): T {
  if (!result.ok) throw new Error(`성공을 기대했지만 실패: ${result.error} (${result.message})`)
  return result.value
}

function expectFailure<T>(result: StorageResult<T>, error: StorageErrorCode): void {
  expect(result).toMatchObject({ ok: false, error })
  if (!result.ok) expect(result.message).not.toBe('')
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  restoreLocalStorage()
  localStorage.clear()
})

describe('저장 키', () => {
  it('곡과 설정은 서로 다른 전용 키를 쓴다', () => {
    expect(SONGS_STORAGE_KEY).toBe(SONGS_KEY)
    expect(SETTINGS_STORAGE_KEY).toBe(SETTINGS_KEY)
  })
})

describe('시작 시 샘플 주입: 읽기에 성공했고 키가 없음', () => {
  it('고정 ID 샘플 두 곡과 초기화 플래그를 한 번의 setItem으로 함께 기록한다', () => {
    const setItem = spyOnSetItem()
    const songs = getSongs()

    expect(songs.map((song) => song.id)).toEqual([PAPER_ID, UMBRELLA_ID])
    expect(setItem).toHaveBeenCalledTimes(1)
    const [key, value] = setItem.mock.calls[0]
    expect(key).toBe(SONGS_KEY)
    expect(JSON.parse(value)).toStrictEqual({ initialized: true, songs })
  })

  it('샘플 두 곡의 내용이 지시서와 같다(가사 개행·빈 줄 그대로, 번호는 문자열)', () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_700_000_000_000)
    const now = Date.now()

    expect(getSongs()).toStrictEqual([
      {
        id: PAPER_ID,
        title: '종이달 산책',
        artist: '테스트 가수 A',
        tjNumber: '00123',
        kyNumber: '45678',
        lyrics: PAPER_LYRICS,
        isFavorite: false,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: UMBRELLA_ID,
        title: '파란 우산',
        artist: '테스트 가수 B',
        tjNumber: '98765',
        lyrics: UMBRELLA_LYRICS,
        isFavorite: false,
        createdAt: now,
        updatedAt: now,
      },
    ])
    // 둘째 곡은 번호가 하나뿐이라 금영 번호 속성 자체가 없다
    expect('kyNumber' in getSongs()[1]).toBe(false)
    expect(readSongsRaw()).toContain('"tjNumber":"00123"')
  })

  it('getSongs를 반복 호출해도(StrictMode 이중 실행) setItem은 1회이고 두 곡만 남는다', () => {
    const setItem = spyOnSetItem()
    const results = [getSongs(), getSongs(), getSongs()]

    expect(songKeyWrites(setItem)).toHaveLength(1)
    for (const songs of results) {
      expect(songs.map((song) => song.id)).toEqual([PAPER_ID, UMBRELLA_ID])
      // 두 번째 호출부터는 기록된 값을 읽으므로 생성 시각까지 같다
      expect(songs).toStrictEqual(results[0])
    }
    expect(readStoredStore().songs).toHaveLength(2)
  })

  it('React StrictMode로 렌더링해 초기화가 반복돼도 샘플은 한 번만 기록되고 두 곡만 남는다', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const setItem = spyOnSetItem()
    let reads = 0

    function Probe() {
      const [songs] = useState(() => {
        reads += 1
        return getSongs()
      })
      useEffect(() => {
        reads += 1
        getSongs()
      }, [])
      return createElement('output', null, songs.map((song) => song.id).join(','))
    }

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(createElement(StrictMode, null, createElement(Probe)))
    })

    // StrictMode가 상태 초기화와 effect를 반복 실행했는데도 기록은 한 번뿐이다
    expect(reads).toBeGreaterThanOrEqual(3)
    expect(songKeyWrites(setItem)).toHaveLength(1)
    expect(container.textContent).toBe(`${PAPER_ID},${UMBRELLA_ID}`)
    expect(readStoredStore().songs.map((song) => song.id)).toEqual([PAPER_ID, UMBRELLA_ID])

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it('새로고침(모듈 다시 불러오기) 뒤에도 같은 두 ID와 생성 시각을 유지하고 다시 기록하지 않는다', async () => {
    const firstVisit = getSongs()

    vi.resetModules()
    const reloaded = await import('../src/storage/songStorage.ts')
    const setItem = spyOnSetItem()

    expect(reloaded.getSongs()).toStrictEqual(firstVisit)
    expect(setItem).not.toHaveBeenCalled()
  })

  it('뷰어로 바로 들어와 getSongById를 먼저 불러도 샘플을 한 번만 기록한다', () => {
    const setItem = spyOnSetItem()

    expect(getSongById(UMBRELLA_ID)?.title).toBe('파란 우산')
    expect(getSongById('없는-id')).toBeUndefined()
    expect(getSongs()).toHaveLength(2)
    expect(songKeyWrites(setItem)).toHaveLength(1)
  })

  it('샘플 기록이 실패해도 예외 없이 샘플을 보여 주고, 아무것도 남기지 않았다가 다음 읽기에서 다시 기록한다', () => {
    failSetItem()
    expect(getSongs().map((song) => song.id)).toEqual([PAPER_ID, UMBRELLA_ID])
    expect(getSongById(PAPER_ID)?.title).toBe('종이달 산책')
    expect(getSongLoadStatus()).toBe('ok')

    vi.restoreAllMocks()
    expect(readSongsRaw()).toBeNull()
    getSongs()
    expect(readStoredStore().songs.map((song) => song.id)).toEqual([PAPER_ID, UMBRELLA_ID])
  })

  it('getSongLoadStatus는 키가 없을 때 ok이고 아무것도 기록하지 않는다', () => {
    const setItem = spyOnSetItem()
    expect(getSongLoadStatus()).toBe('ok')
    expect(setItem).not.toHaveBeenCalled()
    expect(readSongsRaw()).toBeNull()
  })

  it.each<[string, () => StorageResult<unknown>, string[]]>([
    ['신규 저장', () => saveSong({ title: '새 곡', lyrics: '가사' }), [PAPER_ID, UMBRELLA_ID, '*']],
    ['즐겨찾기 변경', () => toggleFavorite(PAPER_ID), [PAPER_ID, UMBRELLA_ID]],
    ['삭제', () => deleteSong(UMBRELLA_ID), [PAPER_ID]],
  ])(
    '목록을 읽기 전 첫 호출이 쓰기(%s)여도 샘플·초기화 플래그와 함께 한 번의 setItem으로 기록한다',
    (_label, write, expectedIds) => {
      const setItem = spyOnSetItem()
      expectOk(write())

      expect(songKeyWrites(setItem)).toHaveLength(1)
      const store = readStoredStore()
      expect(store.initialized).toBe(true)
      expect(store.songs.map((song) => (song.id.startsWith('sample-') ? song.id : '*'))).toEqual(
        expectedIds,
      )
    },
  )

  it('목록을 읽기 전 없는 ID를 지우면 not-found이고 아무것도 기록하지 않는다', () => {
    const setItem = spyOnSetItem()
    expectFailure(deleteSong('없는-id'), 'not-found')
    expectFailure(toggleFavorite('없는-id'), 'not-found')
    expect(setItem).not.toHaveBeenCalled()
    expect(readSongsRaw()).toBeNull()
  })
})

describe('초기화된 곡 목록이 있음', () => {
  it('{ initialized: true, songs: [] }이면 빈 목록을 유지하고 샘플을 다시 넣지 않는다', () => {
    const raw = JSON.stringify({ initialized: true, songs: [] })
    localStorage.setItem(SONGS_KEY, raw)
    const setItem = spyOnSetItem()

    expect(getSongs()).toEqual([])
    expect(getSongs()).toEqual([])
    expect(getSongById(PAPER_ID)).toBeUndefined()
    expect(getSongLoadStatus()).toBe('ok')
    expect(setItem).not.toHaveBeenCalled()
    expect(readSongsRaw()).toBe(raw)
  })

  it('기존 목록을 저장 순서대로 그대로 사용한다', () => {
    const songs = [
      makeSong({ id: 'a', tjNumber: '00001' }),
      makeSong({ id: 'b', title: '둘째 곡', kyNumber: '0777', isFavorite: true }),
    ]
    putSongs(songs)
    const setItem = spyOnSetItem()

    expect(getSongs()).toStrictEqual(songs)
    expect(getSongById('b')).toStrictEqual(songs[1])
    expect(getSongById('없는-id')).toBeUndefined()
    expect(getSongLoadStatus()).toBe('ok')
    expect(setItem).not.toHaveBeenCalled()
  })
})

describe('수정 제출 전 조회', () => {
  it('키가 사라지면 고정 ID의 샘플도 새로 만들지 않는다', () => {
    const write = spyOnSetItem()
    expectFailure(readSongForEdit(PAPER_ID), 'not-found')
    expectFailure(readSongForEdit('user-song'), 'not-found')
    expect(write).not.toHaveBeenCalled()
    expect(readSongsRaw()).toBeNull()
  })

  it('한 번의 읽기에서 난 예외를 그대로 알리고 다음 조회에서 최신 곡을 돌려준다', () => {
    const song = makeSong()
    putSongs([song])
    const write = spyOnSetItem()
    const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementationOnce(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    expectFailure(readSongForEdit(song.id), 'unavailable')
    expect(read).toHaveBeenCalledTimes(1)
    expect(expectOk(readSongForEdit(song.id))).toStrictEqual(song)
    expectFailure(readSongForEdit('없는-id'), 'not-found')
    expect(write).not.toHaveBeenCalled()
  })
})

describe('읽기 예외·깨진 JSON·잘못된 곡 데이터 구조: 원본 보존', () => {
  const VALID = {
    id: 'a',
    title: '제목',
    artist: '',
    lyrics: '가사',
    isFavorite: false,
    createdAt: 1,
    updatedAt: 1,
  }
  const storeWith = (songs: unknown[]) => JSON.stringify({ initialized: true, songs })

  /**
   * 제목·가사 필수값을 어긴 저장값. 저장 입력(saveSong)과 같은 isBlank 기준으로 비어 있는 곡이 들어 있다.
   * 아래 CORRUPTED_CASES 표와 개별 테스트가 같은 원문을 쓴다.
   */
  const BLANK_FIELD_RAWS = {
    /** 제목만 빈 문자열(가사는 정상) */
    titleEmpty: storeWith([{ ...VALID, title: '' }]),
    /** 가사만 공백뿐(제목은 정상) */
    lyricsSpaces: storeWith([{ ...VALID, lyrics: '   ' }]),
    /** 검수자 재현값 그대로: 제목 "", 가사 "   " */
    reviewerRepro: storeWith([{ ...VALID, title: '', lyrics: '   ' }]),
    /**
     * 한글 채움 문자(U+3164)뿐인 제목. 들여쓰기·줄바꿈이 있고 U+3164를 JSON 이스케이프로 적은 원문이라
     * 저장소가 다시 직렬화해 쓰면 바이트가 달라진다(원문을 한 글자도 바꾸지 않았는지까지 드러난다).
     */
    titleHangulFiller: [
      '{',
      '  "initialized": true,',
      '  "songs": [',
      '    {"id":"a","title":"\\u3164","artist":"","lyrics":"가사","isFavorite":false,"createdAt":1,"updatedAt":1}',
      '  ]',
      '}',
    ].join('\n'),
    /** 보이지 않는 문자만 섞인 제목(제로폭 공백 U+200B·단어 결합자 U+2060·BOM U+FEFF·한글 채움 문자 U+3164) */
    titleInvisibleMix: storeWith([{ ...VALID, title: '\u200B\u2060\uFEFF\u3164' }]),
    /** 공백·탭·CRLF·빈 줄·전각 공백(U+3000)과 보이지 않는 문자(U+3164·U+200B·U+FEFF)뿐인 가사 */
    lyricsBlankLooking: storeWith([
      { ...VALID, lyrics: ' \r\n\n\t\u3000\n\u3164\u3164\n\u200B \n\uFEFF' },
    ]),
    /** 정상 곡 뒤에 제목이 빈 곡이 하나 섞인 목록 */
    blankTitleAfterValid: storeWith([VALID, { ...VALID, id: 'b', title: '' }]),
  }

  const CORRUPTED_CASES: [string, string][] = [
    ['깨진 JSON', '{"initialized":true,"songs":['],
    ['JSON이 아닌 문자열', 'not json'],
    ['빈 문자열', ''],
    ['루트가 배열', JSON.stringify([VALID])],
    ['루트가 null', 'null'],
    ['루트가 숫자', '42'],
    ['루트가 문자열', '"songs"'],
    ['initialized가 false', JSON.stringify({ initialized: false, songs: [VALID] })],
    ['initialized가 문자열 "true"', JSON.stringify({ initialized: 'true', songs: [VALID] })],
    ['initialized 누락', JSON.stringify({ songs: [VALID] })],
    ['songs가 배열이 아님', JSON.stringify({ initialized: true, songs: { 0: VALID } })],
    ['songs 누락', JSON.stringify({ initialized: true })],
    ['곡이 null', storeWith([null])],
    ['곡이 배열', storeWith([[VALID]])],
    ['id가 숫자', storeWith([{ ...VALID, id: 1 }])],
    ['id가 빈 문자열', storeWith([{ ...VALID, id: '' }])],
    ['title 누락', storeWith([{ id: 'a', artist: '', lyrics: '가사', isFavorite: false, createdAt: 1, updatedAt: 1 }])],
    ['artist가 null', storeWith([{ ...VALID, artist: null }])],
    ['lyrics가 숫자', storeWith([{ ...VALID, lyrics: 123 }])],
    ['isFavorite가 문자열', storeWith([{ ...VALID, isFavorite: 'true' }])],
    ['createdAt이 문자열', storeWith([{ ...VALID, createdAt: '1' }])],
    ['updatedAt이 null(NaN을 직렬화한 값)', storeWith([{ ...VALID, updatedAt: Number.NaN }])],
    [
      'createdAt이 Infinity(1e999)',
      '{"initialized":true,"songs":[{"id":"a","title":"제목","artist":"","lyrics":"가사","isFavorite":false,"createdAt":1e999,"updatedAt":1}]}',
    ],
    ['tjNumber가 숫자', storeWith([{ ...VALID, tjNumber: 123 }])],
    ['kyNumber가 null', storeWith([{ ...VALID, kyNumber: null }])],
    ['정상 곡 뒤에 잘못된 곡 하나', storeWith([VALID, { ...VALID, id: 'b', isFavorite: 1 }])],
    ['ID 중복', storeWith([VALID, { ...VALID, title: '다른 곡' }])],
    // 제목·가사 필수값 위반(저장 입력과 같은 isBlank 기준으로 비어 있음)
    ['제목만 빈 문자열', BLANK_FIELD_RAWS.titleEmpty],
    ['가사만 공백뿐', BLANK_FIELD_RAWS.lyricsSpaces],
    ['제목 ""·가사 "   "(검수자 재현값)', BLANK_FIELD_RAWS.reviewerRepro],
    ['한글 채움 문자(U+3164)뿐인 제목(JSON 이스케이프 원문)', BLANK_FIELD_RAWS.titleHangulFiller],
    ['보이지 않는 문자만 섞인 제목(U+200B·U+2060·U+FEFF·U+3164)', BLANK_FIELD_RAWS.titleInvisibleMix],
    ['공백·빈 줄·보이지 않는 문자뿐인 가사', BLANK_FIELD_RAWS.lyricsBlankLooking],
    ['정상 곡 뒤에 제목이 빈 곡 하나', BLANK_FIELD_RAWS.blankTitleAfterValid],
  ]

  it.each(CORRUPTED_CASES)(
    '%s: 빈 목록·corrupted 상태로 열리고, 원본 문자열을 그대로 두며 샘플을 넣지 않는다',
    (_label, raw) => {
      localStorage.setItem(SONGS_KEY, raw)
      const setItem = spyOnSetItem()

      expect(getSongs()).toEqual([])
      expect(getSongById('a')).toBeUndefined()
      expectFailure(readSongForEdit('a'), 'corrupted')
      expect(getSongById(PAPER_ID)).toBeUndefined()
      expect(getSongLoadStatus()).toBe('corrupted')
      expect(setItem).not.toHaveBeenCalled()
      expect(readSongsRaw()).toBe(raw)
    },
  )

  it.each(CORRUPTED_CASES)(
    '%s: 받은 빈 배열을 근거로 바로 저장하는 흐름을 막는다(쓰기 함수는 corrupted, 원본 유지)',
    (_label, raw) => {
      localStorage.setItem(SONGS_KEY, raw)
      const setItem = spyOnSetItem()

      expect(getSongs()).toEqual([])
      expectFailure(saveSong({ title: '새 곡', lyrics: '새 가사' }), 'corrupted')
      expectFailure(saveSong({ id: 'a', title: '수정', lyrics: '수정 가사' }), 'corrupted')
      expectFailure(deleteSong('a'), 'corrupted')
      expectFailure(toggleFavorite('a'), 'corrupted')
      expect(setItem).not.toHaveBeenCalled()
      expect(readSongsRaw()).toBe(raw)
    },
  )

  it('새로고침 뒤에도 손상 원본이 그대로 남는다', async () => {
    const raw = '{"initialized":true,"songs":[{"id":"a"'
    localStorage.setItem(SONGS_KEY, raw)
    getSongs()
    saveSong({ title: '새 곡', lyrics: '가사' })

    vi.resetModules()
    const reloaded = await import('../src/storage/songStorage.ts')
    expect(reloaded.getSongs()).toEqual([])
    expect(reloaded.getSongLoadStatus()).toBe('corrupted')
    expect(readSongsRaw()).toBe(raw)
  })

  it('곡 데이터가 손상돼도 설정은 따로 읽고 저장할 수 있다', () => {
    const raw = '{broken'
    localStorage.setItem(SONGS_KEY, raw)

    expectOk(saveSettings({ fontSize: 30 }))
    expect(getSettings().fontSize).toBe(30)
    expect(readSongsRaw()).toBe(raw)
  })

  it('getItem이 예외를 던지면 빈 목록·unavailable이고 쓰기도 거부해 원본을 보존한다', () => {
    putSongs([makeSong({ id: 'a' })])
    const before = readSongsRaw()
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('읽기 실패', 'SecurityError')
    })
    const setItem = spyOnSetItem()

    expect(getSongs()).toEqual([])
    expect(getSongById('a')).toBeUndefined()
    expect(getSongLoadStatus()).toBe('unavailable')
    expectFailure(saveSong({ title: '새 곡', lyrics: '가사' }), 'unavailable')
    expectFailure(deleteSong('a'), 'unavailable')
    expectFailure(toggleFavorite('a'), 'unavailable')
    expect(getSettings()).toStrictEqual(DEFAULTS)
    expectFailure(saveSettings({ fontSize: 20 }), 'unavailable')
    expect(setItem).not.toHaveBeenCalled()

    vi.restoreAllMocks()
    expect(readSongsRaw()).toBe(before)
  })

  it('window.localStorage getter 자체가 예외를 던져도 모든 함수가 예외 없이 동작한다', () => {
    putSongs([makeSong({ id: 'a' })])
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ fontSize: 30, showOriginal: false, autoStyleLyrics: false }),
    )
    replaceLocalStorageGetter(() => {
      throw new DOMException('저장소 접근이 차단됐어요', 'SecurityError')
    })
    expect(() => window.localStorage).toThrow()

    expect(getSongs()).toEqual([])
    expect(getSongById('a')).toBeUndefined()
    expect(getSongLoadStatus()).toBe('unavailable')
    expectFailure(saveSong({ title: '새 곡', lyrics: '가사' }), 'unavailable')
    expectFailure(deleteSong('a'), 'unavailable')
    expectFailure(toggleFavorite('a'), 'unavailable')
    expect(getSettings()).toStrictEqual(DEFAULTS)
    expectFailure(saveSettings({ fontSize: 20 }), 'unavailable')

    // 접근이 다시 가능해지면 원래 데이터가 그대로 있다
    restoreLocalStorage()
    expect(getSongs().map((song) => song.id)).toEqual(['a'])
    expect(getSettings()).toStrictEqual({ fontSize: 30, showOriginal: false, autoStyleLyrics: false })
  })

  it('window.localStorage가 null이어도 예외 없이 unavailable로 처리한다', () => {
    replaceLocalStorageGetter(() => null)

    expect(getSongs()).toEqual([])
    expect(getSongById(PAPER_ID)).toBeUndefined()
    expect(getSongLoadStatus()).toBe('unavailable')
    expectFailure(saveSong({ title: '새 곡', lyrics: '가사' }), 'unavailable')
    expectFailure(deleteSong(PAPER_ID), 'unavailable')
    expectFailure(toggleFavorite(PAPER_ID), 'unavailable')
    expect(getSettings()).toStrictEqual(DEFAULTS)
    expectFailure(saveSettings({ showOriginal: false }), 'unavailable')
  })

  describe('제목·가사 필수값: 저장 입력과 같은 isBlank 기준으로 비어 있는 곡이 있으면 목록 전체가 손상', () => {
    /**
     * 손상 판정과 원본 보존을 함께 확인한다.
     * - 읽기: 빈 목록, ids의 곡은 undefined, corrupted, 샘플 미주입
     * - 쓰기: 신규 저장과 ids 각각의 수정·삭제·즐겨찾기 변경이 모두 { ok: false, error: 'corrupted' }
     * - 그동안 setItem 0회, 곡 키 원문은 처음 넣은 문자열과 같다(toBe는 Object.is 비교라 한 글자만 달라도 실패)
     */
    function expectCorruptedAndPreserved(raw: string, ids: readonly string[]): void {
      localStorage.setItem(SONGS_KEY, raw)
      const setItem = spyOnSetItem()

      expect(getSongs()).toEqual([])
      for (const id of ids) expect(getSongById(id)).toBeUndefined()
      expect(getSongLoadStatus()).toBe('corrupted')
      expect(getSongById(PAPER_ID)).toBeUndefined()
      expect(getSongById(UMBRELLA_ID)).toBeUndefined()

      expectFailure(saveSong({ title: '새 곡', lyrics: '새 가사' }), 'corrupted')
      for (const id of ids) {
        expectFailure(saveSong({ id, title: '수정한 제목', lyrics: '수정한 가사' }), 'corrupted')
        expectFailure(deleteSong(id), 'corrupted')
        expectFailure(toggleFavorite(id), 'corrupted')
      }

      expect(setItem).not.toHaveBeenCalled()
      expect(readSongsRaw()).toBe(raw)
    }

    it('제목만 빈 문자열("")인 곡: 빈 목록·corrupted로 읽고, 쓰기를 모두 거부하며 원문을 그대로 둔다', () => {
      expectCorruptedAndPreserved(BLANK_FIELD_RAWS.titleEmpty, ['a'])
    })

    it('가사만 공백뿐("   ")인 곡: 빈 목록·corrupted로 읽고, 쓰기를 모두 거부하며 원문을 그대로 둔다', () => {
      expectCorruptedAndPreserved(BLANK_FIELD_RAWS.lyricsSpaces, ['a'])
    })

    it('검수자 재현값(title: "", lyrics: "   "): 목록을 읽은 뒤 toggleFavorite가 corrupted로 실패하고 저장 원문이 바뀌지 않는다', () => {
      const raw = BLANK_FIELD_RAWS.reviewerRepro
      expect(JSON.parse(raw).songs[0]).toMatchObject({ title: '', lyrics: '   ' })
      localStorage.setItem(SONGS_KEY, raw)
      const setItem = spyOnSetItem()

      // 수정 전에는 이 곡을 정상으로 읽었고, 즐겨찾기 변경이 성공해 isFavorite·updatedAt이 바뀐 목록을 다시 썼다
      const listed = getSongs()
      const toggled = toggleFavorite('a')
      expect(toggled).toMatchObject({ ok: false, error: 'corrupted' })
      expect(setItem).not.toHaveBeenCalled()
      expect(readSongsRaw()).toBe(raw)

      expect(listed).toEqual([])
      expect(getSongById('a')).toBeUndefined()
      expect(getSongById(PAPER_ID)).toBeUndefined()
      expect(getSongLoadStatus()).toBe('corrupted')

      // 다시 토글하거나 다른 쓰기를 시도해도 모두 거부하고 끝까지 아무것도 쓰지 않는다
      expectFailure(toggleFavorite('a'), 'corrupted')
      expectFailure(saveSong({ title: '새 곡', lyrics: '새 가사' }), 'corrupted')
      expectFailure(saveSong({ id: 'a', title: '수정한 제목', lyrics: '수정한 가사' }), 'corrupted')
      expectFailure(deleteSong('a'), 'corrupted')
      expect(setItem).not.toHaveBeenCalled()
      expect(readSongsRaw()).toBe(raw)
    })

    it('한글 채움 문자(U+3164)뿐인 제목: 손상으로 보고, JSON 이스케이프로 적힌 원문을 한 글자도 바꾸지 않는다', () => {
      expect(JSON.parse(BLANK_FIELD_RAWS.titleHangulFiller).songs[0].title).toBe('\u3164')
      expectCorruptedAndPreserved(BLANK_FIELD_RAWS.titleHangulFiller, ['a'])
    })

    it('보이지 않는 문자만 섞인 제목(U+200B·U+2060·U+FEFF·U+3164): 손상으로 보고 원문을 그대로 둔다', () => {
      expectCorruptedAndPreserved(BLANK_FIELD_RAWS.titleInvisibleMix, ['a'])
    })

    it('공백·빈 줄·보이지 않는 문자뿐인 가사: 손상으로 보고 원문을 그대로 둔다', () => {
      expectCorruptedAndPreserved(BLANK_FIELD_RAWS.lyricsBlankLooking, ['a'])
    })

    it('정상 곡 뒤에 제목이 빈 곡이 하나 섞이면 정상 곡까지 포함해 목록 전체를 손상으로 본다', () => {
      expectCorruptedAndPreserved(BLANK_FIELD_RAWS.blankTitleAfterValid, ['a', 'b'])
    })

    it('양성 대조: 앞뒤 공백이 있는 제목과 들여쓰기·빈 줄이 있는 가사는 정상으로 읽고, 다른 곡을 토글해도 원문 그대로 남는다', () => {
      // 가사에는 들여쓰기·탭·연속 빈 줄·보이지 않는 문자(U+3164)뿐인 줄·전각 공백·끝 개행을 담는다.
      // 빈 값 판정은 값 전체로 하므로 일부 줄이 비어 보여도 보이는 글자가 있으면 정상이다
      const spaced = {
        ...VALID,
        id: 'a',
        title: '  제목  ',
        lyrics: '  들여쓴 첫 줄\n\t탭으로 시작\n\n\n\u3164\n\u3000전각 공백 줄\n끝 줄\n',
      }
      const other = { ...VALID, id: 'b', title: '다른 곡' }
      const raw = storeWith([spaced, other])
      localStorage.setItem(SONGS_KEY, raw)

      expect(getSongLoadStatus()).toBe('ok')
      expect(getSongs()).toStrictEqual([spaced, other])
      expect(getSongById('a')).toStrictEqual(spaced)
      // 읽기만으로는 아무것도 쓰지 않는다
      expect(readSongsRaw()).toBe(raw)

      expect(expectOk(toggleFavorite('b')).isFavorite).toBe(true)
      const stored = readStoredStore().songs.find((song) => song.id === 'a')
      expect(stored?.title).toBe('  제목  ')
      expect(stored?.lyrics).toBe(spaced.lyrics)
      expect(stored).toStrictEqual(spaced)
      expect(getSongById('a')).toStrictEqual(spaced)
      expect(getSongLoadStatus()).toBe('ok')
    })

    /**
     * 양성 대조(글자 종류): 한글이 없어도, 보이지 않는 문자(ZWJ)가 섞여 있어도 보이는 글자가 있으면 정상이다.
     * 필수값 검사가 "한글이 있어야 가사"나 "이모지만 있는 제목은 빈 값"처럼 지나치게 좁아지면 이 표가 잡는다.
     */
    it.each<[string, Partial<Song>]>([
      ['이모지·ZWJ만 있는 제목(👨 U+200D 👩 U+200D 👧)', { title: '👨\u200D👩\u200D👧' }],
      ['한글 없이 일본어만 있는 가사', { lyrics: '紙の月をポケットに\n小さな夜を持ち帰る' }],
    ])('양성 대조(%s): 정상으로 읽고, 다른 곡을 토글해도 원문 그대로 남는다', (_label, fields) => {
      const song = { ...VALID, id: 'a', ...fields }
      const other = { ...VALID, id: 'b', title: '다른 곡' }
      const raw = storeWith([song, other])
      localStorage.setItem(SONGS_KEY, raw)

      expect(getSongLoadStatus()).toBe('ok')
      expect(getSongs()).toStrictEqual([song, other])
      expect(getSongById('a')).toStrictEqual(song)
      // 읽기만으로는 아무것도 쓰지 않는다
      expect(readSongsRaw()).toBe(raw)

      expect(expectOk(toggleFavorite('b')).isFavorite).toBe(true)
      expect(readStoredStore().songs.find((s) => s.id === 'a')).toStrictEqual(song)
      expect(getSongById('a')).toStrictEqual(song)
      expect(getSongLoadStatus()).toBe('ok')
    })

    it('새로고침(vi.resetModules) 뒤에도 원문이 그대로이고, 다시 불러온 모듈도 corrupted로 보고 쓰기를 거부한다', async () => {
      const raw = BLANK_FIELD_RAWS.reviewerRepro
      localStorage.setItem(SONGS_KEY, raw)
      const setItem = spyOnSetItem()
      // 새로고침 전: 목록을 읽고 즐겨찾기 변경·저장을 시도한다
      getSongs()
      toggleFavorite('a')
      saveSong({ title: '새 곡', lyrics: '가사' })

      vi.resetModules()
      const reloaded = await import('../src/storage/songStorage.ts')
      expect(readSongsRaw()).toBe(raw)
      expect(reloaded.getSongs()).toEqual([])
      expect(reloaded.getSongById('a')).toBeUndefined()
      expect(reloaded.getSongLoadStatus()).toBe('corrupted')
      expectFailure(reloaded.toggleFavorite('a'), 'corrupted')
      expectFailure(reloaded.saveSong({ id: 'a', title: '수정한 제목', lyrics: '수정한 가사' }), 'corrupted')
      expectFailure(reloaded.deleteSong('a'), 'corrupted')
      expect(setItem).not.toHaveBeenCalled()
      expect(readSongsRaw()).toBe(raw)
    })
  })
})

describe('saveSong: 신규', () => {
  it('고유 ID를 만들고 같은 현재 시각을 createdAt과 updatedAt에 넣는다', () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
    getSongs()
    vi.setSystemTime(2_000_000)

    const song = expectOk(saveSong({ title: '새 곡', lyrics: '새 가사' }))
    expect(typeof song.id).toBe('string')
    expect(song.id).not.toBe('')
    expect([PAPER_ID, UMBRELLA_ID]).not.toContain(song.id)
    expect(song.createdAt).toBe(2_000_000)
    expect(song.updatedAt).toBe(2_000_000)
    expect(getSongById(song.id)).toStrictEqual(song)
  })

  it('가수 기본값은 "", 즐겨찾기 기본값은 false이고, 주지 않은 번호는 속성이 없다', () => {
    const song = expectOk(saveSong({ title: '새 곡', lyrics: '가사' }))

    expect(song.artist).toBe('')
    expect(song.isFavorite).toBe(false)
    expect('tjNumber' in song).toBe(false)
    expect('kyNumber' in song).toBe(false)
    const stored = readStoredStore().songs.find((item) => item.id === song.id)
    expect(stored).toStrictEqual(song)
  })

  it('입력한 가수·번호·즐겨찾기를 저장한다', () => {
    const song = expectOk(
      saveSong({
        title: '새 곡',
        lyrics: '가사',
        artist: '새 가수',
        tjNumber: '12345',
        kyNumber: '67890',
        isFavorite: true,
      }),
    )
    expect(getSongById(song.id)).toMatchObject({
      artist: '새 가수',
      tjNumber: '12345',
      kyNumber: '67890',
      isFavorite: true,
    })
  })

  it('다른 곡은 그대로 두고 목록 끝에 추가한다', () => {
    const before = getSongs()
    const song = expectOk(saveSong({ title: '새 곡', lyrics: '가사' }))
    expect(getSongs()).toStrictEqual([...before, song])
  })

  it('가사의 들여쓰기·줄바꿈·빈 줄을 원문 그대로 보존하고 제목도 트림하지 않는다', () => {
    const song = expectOk(saveSong({ title: RAW_TITLE, lyrics: RAW_LYRICS }))
    expect(song.lyrics).toBe(RAW_LYRICS)
    expect(song.title).toBe(RAW_TITLE)
    expect(getSongById(song.id)).toMatchObject({ title: RAW_TITLE, lyrics: RAW_LYRICS })
    const stored = readStoredStore().songs.find((item) => item.id === song.id)
    expect(stored?.title).toBe(RAW_TITLE)
    expect(stored?.lyrics).toBe(RAW_LYRICS)
  })

  it('번호 "00123"이 문자열 그대로 왕복한다(수정으로 다시 저장해도 유지)', () => {
    const song = expectOk(
      saveSong({ title: '번호 곡', lyrics: '가사', tjNumber: '00123', kyNumber: '000045' }),
    )
    const stored = getSongById(song.id)
    expect(stored?.tjNumber).toBe('00123')
    expect(stored?.kyNumber).toBe('000045')
    expect(readSongsRaw()).toContain('"tjNumber":"00123"')
    expect(readSongsRaw()).toContain('"kyNumber":"000045"')

    const updated = expectOk(saveSong({ id: song.id, title: '번호 곡', lyrics: '가사 2' }))
    expect(updated.tjNumber).toBe('00123')
    expect(getSongById(song.id)?.kyNumber).toBe('000045')
  })

  it.each<[string, SongInput]>([
    ['빈 제목', { title: '', lyrics: '가사' }],
    ['공백뿐인 제목', { title: '   ', lyrics: '가사' }],
    ['줄바꿈·탭·전각 공백뿐인 제목', { title: '\n\t　', lyrics: '가사' }],
    ['빈 가사', { title: '제목', lyrics: '' }],
    ['공백·빈 줄뿐인 가사', { title: '제목', lyrics: '  \n\n \t\n' }],
    // 화면에 아무것도 보이지 않는 문자(제로폭 공백·한글 채움 문자·소프트 하이픈·방향 표시 등)도 공백으로 본다
    ['제로폭 공백(U+200B)뿐인 제목', { title: '​', lyrics: '가사' }],
    ['한글 채움 문자(U+3164)뿐인 제목', { title: 'ㅤ', lyrics: '가사' }],
    [
      '보이지 않는 문자뿐인 제목(U+115F·U+1160·U+FFA0·U+2060·U+00AD·U+200E·U+FE0F)',
      { title: 'ᅟᅠﾠ⁠­‎️', lyrics: '가사' },
    ],
    ['공백·줄바꿈과 보이지 않는 문자만 섞인 가사', { title: '제목', lyrics: ' ​\nㅤ\t\n﻿　' }],
  ])('%s → invalid-input, 신규·수정 모두 아무것도 저장하지 않는다', (_label, input) => {
    getSongs()
    const before = readSongsRaw()
    const setItem = spyOnSetItem()

    expectFailure(saveSong(input), 'invalid-input')
    expectFailure(saveSong({ ...input, id: PAPER_ID }), 'invalid-input')
    expect(setItem).not.toHaveBeenCalled()
    expect(readSongsRaw()).toBe(before)
  })

  it('보이는 글자가 있으면 보이지 않는 문자가 섞여 있어도 받아들이고 원문 그대로 저장한다', () => {
    const title = '제목​'
    const lyrics = '👨‍👩‍👧 가족 ❤️\nㅤ들여쓰기'

    const song = expectOk(saveSong({ title, lyrics }))
    expect(song.title).toBe(title)
    expect(song.lyrics).toBe(lyrics)
    expect(getSongById(song.id)).toMatchObject({ title, lyrics })
  })

  it('타입이 맞지 않는 입력(런타임 값)은 invalid-input으로 거부한다', () => {
    getSongs()
    const before = readSongsRaw()
    const badInputs: unknown[] = [
      null,
      undefined,
      '문자열',
      [],
      { title: 123, lyrics: '가사' },
      { title: '제목', lyrics: null },
      { title: '제목', lyrics: '가사', artist: null },
      { title: '제목', lyrics: '가사', tjNumber: 123 },
      { title: '제목', lyrics: '가사', kyNumber: false },
      { title: '제목', lyrics: '가사', isFavorite: 'true' },
      { title: '제목', lyrics: '가사', id: 42 },
    ]

    for (const input of badInputs) {
      expectFailure(saveSong(input as SongInput), 'invalid-input')
    }
    expect(readSongsRaw()).toBe(before)
  })

  it('crypto.randomUUID가 있으면 그 값을 ID로 쓴다', () => {
    const randomUUID = vi.fn(() => '11111111-2222-4333-8444-555555555555')
    vi.stubGlobal('crypto', { randomUUID })

    const song = expectOk(saveSong({ title: '새 곡', lyrics: '가사' }))
    expect(song.id).toBe('11111111-2222-4333-8444-555555555555')
    expect(randomUUID).toHaveBeenCalledTimes(1)
  })

  it('생성한 ID가 기존 ID와 겹치면 다시 만든다', () => {
    const before = getSongs()
    const randomUUID = vi
      .fn<() => string>()
      .mockReturnValueOnce(PAPER_ID)
      .mockReturnValueOnce(UMBRELLA_ID)
      .mockReturnValue('fresh-id')
    vi.stubGlobal('crypto', { randomUUID })

    const song = expectOk(saveSong({ title: '새 곡', lyrics: '가사' }))
    expect(song.id).toBe('fresh-id')
    expect(randomUUID).toHaveBeenCalledTimes(3)
    expect(getSongs()).toStrictEqual([...before, song])
  })

  it('randomUUID가 문자열이 아닌 값을 돌려주는 비정상 환경에서도 문자열 ID만 쓴다', () => {
    const randomUUID = vi.fn<() => unknown>().mockReturnValueOnce(undefined).mockReturnValue('valid-id')
    vi.stubGlobal('crypto', { randomUUID })

    expect(expectOk(saveSong({ title: '새 곡', lyrics: '가사' })).id).toBe('valid-id')
    expect(randomUUID).toHaveBeenCalledTimes(2)
  })

  it('난수 ID가 계속 겹치는 비정상 환경에서도 멈추지 않고 고유한 ID를 만든다', () => {
    getSongs()
    vi.stubGlobal('crypto', { randomUUID: () => PAPER_ID })

    const first = expectOk(saveSong({ title: '첫째', lyrics: '가사' }))
    const second = expectOk(saveSong({ title: '둘째', lyrics: '가사' }))
    const ids = getSongs().map((song) => song.id)
    expect(ids).toHaveLength(4)
    expect(new Set(ids).size).toBe(4)
    expect([PAPER_ID, UMBRELLA_ID]).not.toContain(first.id)
    expect(first.id).not.toBe(second.id)
  })

  it('crypto.randomUUID가 없어도(비보안 컨텍스트) 대체 방식으로 고유 ID를 만든다', () => {
    const realCrypto = globalThis.crypto
    getSongs()

    vi.stubGlobal('crypto', { getRandomValues: realCrypto.getRandomValues.bind(realCrypto) })
    const viaRandomValues = Array.from(
      { length: 5 },
      (_, i) => expectOk(saveSong({ title: `곡 ${i}`, lyrics: '가사' })).id,
    )
    vi.stubGlobal('crypto', undefined)
    const viaMathRandom = Array.from(
      { length: 5 },
      (_, i) => expectOk(saveSong({ title: `곡 ${i}`, lyrics: '가사' })).id,
    )

    for (const id of [...viaRandomValues, ...viaMathRandom]) {
      expect(id).toMatch(/^song-[0-9a-z-]+$/)
    }
    const ids = getSongs().map((song) => song.id)
    expect(ids).toHaveLength(12)
    expect(new Set(ids).size).toBe(12)
  })

  it('여러 곡을 연속 저장해도 ID가 모두 다르다', () => {
    const ids = Array.from(
      { length: 30 },
      (_, i) => expectOk(saveSong({ title: `곡 ${i}`, lyrics: '가사' })).id,
    )
    expect(new Set(ids).size).toBe(30)
    expect(getSongs()).toHaveLength(32)
  })
})

describe('saveSong: 수정', () => {
  it('ID·생성 시각을 보존하고 updatedAt을 현재 시각으로 갱신한다', () => {
    vi.useFakeTimers()
    vi.setSystemTime(10_000)
    const created = expectOk(saveSong({ title: '원래 제목', lyrics: '원래 가사' }))
    vi.setSystemTime(25_000)

    const updated = expectOk(saveSong({ id: created.id, title: '바뀐 제목', lyrics: '바뀐 가사' }))
    expect(updated).toStrictEqual({
      ...created,
      title: '바뀐 제목',
      lyrics: '바뀐 가사',
      createdAt: 10_000,
      updatedAt: 25_000,
    })
    expect(getSongById(created.id)).toStrictEqual(updated)
    expect(getSongs()).toHaveLength(3)
  })

  it('입력에서 생략한 선택 필드(가수·번호·즐겨찾기)는 기존 값을 보존한다', () => {
    getSongs()
    expectOk(toggleFavorite(PAPER_ID))
    const kept = { artist: '테스트 가수 A', tjNumber: '00123', kyNumber: '45678', isFavorite: true }

    const omitted = expectOk(saveSong({ id: PAPER_ID, title: '종이달 산책 2', lyrics: '새 가사' }))
    expect(omitted).toMatchObject({ ...kept, title: '종이달 산책 2', lyrics: '새 가사' })

    const explicitUndefined = expectOk(
      saveSong({
        id: PAPER_ID,
        title: '종이달 산책 3',
        lyrics: '새 가사',
        artist: undefined,
        tjNumber: undefined,
        kyNumber: undefined,
        isFavorite: undefined,
      }),
    )
    expect(explicitUndefined).toMatchObject(kept)
    expect(getSongById(PAPER_ID)).toMatchObject(kept)
  })

  it('가수·번호에 빈 문자열을 명시하면 지운다(가수는 "", 번호는 속성 제거)', () => {
    getSongs()
    const updated = expectOk(
      saveSong({
        id: PAPER_ID,
        title: '종이달 산책',
        lyrics: PAPER_LYRICS,
        artist: '',
        tjNumber: '',
        kyNumber: '',
      }),
    )
    expect(updated.artist).toBe('')
    expect('tjNumber' in updated).toBe(false)
    expect('kyNumber' in updated).toBe(false)

    const stored = readStoredStore().songs.find((song) => song.id === PAPER_ID)
    expect(stored?.artist).toBe('')
    expect(Object.keys(stored ?? {})).not.toContain('tjNumber')
    expect(Object.keys(stored ?? {})).not.toContain('kyNumber')
  })

  it('공백뿐인 가수·번호도 빈 값으로 보고 지운다', () => {
    getSongs()
    const updated = expectOk(
      saveSong({ id: UMBRELLA_ID, title: '파란 우산', lyrics: UMBRELLA_LYRICS, artist: '  ', tjNumber: ' ' }),
    )
    expect(updated.artist).toBe('')
    expect('tjNumber' in updated).toBe(false)
  })

  it('보이지 않는 문자뿐인 가수·번호도 빈 값으로 보고 지운다', () => {
    getSongs()
    const updated = expectOk(
      saveSong({
        id: PAPER_ID,
        title: '종이달 산책',
        lyrics: PAPER_LYRICS,
        artist: 'ㅤ',
        tjNumber: '​',
        kyNumber: ' ⁠ ',
      }),
    )
    expect(updated.artist).toBe('')
    expect('tjNumber' in updated).toBe(false)
    expect('kyNumber' in updated).toBe(false)
    expect(getSongById(PAPER_ID)).toStrictEqual(updated)
  })

  it('명시한 가수·번호·즐겨찾기로 바꾼다', () => {
    getSongs()
    const updated = expectOk(
      saveSong({
        id: UMBRELLA_ID,
        title: '파란 우산',
        lyrics: UMBRELLA_LYRICS,
        artist: '다른 가수',
        tjNumber: '00999',
        kyNumber: '01234',
        isFavorite: true,
      }),
    )
    expect(updated).toMatchObject({
      artist: '다른 가수',
      tjNumber: '00999',
      kyNumber: '01234',
      isFavorite: true,
    })
  })

  it('즐겨찾기인 곡을 isFavorite: false로 명시해 수정하면 즐겨찾기가 꺼진다', () => {
    getSongs()
    expect(expectOk(toggleFavorite(PAPER_ID)).isFavorite).toBe(true)

    const updated = expectOk(
      saveSong({ id: PAPER_ID, title: '종이달 산책', lyrics: PAPER_LYRICS, isFavorite: false }),
    )
    expect(updated.isFavorite).toBe(false)
    expect(getSongById(PAPER_ID)?.isFavorite).toBe(false)
    expect(readStoredStore().songs.find((song) => song.id === PAPER_ID)?.isFavorite).toBe(false)
  })

  it('수정해도 제목·가사를 원문 그대로 저장한다(들여쓰기·빈 줄·CRLF·앞뒤 공백 유지)', () => {
    getSongs()
    const updated = expectOk(saveSong({ id: PAPER_ID, title: RAW_TITLE, lyrics: RAW_LYRICS }))

    expect(updated.title).toBe(RAW_TITLE)
    expect(updated.lyrics).toBe(RAW_LYRICS)
    expect(getSongById(PAPER_ID)).toMatchObject({ title: RAW_TITLE, lyrics: RAW_LYRICS })
    const stored = readStoredStore().songs.find((song) => song.id === PAPER_ID)
    expect(stored?.title).toBe(RAW_TITLE)
    expect(stored?.lyrics).toBe(RAW_LYRICS)
  })

  it('없는 ID로 수정하면 not-found이고 새 곡을 만들지 않는다', () => {
    getSongs()
    const before = readSongsRaw()
    const setItem = spyOnSetItem()

    expectFailure(saveSong({ id: '없는-id', title: '제목', lyrics: '가사' }), 'not-found')
    expectFailure(saveSong({ id: '', title: '제목', lyrics: '가사' }), 'not-found')
    expect(setItem).not.toHaveBeenCalled()
    expect(readSongsRaw()).toBe(before)
    expect(getSongs()).toHaveLength(2)
  })

  it('해당 곡만 수정하고 다른 곡과 목록 순서는 그대로 둔다', () => {
    const [paper, umbrella] = getSongs()
    expectOk(saveSong({ id: PAPER_ID, title: '종이달 산책 2', lyrics: '바뀐 가사' }))

    const [paperAfter, umbrellaAfter] = getSongs()
    expect(paperAfter.id).toBe(paper.id)
    expect(paperAfter.title).toBe('종이달 산책 2')
    expect(umbrellaAfter).toStrictEqual(umbrella)
  })
})

describe('deleteSong', () => {
  it('해당 ID만 삭제하고 다른 곡은 보존한다', () => {
    const [paper] = getSongs()
    expect(deleteSong(UMBRELLA_ID)).toStrictEqual({ ok: true, value: undefined })

    expect(getSongs()).toStrictEqual([paper])
    expect(getSongById(UMBRELLA_ID)).toBeUndefined()
  })

  it('없는 ID는 예외 없이 not-found를 반환하고 다른 곡을 바꾸지 않는다', () => {
    getSongs()
    const before = readSongsRaw()
    const setItem = spyOnSetItem()

    expectFailure(deleteSong('없는-id'), 'not-found')
    expect(setItem).not.toHaveBeenCalled()
    expect(readSongsRaw()).toBe(before)
  })

  it('마지막 곡까지 지우면 { initialized: true, songs: [] }가 남고 새로고침 뒤에도 0곡이다', async () => {
    getSongs()
    expectOk(deleteSong(PAPER_ID))
    expectOk(deleteSong(UMBRELLA_ID))
    expect(readStoredStore()).toStrictEqual({ initialized: true, songs: [] })

    vi.resetModules()
    const reloaded = await import('../src/storage/songStorage.ts')
    const setItem = spyOnSetItem()
    expect(reloaded.getSongs()).toEqual([])
    expect(reloaded.getSongLoadStatus()).toBe('ok')
    expect(setItem).not.toHaveBeenCalled()
  })
})

describe('toggleFavorite', () => {
  it('즐겨찾기를 반전하고 updatedAt을 갱신한다(다른 필드·다른 곡은 그대로)', () => {
    vi.useFakeTimers()
    vi.setSystemTime(5_000)
    const [paper, umbrella] = getSongs()

    vi.setSystemTime(9_000)
    const on = expectOk(toggleFavorite(PAPER_ID))
    expect(on).toStrictEqual({ ...paper, isFavorite: true, updatedAt: 9_000 })
    expect(getSongById(PAPER_ID)).toStrictEqual(on)

    vi.setSystemTime(12_000)
    const off = expectOk(toggleFavorite(PAPER_ID))
    expect(off).toStrictEqual({ ...paper, isFavorite: false, updatedAt: 12_000 })
    expect(off.createdAt).toBe(5_000)
    expect(getSongById(UMBRELLA_ID)).toStrictEqual(umbrella)
  })

  it('없는 ID는 예외 없이 not-found를 반환하고 아무것도 바꾸지 않는다', () => {
    getSongs()
    const before = readSongsRaw()
    const setItem = spyOnSetItem()

    expectFailure(toggleFavorite('없는-id'), 'not-found')
    expect(setItem).not.toHaveBeenCalled()
    expect(readSongsRaw()).toBe(before)
  })
})

describe('updatedAt 갱신 경계: 같은 밀리초·기기 시계 역행', () => {
  it('시계가 같은 밀리초에 멈춰 있어도 즐겨찾기 변경·수정마다 updatedAt이 커진다', () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000)
    const [paper] = getSongs()
    expect(paper.updatedAt).toBe(1_000)

    const on = expectOk(toggleFavorite(PAPER_ID))
    expect(on.updatedAt).toBeGreaterThan(paper.updatedAt)
    const off = expectOk(toggleFavorite(PAPER_ID))
    expect(off.updatedAt).toBeGreaterThan(on.updatedAt)
    const edited = expectOk(saveSong({ id: PAPER_ID, title: '종이달 산책 2', lyrics: '새 가사' }))
    expect(edited.updatedAt).toBeGreaterThan(off.updatedAt)
    expect(edited.createdAt).toBe(1_000)
    expect(getSongById(PAPER_ID)).toStrictEqual(edited)
  })

  it('신규 곡은 같은 시각을 createdAt·updatedAt에 넣고, 같은 밀리초에 바로 수정해도 updatedAt이 커진다', () => {
    vi.useFakeTimers()
    vi.setSystemTime(2_000)
    const created = expectOk(saveSong({ title: '새 곡', lyrics: '가사' }))
    expect(created.createdAt).toBe(2_000)
    expect(created.updatedAt).toBe(2_000)

    const edited = expectOk(saveSong({ id: created.id, title: '새 곡 2', lyrics: '가사' }))
    expect(edited.updatedAt).toBeGreaterThan(created.updatedAt)
    expect(edited.createdAt).toBe(2_000)
    expect(getSongById(created.id)).toStrictEqual(edited)
  })

  it('기기 시계가 뒤로 가도 updatedAt은 이전 값보다 크고 createdAt보다 작아지지 않는다', () => {
    vi.useFakeTimers()
    vi.setSystemTime(10_000)
    getSongs()
    vi.setSystemTime(20_000)
    const forward = expectOk(toggleFavorite(PAPER_ID))
    expect(forward.updatedAt).toBe(20_000)

    // 생성 시각(10_000)보다도 이전으로 되돌린다
    vi.setSystemTime(5_000)
    const toggled = expectOk(toggleFavorite(PAPER_ID))
    expect(toggled.updatedAt).toBeGreaterThan(forward.updatedAt)
    expect(toggled.updatedAt).toBeGreaterThanOrEqual(toggled.createdAt)
    const edited = expectOk(saveSong({ id: PAPER_ID, title: '종이달 산책', lyrics: '새 가사' }))
    expect(edited.updatedAt).toBeGreaterThan(toggled.updatedAt)
    expect(edited.createdAt).toBe(10_000)
    expect(getSongById(PAPER_ID)).toStrictEqual(edited)

    // 시계가 다시 앞서면 현재 시각을 그대로 쓴다
    vi.setSystemTime(30_000)
    expect(expectOk(toggleFavorite(PAPER_ID)).updatedAt).toBe(30_000)
  })

  it('저장값의 updatedAt이 createdAt보다 작아도 변경 뒤에는 createdAt 이상이 된다', () => {
    putSongs([makeSong({ id: 'a', createdAt: 50_000, updatedAt: 40_000 })])
    vi.useFakeTimers()
    vi.setSystemTime(30_000)

    const toggled = expectOk(toggleFavorite('a'))
    expect(toggled.updatedAt).toBeGreaterThanOrEqual(50_000)
    const edited = expectOk(saveSong({ id: 'a', title: '수정', lyrics: '가사' }))
    expect(edited.updatedAt).toBeGreaterThan(toggled.updatedAt)
    expect(edited.createdAt).toBe(50_000)
  })
})

describe('쓰기 실패(저장 공간 부족 등): 이전 저장값 보존', () => {
  it.each<[string, () => StorageResult<unknown>]>([
    ['신규 저장', () => saveSong({ title: '새 곡', lyrics: '가사' })],
    ['수정', () => saveSong({ id: PAPER_ID, title: '바뀐 제목', lyrics: '바뀐 가사' })],
    ['삭제', () => deleteSong(UMBRELLA_ID)],
    ['즐겨찾기 변경', () => toggleFavorite(PAPER_ID)],
  ])('%s의 setItem이 QuotaExceededError를 던지면 write-failed를 반환한다', (_label, write) => {
    const before = getSongs()
    const raw = readSongsRaw()
    failSetItem()

    expectFailure(write(), 'write-failed')
    expect(readSongsRaw()).toBe(raw)
    expect(getSongs()).toStrictEqual(before)
  })

  it('실제 용량 초과(jsdom 5MB 제한)에서도 write-failed를 반환하고 이전 값을 보존한다', () => {
    getSongs()
    const raw = readSongsRaw()

    expectFailure(saveSong({ title: '아주 긴 곡', lyrics: '가'.repeat(5_000_001) }), 'write-failed')
    expect(readSongsRaw()).toBe(raw)
    expect(getSongs()).toHaveLength(2)
  })
})

describe('반환값은 복사본', () => {
  it('getSongs·getSongById 결과를 바꿔도 저장값은 그대로다', () => {
    const songs = getSongs()
    songs[0].title = '바뀐 제목'
    songs.pop()
    const umbrella = getSongById(UMBRELLA_ID)
    if (umbrella) umbrella.isFavorite = true

    expect(getSongs().map((song) => song.title)).toEqual(['종이달 산책', '파란 우산'])
    expect(getSongById(UMBRELLA_ID)?.isFavorite).toBe(false)
  })

  it('saveSong·toggleFavorite 결과와 입력 객체를 바꿔도 저장값은 그대로다', () => {
    const input = { title: '새 곡', lyrics: '가사', artist: '가수' }
    const saved = expectOk(saveSong(input))
    input.title = '입력 변경'
    saved.lyrics = '결과 변경'
    const toggled = expectOk(toggleFavorite(saved.id))
    toggled.title = '토글 결과 변경'

    expect(getSongById(saved.id)).toMatchObject({
      title: '새 곡',
      lyrics: '가사',
      artist: '가수',
      isFavorite: true,
    })
  })

  it('getSettings·saveSettings 결과를 바꿔도 저장값과 기본값은 그대로다', () => {
    const defaults = getSettings()
    defaults.fontSize = 99
    expect(getSettings()).toStrictEqual(DEFAULTS)
    expect(DEFAULT_SETTINGS).toStrictEqual(DEFAULTS)

    const saved = expectOk(saveSettings({ fontSize: 30 }))
    saved.fontSize = 10
    expect(getSettings().fontSize).toBe(30)
  })

  it.each<[string, () => void]>([
    ['설정 JSON 손상', () => localStorage.setItem(SETTINGS_KEY, '{broken')],
    [
      '설정 키 읽기 예외',
      () => {
        const realGetItem = Storage.prototype.getItem
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation((key: string) => {
          if (key === SETTINGS_KEY) throw new DOMException('설정 읽기 실패', 'SecurityError')
          return realGetItem.call(localStorage, key)
        })
      },
    ],
    [
      'window.localStorage getter 예외',
      () =>
        replaceLocalStorageGetter(() => {
          throw new DOMException('저장소 접근이 차단됐어요', 'SecurityError')
        }),
    ],
  ])('기본값을 돌려줄 때(%s)도 매번 새 객체라 바꿔도 예외가 없고 기본값은 그대로다', (_label, arrange) => {
    arrange()
    const settings = getSettings()
    expect(settings).toStrictEqual(DEFAULTS)
    expect(() => {
      settings.fontSize = 30
      settings.showOriginal = false
    }).not.toThrow()

    expect(getSettings()).toStrictEqual(DEFAULTS)
    expect(DEFAULT_SETTINGS).toStrictEqual(DEFAULTS)
  })
})

describe('getSettings', () => {
  it('저장값이 없으면 기본값 { fontSize: 22, showOriginal: true, autoStyleLyrics: true }이고 기록하지 않는다', () => {
    const setItem = spyOnSetItem()
    expect(getSettings()).toStrictEqual(DEFAULTS)
    expect(setItem).not.toHaveBeenCalled()
  })

  it.each([
    [10, 16],
    [-5, 16],
    [15.5, 16],
    [16, 16],
    [24, 24],
    [36, 36],
    [36.5, 36],
    [50, 36],
  ])('유한한 글자 크기 %s → %s (16~36 범위로 제한)', (stored, expected) => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...DEFAULTS, fontSize: stored }))
    expect(getSettings().fontSize).toBe(expected)
  })

  it.each([
    ['null(NaN을 직렬화한 값)', '{"fontSize":null}'],
    ['문자열 "24"', '{"fontSize":"24"}'],
    ['Infinity(1e999)', '{"fontSize":1e999}'],
    ['-Infinity(-1e999)', '{"fontSize":-1e999}'],
    ['불리언', '{"fontSize":true}'],
    ['누락', '{"showOriginal":false}'],
  ])('글자 크기가 %s이면 기본값 22', (_label, raw) => {
    localStorage.setItem(SETTINGS_KEY, raw)
    expect(getSettings().fontSize).toBe(22)
  })

  it('명시적으로 저장한 false를 유지한다', () => {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ fontSize: 22, showOriginal: false, autoStyleLyrics: false }),
    )
    expect(getSettings()).toStrictEqual({ fontSize: 22, showOriginal: false, autoStyleLyrics: false })
  })

  it('잘못된 필드만 필드별 기본값을 쓰고 올바른 필드는 유지한다', () => {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ fontSize: 30, showOriginal: 'false', autoStyleLyrics: 0 }),
    )
    expect(getSettings()).toStrictEqual({ fontSize: 30, showOriginal: true, autoStyleLyrics: true })

    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ fontSize: 'big', showOriginal: false, autoStyleLyrics: null }),
    )
    expect(getSettings()).toStrictEqual({ fontSize: 22, showOriginal: false, autoStyleLyrics: true })
  })

  it.each([
    ['깨진 JSON', '{"fontSize":'],
    ['배열', '[30, false]'],
    ['null', 'null'],
    ['숫자', '30'],
    ['문자열', '"big"'],
  ])('설정 값이 손상돼도(%s) 예외 없이 기본값이고 곡 목록 읽기에는 영향이 없다', (_label, raw) => {
    localStorage.setItem(SETTINGS_KEY, raw)

    expect(getSettings()).toStrictEqual(DEFAULTS)
    expect(getSongs().map((song) => song.id)).toEqual([PAPER_ID, UMBRELLA_ID])
    expect(getSongLoadStatus()).toBe('ok')
    // 읽기만으로는 설정 원문을 바꾸지 않는다
    expect(localStorage.getItem(SETTINGS_KEY)).toBe(raw)
  })

  it('설정 키를 읽다 예외가 나도 기본값이고 곡 목록은 읽힌다', () => {
    putSongs([makeSong({ id: 'a' })])
    const realGetItem = Storage.prototype.getItem
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation((key: string) => {
      if (key === SETTINGS_KEY) throw new DOMException('설정 읽기 실패', 'SecurityError')
      return realGetItem.call(localStorage, key)
    })

    expect(getSettings()).toStrictEqual(DEFAULTS)
    expect(getSongs().map((song) => song.id)).toEqual(['a'])
    expect(getSongLoadStatus()).toBe('ok')
    // 현재 설정을 읽지 못하면 기본값+patch로 덮어쓰지 않는다
    expectFailure(saveSettings({ fontSize: 30 }), 'unavailable')
  })
})

describe('saveSettings', () => {
  it('일부 설정만 받아도 나머지 값을 보존한다', () => {
    expectOk(saveSettings({ showOriginal: false }))
    expectOk(saveSettings({ fontSize: 30 }))
    expect(getSettings()).toStrictEqual({ fontSize: 30, showOriginal: false, autoStyleLyrics: true })
    expect(readStoredSettings()).toStrictEqual({ fontSize: 30, showOriginal: false, autoStyleLyrics: true })

    const result = expectOk(saveSettings({ autoStyleLyrics: false }))
    expect(result).toStrictEqual({ fontSize: 30, showOriginal: false, autoStyleLyrics: false })
    expect(getSettings()).toStrictEqual(result)
  })

  it('patch에서 undefined인 필드는 바꾸지 않은 것으로 보고 기존 값을 보존한다', () => {
    expectOk(saveSettings({ fontSize: 28, showOriginal: false }))
    const result = expectOk(
      saveSettings({ fontSize: undefined, showOriginal: undefined, autoStyleLyrics: false }),
    )
    expect(result).toStrictEqual({ fontSize: 28, showOriginal: false, autoStyleLyrics: false })
  })

  it.each([
    [100, 36],
    [3, 16],
    [Number.NaN, 22],
    [Number.POSITIVE_INFINITY, 22],
    [Number.NEGATIVE_INFINITY, 22],
  ])('글자 크기 %s → %s로 정규화해 저장한다(읽기와 같은 규칙)', (fontSize, expected) => {
    expectOk(saveSettings({ fontSize: 30 }))

    expect(expectOk(saveSettings({ fontSize })).fontSize).toBe(expected)
    expect(readStoredSettings()).toMatchObject({ fontSize: expected })
    expect(getSettings().fontSize).toBe(expected)
  })

  it('잘못된 타입의 값은 필드 기본값으로 정규화해 저장한다', () => {
    expectOk(saveSettings({ fontSize: 30, showOriginal: false, autoStyleLyrics: false }))
    const patch = { fontSize: '40', showOriginal: 'no' } as unknown as Partial<AppSettings>

    expect(expectOk(saveSettings(patch))).toStrictEqual({
      fontSize: 22,
      showOriginal: true,
      autoStyleLyrics: false,
    })
  })

  it('명시적 false 저장이 다시 읽어도 유지된다', () => {
    expectOk(saveSettings({ showOriginal: false, autoStyleLyrics: false }))
    expect(readStoredSettings()).toStrictEqual({ fontSize: 22, showOriginal: false, autoStyleLyrics: false })
    expect(getSettings()).toStrictEqual({ fontSize: 22, showOriginal: false, autoStyleLyrics: false })
  })

  it('손상된 설정 위에 저장하면 정규화된 값으로 새로 기록한다', () => {
    localStorage.setItem(SETTINGS_KEY, '{broken')
    expectOk(saveSettings({ showOriginal: false }))
    expect(readStoredSettings()).toStrictEqual({ fontSize: 22, showOriginal: false, autoStyleLyrics: true })
  })

  it('쓰기에 실패하면 write-failed를 반환하고 이전 설정을 보존한다', () => {
    expectOk(saveSettings({ fontSize: 30, showOriginal: false }))
    const raw = localStorage.getItem(SETTINGS_KEY)
    failSetItem()

    expectFailure(saveSettings({ fontSize: 18 }), 'write-failed')
    expect(localStorage.getItem(SETTINGS_KEY)).toBe(raw)
    expect(getSettings()).toStrictEqual({ fontSize: 30, showOriginal: false, autoStyleLyrics: true })
  })

  it('객체가 아닌 patch는 invalid-input으로 거부한다', () => {
    expectFailure(saveSettings(null as unknown as Partial<AppSettings>), 'invalid-input')
    expect(localStorage.getItem(SETTINGS_KEY)).toBeNull()
  })

  it('설정 저장은 곡 데이터를 건드리지 않는다', () => {
    getSongs()
    const raw = readSongsRaw()
    expectOk(saveSettings({ fontSize: 26 }))
    expect(readSongsRaw()).toBe(raw)
  })
})

describe('이전 보기 설정과 화면 유지', () => {
  const legacy = { fontSize: 28, showOriginal: false, autoStyleLyrics: false }

  it('세 필드로 저장된 설정을 읽을 때 쓰지 않고, 화면 유지 선택 후 기존 설정을 보존한다', () => {
    const raw = JSON.stringify(legacy)
    localStorage.setItem(SETTINGS_KEY, raw)
    const write = spyOnSetItem()
    expect(getSettings()).toStrictEqual(legacy)
    expect(localStorage.getItem(SETTINGS_KEY)).toBe(raw)
    expect(write).not.toHaveBeenCalled()
    expect(expectOk(saveSettings({ keepScreenOn: false }))).toStrictEqual({ ...legacy, keepScreenOn: false })
    expectOk(saveSettings({ fontSize: 24, keepScreenOn: undefined }))
    expect(getSettings()).toStrictEqual({ ...legacy, fontSize: 24, keepScreenOn: false })
    expect(readStoredSettings()).toStrictEqual(getSettings())
  })

  it.each([null, 'false', 0])('잘못된 화면 유지 값 %j만 무시해 기본 동작을 쓴다', (keepScreenOn) => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...legacy, keepScreenOn }))
    expect(getSettings()).toStrictEqual(legacy)
  })
})
