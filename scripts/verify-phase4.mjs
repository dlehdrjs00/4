// npm run verify:phase4 — 실제 JSON 다운로드·파일 선택·복원과 오프라인 동작을 운영 빌드에서 검사한다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build, preview } from 'vite'

function loadPlaywright() {
  const require = createRequire(import.meta.url)
  try {
    return require('playwright')
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error
    return require(join(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim(), 'playwright'))
  }
}

const { chromium } = loadPlaywright()
const keys = { songs: 'karaoke.songs.v1', settings: 'karaoke.settings.v1' }
const legacy = { fontSize: 26, showOriginal: true, autoStyleLyrics: false }
const settings = { fontSize: 34, showOriginal: false, autoStyleLyrics: true, keepScreenOn: false }
const local = [
  { id: 'shared', title: '  달의 노래  ', artist: '테스트', lyrics: '  月\r\n  츠키\r\n\r\n夜 (요루)\t\n', tjNumber: '00124', kyNumber: '00345', isFavorite: true, createdAt: 1, updatedAt: 40 },
  { id: 'local', title: '하늘', artist: '', lyrics: '소라', isFavorite: false, createdAt: 4, updatedAt: 5 },
]
// 같은 ID의 백업이 더 오래된 경우도 백업 파일의 제목·별·시각이 우선한다.
const incoming = [
  { ...local[0], title: '백업 속 다른 제목', isFavorite: false, updatedAt: 30 },
  { ...local[1], id: '다른 곡 /#%', title: '봄날', isFavorite: true, lyrics: '春\n하루 🌸' },
]
const payload = { version: 1, exportedAt: '2026-12-13T06:00:00.000Z', songs: incoming, settings }
const store = songs => ({ initialized: true, songs })
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const dialog = page => page.getByRole('dialog', { name: '데이터 관리' })
const problem = page => dialog(page).getByRole('alert')
const merged = page => page.getByRole('radio', { name: /병합/ })
const replace = page => page.getByRole('radio', { name: /전체 교체/ })
const restored = page => dialog(page).getByRole('status').filter({ hasText: '가져왔어요' }).waitFor()

// 첫 로드에만 원본을 넣는다. 이후 예외를 주입해도 검사 자체는 원래 getItem으로 두 키를 읽는다.
function installProbe({ keys, local, initial }) {
  if (!sessionStorage.seeded) {
    localStorage.setItem(keys.songs, JSON.stringify({ initialized: true, songs: local }))
    if (initial) localStorage.setItem(keys.settings, JSON.stringify(initial))
    sessionStorage.seeded = '1'
  }
  const get = Storage.prototype.getItem
  const probe = window.probe = {
    raw: () => [get.call(localStorage, keys.songs), get.call(localStorage, keys.settings)],
    writes: [],
    faults: 0,
  }
  for (const method of ['getItem', 'setItem', 'removeItem', 'clear']) {
    const original = Storage.prototype[method]
    Storage.prototype[method] = function (...args) {
      if (this === localStorage) {
        if (method !== 'getItem') probe.writes.push([method, args[0]])
        if (method === probe.method && args[0] === probe.key) {
          probe.faults++
          throw new DOMException('테스트', method === 'getItem' ? 'SecurityError' : 'QuotaExceededError')
        }
      }
      return original.apply(this, args)
    }
  }
}
const raw = page => page.evaluate(() => window.probe.raw())
const writes = page => page.evaluate(() => window.probe.writes)
const fail = (page, method, key) => page.evaluate(options => { Object.assign(window.probe, options) }, { method, key })

async function open(page) {
  await button(page, '데이터 관리').tap()
  await dialog(page).waitFor()
}

async function close(page) {
  await button(dialog(page), '닫기').tap()
  await dialog(page).waitFor({ state: 'hidden' })
}

