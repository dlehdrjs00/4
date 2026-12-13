import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Song, StorageResult } from '../src/types/song.ts'
import {
  createBackup, previewBackup, restoreBackup, getSongs, getSettings,
  saveSong, deleteSong, toggleFavorite,
  SONGS_STORAGE_KEY as SONGS, SETTINGS_STORAGE_KEY as SETTINGS,
} from '../src/storage/songStorage.ts'

const current: Song = {
  id: 'local / #別🌙', title: '  제목  ', artist: '가수', tjNumber: '00123', kyNumber: '00001',
  lyrics: '  始まり\r\n\t하지마리\r\n\r\n[후렴]\n"별" & <빛> 💡 \n',
  isFavorite: true, createdAt: 1, updatedAt: 123,
}
const added: Song = {
  id: 'new', title: '추가 곡', artist: '', lyrics: '歌\n우타',
  isFavorite: false, createdAt: 100, updatedAt: 100,
}
const legacy = { fontSize: 29.5, showOriginal: false, autoStyleLyrics: true }
const preferences = { fontSize: 36, showOriginal: true, autoStyleLyrics: false, keepScreenOn: false }
const exportedAt = '2026-12-13T06:00:00.000Z'
const file = { version: 1, exportedAt, songs: [added], settings: legacy }
const json = JSON.stringify(file)
const broken = '{잘린 원문'
const blankSong = JSON.stringify({ initialized: true, songs: [current, { ...added, lyrics: ' ' }] })

function store(songs: Song[]) {
  localStorage.setItem(SONGS, JSON.stringify({ initialized: true, songs }, null, 2))
}

function ok<T>(result: StorageResult<T>) {
  if (!result.ok) throw new Error(result.message)
  return result.value
}

function rejected(result: StorageResult<unknown>) {
  expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/\S/) })
}

// 원문 비교만으로는 같은 값을 다시 쓰거나 지웠다 복구한 경우를 잡지 못한다.
function expectNoChanges() {
  const snapshot = { ...localStorage }
  const write = vi.spyOn(Storage.prototype, 'setItem')
  const remove = vi.spyOn(Storage.prototype, 'removeItem')
  const clear = vi.spyOn(Storage.prototype, 'clear')
  return () => {
    expect(write).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
    expect(clear).not.toHaveBeenCalled()
    expect({ ...localStorage }).toStrictEqual(snapshot)
  }
}