async function download(page, expectedSettings, expectedSongs = local) {
  const before = Date.now()
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    button(dialog(page), 'JSON 내보내기').tap(),
  ])
  const bytes = await readFile(await file.path())
  const json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  const time = Date.parse(json.exportedAt)
  assert.ok(time >= before && time <= Date.now())
  assert.deepEqual(json, { version: 1, exportedAt: new Date(time).toISOString(), songs: expectedSongs, settings: expectedSettings })
  // 브라우저는 한국 시간, Node는 실행 환경의 시간을 쓴다. 파일명은 브라우저 시간과 대조한다.
  const localTime = new Date(time + 9 * 60 * 60 * 1000).toISOString()
  const date = localTime.slice(0, 10).replaceAll('-', '')
  const clock = localTime.slice(11, 16).replace(':', '')
  assert.equal(file.suggestedFilename(), `karaoke-lyrics-backup-${date}-${clock}.json`)
  return bytes
}

async function choose(page, data) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    button(dialog(page), 'JSON 가져오기').tap(),
  ])
  if (typeof data === 'string') return chooser.setFiles(data)
  const buffer = Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data))
  await chooser.setFiles({ name: '노래방 곡 백업.json', mimeType: 'application/json', buffer })
}

async function checkWidth(modal) {
  const size = await modal.evaluate(el => {
    const { left, right } = el.getBoundingClientRect()
    return { left, right, width: innerWidth, client: el.clientWidth, scroll: el.scrollWidth }
  })
  assert.ok(size.left >= 0 && size.right <= size.width && size.scroll <= size.client, '가로 넘침 ' + JSON.stringify(size))
}

async function requestReplace(page, data = payload) {
  await choose(page, data)
  assert.ok(await merged(page).isChecked())
  await replace(page).check()
  await checkWidth(dialog(page))
  await button(page, '전체 교체하기').tap()
  const alert = page.getByRole('alertdialog')
  await alert.waitFor()
  await checkWidth(alert)
}
const confirm = page => button(page.getByRole('alertdialog'), '교체').tap()

async function expectData(page, songs, savedSettings) {
  const [a, b] = await raw(page)
  assert.deepEqual(JSON.parse(a), store(songs))
  assert.deepEqual(JSON.parse(b), savedSettings)
}

async function inspectExport(page, initial) {
  const before = await raw(page)
  await page.getByRole('searchbox').fill('00124')
  assert.equal(await page.locator('a[data-song-id]').count(), 1)
  const entry = await button(page, '데이터 관리').boundingBox()
  assert.ok(entry.width >= 44 && entry.height >= 44)
  await button(page, '데이터 관리').focus()
  await page.keyboard.press('Enter')
  const modal = dialog(page)
  await modal.waitFor()
  assert.ok(await modal.evaluate(el => el.contains(document.activeElement)))
  assert.ok(await modal.evaluate(el => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth))
  for (const label of ['JSON 내보내기', 'JSON 가져오기', '닫기']) {
    const area = await button(modal, label).boundingBox()
    assert.ok(area.width >= 44 && area.height >= 44, label)
  }
  await download(page, initial ?? { fontSize: 22, showOriginal: true, autoStyleLyrics: true })
  await page.keyboard.press('Escape')
  await modal.waitFor({ state: 'hidden' })
  assert.ok(await button(page, '데이터 관리').evaluate(el => document.activeElement === el))
  assert.equal(await page.getByRole('searchbox').inputValue(), '00124')
  assert.deepEqual(await raw(page), before)
  assert.deepEqual(await writes(page), [])
}

async function inspectMerge(page) {
  await page.getByRole('searchbox').fill('00124')
  await button(page, '즐겨찾기만 보기').tap()
  await open(page)
  await choose(page, payload)
  assert.ok(await merged(page).isChecked())
  await dialog(page).getByText('신규 1곡 추가 · 기존 1곡 업데이트', { exact: true }).waitFor()
  assert.deepEqual(await writes(page), [])
  await button(page, '가져오기').tap()
  await restored(page)
  const expected = [incoming[0], local[1], incoming[1]]
  await expectData(page, expected, legacy)
  await close(page)
  assert.equal(await page.getByRole('searchbox').inputValue(), '')
  assert.equal(await button(page, '즐겨찾기만 보기').getAttribute('aria-pressed'), 'false')
  assert.equal(await page.locator('a[data-song-id]').count(), expected.length)
  await page.getByRole('link', { name: /백업 속 다른 제목/ }).waitFor()
  assert.equal(await page.locator('button[data-favorite-for="shared"]').getAttribute('aria-pressed'), 'false')
  await page.reload()
  await page.getByRole('link', { name: /봄날/ }).tap()
  assert.equal(await page.locator('main .lyrics-text').textContent(), incoming[1].lyrics)
  await expectData(page, expected, legacy)
}