beforeEach(() => {
  store([current])
  localStorage.setItem(SETTINGS, JSON.stringify(preferences, null, 2))
  localStorage.setItem('unrelated', '이 값은 내보내거나 변경하지 않는다')
})
afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('JSON 백업과 미리보기', () => {
  it('UTC 시각과 저장된 모든 곡·설정만 담고, 직렬화와 전체 교체를 거쳐도 원문과 메타데이터가 같다', () => {
    const verify = expectNoChanges()
    const start = Date.now()
    const data = ok(createBackup())
    const date = new Date(data.exportedAt)
    expect(date.getTime()).toBeGreaterThanOrEqual(start)
    expect(date.getTime()).toBeLessThanOrEqual(Date.now())
    expect(data).toStrictEqual({ version: 1, exportedAt: date.toISOString(), songs: [current], settings: preferences })
    verify()
    store([added])
    localStorage.setItem(SETTINGS, JSON.stringify(legacy))
    const preview = ok(previewBackup(JSON.stringify(data)))
    expect(ok(restoreBackup(preview, 'replace'))).toStrictEqual([current])
    expect(getSongs()).toStrictEqual([current])
    expect(getSettings()).toStrictEqual(preferences)
    expect(localStorage.getItem('unrelated')).toBe('이 값은 내보내거나 변경하지 않는다')
  })

  it('초기화한 0곡과 설정 키 누락은 빈 목록과 기본 설정으로 백업한다', () => {
    store([])
    localStorage.removeItem(SETTINGS)
    const verify = expectNoChanges()
    const data = ok(createBackup())
    expect(data.songs).toStrictEqual([])
    expect(data.settings).toStrictEqual({ fontSize: 22, showOriginal: true, autoStyleLyrics: true })
    expect(ok(previewBackup(JSON.stringify(data)))).toMatchObject({ currentCount: 0, incomingCount: 0, newCount: 0 })
    verify()
  })

  it('파일 전체가 유효한 경우만 받아들이며 미리보기는 쓰지 않는다', () => {
    const verify = expectNoChanges()
    expect(ok(previewBackup(json))).toMatchObject({ exportedAt, currentCount: 1, incomingCount: 1, newCount: 1, updateCount: 0, corrupted: false })
    verify()
  })

  it.each([
    ['깨진 JSON', '{'],
    ['null', 'null'],
    ['최상위 배열', '[]'],
    ['다른 버전', JSON.stringify({ ...file, version: 2 })],
    ['문자열 버전', JSON.stringify({ ...file, version: '1' })],
    ['시각 누락', JSON.stringify({ ...file, exportedAt: undefined })],
    ['잘못된 시각', JSON.stringify({ ...file, exportedAt: '어제' })],
    ['존재하지 않는 날짜', JSON.stringify({ ...file, exportedAt: '2026-02-29T06:00:00.000Z' })],
    ['곡 배열 아님', JSON.stringify({ ...file, songs: {} })],
    ['ID 중복', JSON.stringify({ ...file, songs: [added, { ...added, title: '다른 곡' }] })],
    ['설정 누락', JSON.stringify({ ...file, settings: undefined })],
    ['설정 객체 아님', JSON.stringify({ ...file, settings: [] })],
  ])('%s 파일을 거부한다', (_, input) => {
    const verify = expectNoChanges()
    rejected(previewBackup(input))
    verify()
  })

  it('곡 배열 누락은 파일의 어느 부분을 확인해야 하는지 알린다', () => {
    const verify = expectNoChanges()
    const result = previewBackup(JSON.stringify({ ...file, songs: undefined }))
    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/곡 목록|곡 배열|songs/) })
    verify()
  })

  it.each([
    { field: 'id', value: '', hint: /id|식별자/i },
    { field: 'title', value: '  ', hint: /제목|title/ },
    { field: 'lyrics', value: undefined, hint: /가사|lyrics/ },
  ])('잘못된 $field 값의 위치와 항목을 함께 알린다', ({ field, value, hint }) => {
    const verify = expectNoChanges()
    const songs = [added, { ...current, [field]: value }]
    const result = previewBackup(JSON.stringify({ ...file, songs }))
    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/2|두 번째|songs\[1\]/) })
    expect(result).toMatchObject({ message: expect.stringMatching(hint) })
    verify()
  })

  it.each([
    { id: '' }, { id: ' \u200b' }, { id: '\ud800' }, { id: 123 },
    { title: '\t\u3000' }, { title: 123 }, { lyrics: '\n\u3164\u200b' }, { lyrics: undefined },
    { artist: null }, { tjNumber: 1 }, { kyNumber: false }, { isFavorite: 'true' },
    { createdAt: null }, { updatedAt: '1' }, { createdAt: -1 }, { createdAt: 1.5 },
    { updatedAt: 0 }, { updatedAt: 8_640_000_000_000_001 },
  ])('정상 곡 뒤에 잘못된 곡(%j)이 있으면 전체를 거부한다', (patch) => {
    const verify = expectNoChanges()
    const songs = [added, { ...current, ...patch }]
    rejected(previewBackup(JSON.stringify({ ...file, songs })))
    verify()
  })

  it.each([
    { fontSize: 15 }, { fontSize: 37 }, { fontSize: '22' }, { fontSize: undefined },
    { showOriginal: null }, { autoStyleLyrics: 0 }, { keepScreenOn: 'false' },
  ])('파일의 잘못된 설정(%j)을 기본값으로 바꿔 적용하지 않는다', (patch) => {
    const verify = expectNoChanges()
    rejected(previewBackup(JSON.stringify({ ...file, settings: { ...legacy, ...patch } })))
    verify()
  })
})

describe('가져오기 적용', () => {
  it('병합은 같은 ID를 백업 곡으로 교체하고 새 ID만 뒤에 추가한다. 다시 병합해도 중복되지 않는다', () => {
    const localOnly = { ...added, id: '기기에만 있는 곡' }
    store([current, localOnly])
    // 같은 제목의 새 곡을 먼저 놓고, 기존 ID를 가진 더 오래된 백업을 두 번째에 둔다.
    const first = { ...added, title: current.title }
    const replacement = { ...added, id: current.id, createdAt: 0, updatedAt: 1 }
    const last = { ...added, id: '끝' }
    const text = JSON.stringify({ ...file, songs: [first, replacement, last] })
    const settings = localStorage.getItem(SETTINGS)
    const preview = ok(previewBackup(text))
    expect(preview).toMatchObject({ currentCount: 2, incomingCount: 3, newCount: 2, updateCount: 1 })
    const write = vi.spyOn(Storage.prototype, 'setItem')
    const expected = [replacement, localOnly, first, last]
    expect(ok(restoreBackup(preview, 'merge'))).toStrictEqual(expected)
    expect(write.mock.calls.map(([key]) => key)).toStrictEqual([SONGS])
    expect(getSongs()).toStrictEqual(expected)
    const again = ok(previewBackup(text))
    expect(again).toMatchObject({ currentCount: 4, incomingCount: 3, newCount: 0, updateCount: 3 })
    expect(ok(restoreBackup(again, 'merge'))).toStrictEqual(expected)
    expect(getSongs()).toStrictEqual(expected)
    expect(localStorage.getItem(SETTINGS)).toBe(settings)
  })

  it('새 ID가 없어도 같은 ID의 변경된 곡만 교체한다', () => {
    const incoming = { ...current, lyrics: '새 가사', isFavorite: false }
    const preview = ok(previewBackup(JSON.stringify({ ...file, songs: [incoming] })))
    expect(preview).toMatchObject({ newCount: 0, updateCount: 1 })
    expect(ok(restoreBackup(preview, 'merge'))).toStrictEqual([incoming])
    expect(getSongs()).toStrictEqual([incoming])
    expect(getSettings()).toStrictEqual(preferences)
  })

  it('0곡 병합은 기존 곡과 설정에 전혀 쓰지 않는다', () => {
    const verify = expectNoChanges()
    const preview = ok(previewBackup(JSON.stringify({ ...file, songs: [] })))
    expect(preview).toMatchObject({ newCount: 0, updateCount: 0 })
    expect(ok(restoreBackup(preview, 'merge'))).toStrictEqual([current])
    verify()
  })

  it('전체 교체 시 0곡도 초기화 완료로 저장하고, 화면 유지 필드가 없는 이전 설정을 복원한다', () => {
    const preview = ok(previewBackup(JSON.stringify({ ...file, songs: [] })))
    expect(ok(restoreBackup(preview, 'replace'))).toStrictEqual([])
    expect(JSON.parse(localStorage.getItem(SONGS)!)).toStrictEqual({ initialized: true, songs: [] })
    expect(getSongs()).toStrictEqual([])
    expect(getSettings()).toStrictEqual(legacy)
  })

  it.each(['곡', '설정'])('미리보기 뒤 다른 탭에서 %s을 바꾸면 교체를 거부한다', (changed) => {
    const preview = ok(previewBackup(json))
    if (changed === '곡') store([{ ...current, title: '다른 탭에서 수정' }])
    else localStorage.setItem(SETTINGS, JSON.stringify({ ...preferences, fontSize: 18 }))
    const verify = expectNoChanges()
    rejected(restoreBackup(preview, 'replace'))
    verify()
  })
})