async function inspectUpdateOnly(page) {
  await open(page)
  await choose(page, { ...payload, songs: [incoming[0]] })
  await dialog(page).getByText('신규 0곡 추가 · 기존 1곡 업데이트', { exact: true }).waitFor()
  await button(page, '가져오기').tap()
  await restored(page)
  await expectData(page, [incoming[0], local[1]], legacy)
}

async function inspectReplace(page, largeText) {
  if (largeText) await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  await open(page)
  await checkWidth(dialog(page))
  await requestReplace(page)
  const alert = page.getByRole('alertdialog')
  assert.ok(await button(alert, '취소').evaluate(el => el === document.activeElement))
  await button(alert, '취소').tap()
  await alert.waitFor({ state: 'hidden' })
  assert.deepEqual(await writes(page), [])
  await button(page, '전체 교체하기').tap()
  await confirm(page)
  await restored(page)
  await expectData(page, incoming, settings)
  await close(page)
  assert.equal(await page.locator('a[data-song-id="local"]').count(), 0)
  await page.reload()
  await page.getByRole('link', { name: /봄날/ }).tap()
  assert.equal(await page.locator('main .lyrics-text').textContent(), '하루 🌸')
  assert.equal(await page.locator('main .lyrics-text').evaluate(el => getComputedStyle(el).fontSize), '34px')
  await expectData(page, incoming, settings)
}

async function inspectEscape(page) {
  const before = await raw(page)
  await open(page)
  await requestReplace(page)
  await page.keyboard.press('Escape')
  await page.getByRole('alertdialog').waitFor({ state: 'hidden' })
  await button(dialog(page), '전체 교체하기').waitFor()
  assert.ok(await replace(page).isChecked())
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'hidden' })
  assert.ok(await button(page, '데이터 관리').evaluate(el => document.activeElement === el))
  assert.deepEqual(await raw(page), before)
  assert.deepEqual(await writes(page), [])
}

async function inspectEmpty(page) {
  await page.evaluate(key => localStorage.setItem(key, JSON.stringify({ initialized: true, songs: [] })), keys.songs)
  await page.reload()
  await button(page, '첫 번째 곡 등록하기').waitFor()
  await open(page)
  await download(page, legacy, [])
  assert.match(await dialog(page).innerText(), /0곡|곡이 없|빈 목록/)
  await expectData(page, [], legacy)
  assert.deepEqual(await writes(page), [])
}

async function inspectCorrupt(page) {
  const damaged = '{"initialized":true,"songs":['
  await page.evaluate(({ key, damaged }) => localStorage.setItem(key, damaged), { key: keys.songs, damaged })
  await page.reload()
  await page.getByRole('alert').filter({ hasText: '손상' }).waitFor()
  assert.ok(await button(page, '데이터 관리').isEnabled())
  await open(page)
  assert.ok(await button(dialog(page), 'JSON 내보내기').isDisabled())
  await choose(page, { ...payload, version: 99 })
  await problem(page).filter({ hasText: '버전' }).waitFor()
  assert.equal(await merged(page).count(), 0)
  await choose(page, payload)
  assert.ok(await merged(page).isDisabled())
  assert.ok(await replace(page).isChecked())
  await button(page, '전체 교체하기').tap()
  const alert = page.getByRole('alertdialog')
  await alert.waitFor()
  assert.match(await alert.innerText(), /손상/)
  assert.ok(await button(alert, '취소').evaluate(el => el === document.activeElement))
  await button(alert, '취소').tap()
  await alert.waitFor({ state: 'hidden' })
  assert.deepEqual(await raw(page), [damaged, JSON.stringify(legacy)])
  assert.deepEqual(await writes(page), [])
  await button(page, '전체 교체하기').tap()
  await confirm(page)
  await restored(page)
  await expectData(page, incoming, settings)
  await close(page)
  assert.equal(await page.getByRole('alert').count(), 0)
  await page.getByRole('link', { name: /봄날/ }).waitFor()
  await page.reload()
  await page.getByRole('link', { name: /봄날/ }).waitFor()
  await open(page)
  await download(page, settings, incoming)
  assert.deepEqual(await writes(page), [])
}