describe('읽기·쓰기 실패 시 원본 보존', () => {
  it('곡 키가 사라진 경우 샘플 주입·빈 백업·미리보기·강제 복원을 모두 막는다', () => {
    const preview = ok(previewBackup(json))
    localStorage.removeItem(SONGS)
    const verify = expectNoChanges()
    rejected(createBackup())
    rejected(previewBackup(json))
    rejected(restoreBackup(preview, 'merge'))
    rejected(restoreBackup(preview, 'replace', true))
    verify()
  })

  it.each([
    { label: '잘린 JSON', raw: broken },
    { label: '공백 가사', raw: blankSong },
  ])(
    '손상 목록($label)은 일반 쓰기와 병합을 막고 승인한 전체 교체만 허용한다',
    ({ raw }) => {
      localStorage.setItem(SONGS, raw)
      const verify = expectNoChanges()
      rejected(createBackup())
      rejected(previewBackup('{'))
      rejected(previewBackup(JSON.stringify({ ...file, songs: [{ ...added, title: '' }] })))
      const preview = ok(previewBackup(json))
      expect(preview).toMatchObject({ corrupted: true, currentCount: 0, incomingCount: 1 })
      rejected(saveSong({ title: '신규', lyrics: '가사' }))
      rejected(saveSong({ ...current, title: '수정' }))
      rejected(deleteSong(current.id))
      rejected(toggleFavorite(current.id))
      rejected(restoreBackup(preview, 'merge'))
      rejected(restoreBackup(preview, 'merge', true))
      rejected(restoreBackup(preview, 'replace'))
      rejected(restoreBackup(preview, 'replace', false))
      rejected(restoreBackup({ ...preview, source: '{' }, 'replace', true))
      verify()
      expect(ok(restoreBackup(preview, 'replace', true))).toStrictEqual([added])
      expect(getSongs()).toStrictEqual([added])
      expect(getSettings()).toStrictEqual(legacy)
    },
  )

  it.each([
    { from: '정상', to: '손상', corrupted: false, next: broken },
    { from: '손상', to: '다른 손상', corrupted: true, next: blankSong },
    { from: '손상', to: '정상', corrupted: true, next: JSON.stringify({ initialized: true, songs: [current] }) },
  ])('미리보기 이후 $from → $to 변경 시 손상 복구를 승인해도 덮어쓰지 않는다', ({ corrupted, next }) => {
    if (corrupted) localStorage.setItem(SONGS, broken)
    const preview = ok(previewBackup(json))
    localStorage.setItem(SONGS, next)
    const verify = expectNoChanges()
    rejected(restoreBackup(preview, 'replace', true))
    verify()
  })

  it.each(['{', 'null', JSON.stringify({ ...preferences, keepScreenOn: 1 })])(
    '현재 설정이 손상되면(%s) 기본 설정을 백업하거나 덮어쓰지 않는다',
    (raw) => {
      const preview = ok(previewBackup(json))
      localStorage.setItem(SETTINGS, raw)
      const verify = expectNoChanges()
      rejected(createBackup())
      rejected(previewBackup(json))
      rejected(restoreBackup(preview, 'replace'))
      verify()
    },
  )

  it.each([
    { blocked: SONGS, corrupted: false },
    { blocked: SETTINGS, corrupted: false },
    { blocked: SONGS, corrupted: true },
    { blocked: SETTINGS, corrupted: true },
  ])('한 번의 읽기 예외(%j)도 무시하지 않는다', ({ blocked, corrupted }) => {
    if (corrupted) localStorage.setItem(SONGS, broken)
    const preview = ok(previewBackup(json))
    const verify = expectNoChanges()
    let failOnce = true
    const read = Storage.prototype.getItem
    const mock = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key) {
      if (key === blocked && failOnce) {
        failOnce = false
        throw new DOMException('일시적 읽기 실패', 'SecurityError')
      }
      return read.call(this, key)
    })
    // 실패 직후 재시도하면 성공하는 환경에서도 첫 실패를 빈 결과로 처리하지 않는다.
    rejected(createBackup())
    failOnce = true
    rejected(previewBackup(json))
    failOnce = true
    rejected(restoreBackup(preview, 'replace', true))
    mock.mockRestore()
    verify()
    expect(ok(previewBackup(json)).corrupted).toBe(corrupted)
  })

  it.each([
    { key: SETTINGS, absent: false, corrupted: false },
    { key: SONGS, absent: false, corrupted: false },
    { key: SONGS, absent: true, corrupted: false },
    { key: SETTINGS, absent: false, corrupted: true },
    { key: SONGS, absent: false, corrupted: true },
    { key: SONGS, absent: true, corrupted: true },
  ])('전체 교체 중 쓰기 실패(%j) 시 설정 키의 원문 또는 부재까지 복구한다', ({ key, absent, corrupted }) => {
    if (corrupted) localStorage.setItem(SONGS, broken)
    if (absent) localStorage.removeItem(SETTINGS)
    const before = { ...localStorage }
    const preview = ok(previewBackup(json))
    const save = Storage.prototype.setItem
    const writes = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, name, value) {
      if (name === key) throw new DOMException('용량 부족', 'QuotaExceededError')
      save.call(this, name, value)
    })
    rejected(restoreBackup(preview, 'replace', corrupted))
    expect(writes.mock.calls[0][0]).toBe(SETTINGS)
    if (key === SETTINGS) expect(writes).toHaveBeenCalledTimes(1)
    else expect(writes.mock.calls[1][0]).toBe(SONGS)
    expect({ ...localStorage }).toStrictEqual(before)
    writes.mockRestore()
    expect(ok(restoreBackup(ok(previewBackup(json)), 'replace', corrupted))).toStrictEqual([added])
  })

  it.each([
    { label: '설정 복구도 실패', concurrent: false },
    { label: '복구 전 다른 탭이 설정을 변경', concurrent: true },
  ])(
    '곡 쓰기 실패 후 $label 시 원본 곡과 마지막 설정을 보존하고 별도로 알린다',
    ({ concurrent }) => {
      localStorage.setItem(SONGS, broken)
      const preview = ok(previewBackup(json))
      const original = localStorage.getItem(SONGS)
      const other = { ...preferences, fontSize: 16 }
      const save = Storage.prototype.setItem
      let songFailed = false
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
        if (key === SONGS) {
          songFailed = true
          if (concurrent) save.call(this, SETTINGS, JSON.stringify(other))
          throw new DOMException('곡 쓰기 실패', 'QuotaExceededError')
        }
        if (songFailed && !concurrent) throw new DOMException('복구 실패', 'SecurityError')
        save.call(this, key, value)
      })
      const result = restoreBackup(preview, 'replace', true)
      expect(result).toMatchObject({ ok: false, error: 'write-failed', message: expect.stringMatching(/설정/) })
      expect(songFailed).toBe(true)
      expect(localStorage.getItem(SONGS)).toBe(original)
      expect(getSettings()).toStrictEqual(concurrent ? other : legacy)
    },
  )

  it('병합 중 용량 부족으로 곡 저장이 거부되면 두 키를 모두 보존한다', () => {
    const before = { ...localStorage }
    const preview = ok(previewBackup(json))
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('용량 부족', 'QuotaExceededError')
    })
    rejected(restoreBackup(preview, 'merge'))
    expect({ ...localStorage }).toStrictEqual(before)
  })
})

describe('다른 창에서 복원한 곡 보호', () => {
  it('ID와 수정 시각이 같아도 가사가 바뀐 곡을 이전 화면에서 삭제하거나 별을 바꿀 수 없다', () => {
    const updated = { ...current, lyrics: '다른 가사' }
    store([updated])
    const verify = expectNoChanges()
    rejected(deleteSong(current.id, current))
    rejected(toggleFavorite(current.id, current))
    verify()
    expect(ok(toggleFavorite(current.id, updated)).isFavorite).toBe(false)
  })

  it('저장소에서만 읽히는 비정상 날짜도 유효한 파일로 확인 후 교체할 수 있다', () => {
    store([{ ...current, updatedAt: -1 }])
    rejected(createBackup())
    const preview = ok(previewBackup(json))
    expect(preview.corrupted).toBe(true)
    rejected(restoreBackup(preview, 'merge'))
    rejected(restoreBackup(preview, 'replace'))
    expect(ok(restoreBackup(preview, 'replace', true))).toEqual([added])
  })
})