async function inspectOffline(page) {
  // ready는 activating 상태에서도 풀릴 수 있다. Playwright의 폴링 함수는 동기 조건만 반환하게 한다.
  const registration = await page.evaluateHandle(() => Promise.race([
    navigator.serviceWorker.ready,
    new Promise(resolve => setTimeout(() => resolve(null), 10_000)),
  ]))
  await page.waitForFunction(reg => reg?.active?.state === 'activated', registration)
  await registration.dispose()
  await page.context().setOffline(true)
  assert.equal(await page.evaluate(() => navigator.onLine), false)
  assert.ok((await page.reload())?.fromServiceWorker())
  await open(page)
  const backup = await download(page, settings)
  await requestReplace(page, { ...payload, songs: [] })
  await confirm(page)
  await restored(page)
  await close(page)
  assert.ok((await page.reload())?.fromServiceWorker())
  await button(page, '첫 번째 곡 등록하기').waitFor()
  await expectData(page, [], settings)
  await open(page)
  await requestReplace(page, backup)
  await confirm(page)
  await restored(page)
  await close(page)
  assert.ok((await page.reload())?.fromServiceWorker())
  await page.getByRole('link', { name: /달의 노래/ }).waitFor()
  await expectData(page, local, settings)
}

async function inspectInvalid(page) {
  const before = await raw(page)
  const tooLarge = join(dir, 'too-large.json')
  // 크기 제한이 없다면 정상 파일이다. 깨진 JSON 오류로 잘못 통과하지 않게 공백을 채운다.
  const large = Buffer.alloc(32 * 1024 * 1024 + 1, 0x20)
  large.write(JSON.stringify(payload))
  await writeFile(tooLarge, large)
  // UTF-8 오류를 대체 문자로 바꾸면 유효한 JSON이 되어 원문과 다른 가사로 저장될 수 있다.
  const invalidUtf8 = Buffer.from(JSON.stringify(payload))
  const offset = invalidUtf8.indexOf('하루')
  assert.ok(offset > 0)
  invalidUtf8[offset] = 0xff
  for (const bad of [
    tooLarge,
    invalidUtf8,
    Buffer.from('{"version":1,'),
    { ...payload, version: 2 },
    { ...payload, songs: [incoming[0], incoming[0]] },
    { ...payload, songs: [incoming[0], { ...incoming[1], lyrics: ' \u200B' }] },
    { ...payload, songs: [{ ...incoming[1], id: '\ud800' }] },
  ]) {
    await open(page)
    await choose(page, bad)
    await problem(page).waitFor()
    assert.equal(await merged(page).count(), 0)
    await close(page)
    assert.deepEqual(await raw(page), before)
    assert.deepEqual(await writes(page), [])
  }
}

async function inspectSelection(page) {
  await open(page)
  const before = await raw(page)
  await choose(page, payload)
  await button(page, '다른 파일 선택').tap()
  await choose(page, { ...payload, version: 99 })
  await problem(page).waitFor()
  assert.equal(await merged(page).count(), 0)
  assert.equal(await button(page, '가져오기').count(), 0)
  await choose(page, payload)
  await merged(page).waitFor()
  assert.equal(await problem(page).count(), 0)
  await close(page)
  assert.deepEqual(await writes(page), [])
  assert.deepEqual(await raw(page), before)
}

async function inspectStale(page, damaged) {
  await open(page)
  await requestReplace(page)
  const other = await page.context().newPage()
  await other.goto(page.url())
  const changed = damaged ? '{' : JSON.stringify(store([local[1]]))
  await other.evaluate(({ key, changed }) => localStorage.setItem(key, changed), { key: keys.songs, changed })
  await other.close()
  await page.waitForFunction(({ key, changed }) => localStorage.getItem(key) === changed, { key: keys.songs, changed })
  await confirm(page)
  await problem(page).waitFor()
  assert.deepEqual(await raw(page), [changed, JSON.stringify(legacy)])
  assert.deepEqual(await writes(page), [])
}

async function inspectRead(page, key) {
  await open(page)
  const before = await raw(page)
  let downloads = 0
  page.on('download', () => { downloads++ })
  await fail(page, 'getItem', key)
  await button(dialog(page), 'JSON 내보내기').tap()
  await problem(page).waitFor()
  assert.ok(await page.evaluate(() => window.probe.faults > 0))
  assert.deepEqual(await raw(page), before)
  assert.deepEqual(await writes(page), [])
  await close(page)
  assert.equal(downloads, 0)
}

async function inspectCommitFailure(page, [method, key]) {
  await open(page)
  await requestReplace(page)
  const before = await raw(page)
  await fail(page, method, key)
  await confirm(page)
  await problem(page).waitFor()
  assert.ok(await page.evaluate(() => window.probe.faults > 0))
  assert.deepEqual(await raw(page), before)
  if (method === 'getItem') assert.deepEqual(await writes(page), [])
  await close(page)
  await page.reload()
  await page.getByRole('link', { name: /달의 노래/ }).waitFor()
  assert.deepEqual(await raw(page), before)
}

// 삭제 대화상자를 띄운 뒤 다른 탭에서 같은 ID와 같은 시각의 다른 가사를 복원한다.
// 이전 화면의 삭제 확인이나 별 변경으로 복원한 내용을 지울 수 없어야 한다.
async function inspectOldViewer(page) {
  const listUrl = page.url()
  await page.getByRole('link', { name: /달의 노래/ }).tap()
  await button(page, '곡 삭제').tap()
  const prompt = page.getByRole('alertdialog')
  await prompt.waitFor()
  const replacement = { ...local[0], lyrics: '別の歌詞\n베츠노 카시' }
  const other = await page.context().newPage()
  await other.goto(listUrl)
  await open(other)
  await requestReplace(other, { ...payload, songs: [replacement] })
  await confirm(other)
  await restored(other)
  await other.close()
  await expectData(page, [replacement], settings)
  await button(prompt, '삭제').tap()
  await page.getByRole('alert').filter({ hasText: '다른 곳에서 곡이 바뀌었어요' }).waitFor()
  await button(page, '즐겨찾기').tap()
  await page.getByRole('alert').filter({ hasText: '즐겨찾기를 바꾸지 못했어요' }).waitFor()
  await expectData(page, [replacement], settings)
  assert.deepEqual(await writes(page), [])
  await page.reload()
  await page.getByText('베츠노 카시', { exact: true }).waitFor()
}

async function inspectRestoreAfterDelete(page) {
  await open(page)
  const backup = await download(page, legacy)
  await close(page)
  await page.getByRole('link', { name: /달의 노래/ }).tap()
  await button(page, '곡 삭제').tap()
  await button(page.getByRole('alertdialog'), '삭제').tap()
  await button(page, '데이터 관리').waitFor()
  await expectData(page, [local[1]], legacy)
  await open(page)
  await choose(page, backup)
  await dialog(page).getByText('신규 1곡 추가 · 기존 1곡 업데이트', { exact: true }).waitFor()
  await button(page, '가져오기').tap()
  await restored(page)
  await close(page)
  await page.reload()
  await page.getByRole('link', { name: /달의 노래/ }).waitFor()
  await expectData(page, [local[1], local[0]], legacy)
  assert.equal(await page.locator('a[data-song-id="shared"]').count(), 1)
}

const cases = [
  ['같은 ID로 다른 탭에서 복원한 곡에 이전 화면의 삭제·별 변경 거부', inspectOldViewer],
  ['실제 다운로드 후 한 곡 삭제 → 같은 파일 병합 → 새로고침 후 원문·별·번호 복구', inspectRestoreAfterDelete],
  ['설정 없는 기기에서 필터와 무관하게 전체 다운로드, 키보드·터치 영역', inspectExport, null, null],
  ['기존 설정 세 필드로 내보내기', inspectExport, legacy],
  ['빈 목록도 안내와 함께 설정과 0곡 백업', inspectEmpty],
  ['기본 병합은 미리보기대로 같은 ID 갱신·신규 추가, 기존 설정 유지', inspectMerge],
  ['신규 0곡인 파일도 기존 ID 갱신 가능', inspectUpdateOnly],
  ['손상 시 내보내기·병합 차단, 잘못된 파일과 취소는 원문 보존, 확인 후 복구·재백업', inspectCorrupt],
  ['Esc 한 번은 확인만 닫고 두 번은 관리 창 닫기·초점 복귀', inspectEscape],
  ['교체 취소 후 확인, 목록 갱신·새로고침·뷰어 설정 적용', inspectReplace],
  ['320×568 두 배 글자에서 미리보기·확인창 가로 넘침 없이 취소 후 교체', inspectReplace, true],
  ['오프라인 다운로드 → 빈 목록 교체 → 새로고침 → 같은 파일로 복구', inspectOffline, null, settings],
  ['크기 초과·UTF-8 오류·깨진 JSON·버전·중복 ID·빈 가사·잘못된 유니코드 ID 거부', inspectInvalid],
  ['같은 파일명 재선택 시 이전 미리보기·오류 해제, 닫으면 쓰기 0회', inspectSelection],
  ['교체 확인 중 다른 탭에서 곡 목록 변경', inspectStale, false],
  ['교체 확인 중 다른 탭에서 곡 목록 손상', inspectStale, true],
]
for (const [name, key] of [['곡', keys.songs], ['설정', keys.settings]]) {
  cases.push(
    [name + ' 읽기 실패 시 내보내기 차단', inspectRead, key],
    [name + ' 읽기 실패 시 복원 쓰기 0회', inspectCommitFailure, ['getItem', key]],
    [name + ' 쓰기 실패 후 두 키 원문 유지', inspectCommitFailure, ['setItem', key]],
  )
}

const dir = await mkdtemp(join(tmpdir(), 'karaoke-phase4-'))
let server, browser
try {
  const options = { root: join(import.meta.dirname, '..'), build: { outDir: join(dir, 'dist'), emptyOutDir: true }, logLevel: 'warn' }
  const prev = process.env.TMPDIR
  try {
    process.env.TMPDIR = dir
    await build(options)
  } finally {
    if (prev === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = prev
  }
  server = await preview({ ...options, preview: { host: '127.0.0.1', port: 0, open: false } })
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  browser = await chromium.launch()
  for (const [title, check, arg, initial = legacy] of cases) {
    const viewport = check === inspectExport || check === inspectReplace ? { width: 320, height: 568 } : { width: 390, height: 844 }
    const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true, timezoneId: 'Asia/Seoul' })
    const errors = []
    context.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
    context.on('request', req => { if (/^https?:/.test(req.url()) && new URL(req.url()).origin !== origin) errors.push(req.url()) })
    context.on('page', tab => tab.on('pageerror', err => errors.push(err.message)))
    context.setDefaultTimeout(5000)
    try {
      const page = await context.newPage()
      await page.addInitScript(installProbe, { keys, local, initial })
      await page.goto(origin)
      await button(page, '데이터 관리').waitFor()
      await check(page, arg)
      assert.deepEqual(errors, [])
      console.log(`[통과] ${title}`)
    } catch (error) {
      console.error(`[실패] ${title}`, error)
      process.exitCode = 1
    } finally {
      await context.close()
    }
  }
} finally {
  await browser?.close()
  await server?.close()
  await rm(dir, { recursive: true, force: true })
}
