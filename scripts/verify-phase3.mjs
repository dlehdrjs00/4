// npm run verify:phase3 — Playwright와 Chromium 설치 필요. 실제 기기의 화면 유지 여부는 별도 확인한다.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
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
const legacy = { fontSize: 22, showOriginal: true, autoStyleLyrics: true }
const mixed = '遠い空\r\n토오이 소라\r\n\r\n  \r\n\r\n[후렴]\n愛してる (아이시테루)\nSing 123'
const indented = '  朝の窓から星の町まで小さな紙の鳥が飛んでいく'
const songs = [
  ['indent', indented],
  ['mix', mixed],
  ['jp', '\n紙の月\r\n \nポケット\n'],
  ['long', '星の夜\n아주 긴 가사\n'.repeat(60) + '가'.repeat(100) + '\n마지막 줄'],
].map(([id, lyrics]) => ({ id, title: id, artist: '', lyrics, isFavorite: false, createdAt: 1, updatedAt: 1 }))
const rawSongs = JSON.stringify({ initialized: true, songs })
const button = (page, name) => page.getByRole('button', { name, exact: true })
const line = (page, kind) => page.locator(`main .lyric-line[data-kind="${kind}"]`)
const saved = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), keys.settings)
// release() 호출 뒤 React가 버튼 상태를 다시 그릴 때까지 기다린다.
const pressed = (page, name, state) => page.getByRole('button', { name, exact: true, pressed: state }).waitFor()

function installMocks({ keys, rawSongs, legacy, mode }) {
  // 새 탭에서 딱 한 번만 넣는다. 새로고침으로 드러나는 설정 유실을 가리지 않는다.
  if (!sessionStorage.seeded) {
    localStorage.setItem(keys.songs, rawSongs)
    localStorage.setItem(keys.settings, JSON.stringify(legacy))
    sessionStorage.seeded = '1'
  }
  const probe = window.probe = { calls: [], releases: 0 }
  const wakeLock = {
    async request(type) {
      probe.calls.push(type)
      if (mode === 'denied') throw new DOMException('테스트 거부', 'NotAllowedError')
      const lock = new EventTarget()
      lock.released = false
      const revoke = () => {
        if (lock.released) return
        lock.released = true
        lock.dispatchEvent(new Event('release'))
      }
      probe.revoke = revoke
      lock.release = async () => {
        probe.releases++
        revoke()
      }
      return lock
    },
  }
  Object.defineProperty(navigator, 'wakeLock', { value: mode === 'unsupported' ? undefined : wakeLock })
  probe.visibility = (state) => {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  }
}

async function readStyle(locator) {
  return locator.evaluate((el) => {
    const s = getComputedStyle(el)
    return { size: parseFloat(s.fontSize), weight: Number(s.fontWeight), color: s.color, lineHeight: parseFloat(s.lineHeight) }
  })
}

async function inspectLyrics(page) {
  const text = page.locator('main[aria-label="가사"] p.lyrics-text')
  assert.equal(await text.textContent(), mixed)
  const original = line(page, 'original').first()
  const reading = line(page, 'pronunciation').first()
  const jp = await readStyle(original)
  const ko = await readStyle(reading)
  assert.ok(jp.size >= 22 * 0.68 && jp.size <= 22 * 0.72 && jp.weight === 400)
  assert.equal(ko.size, 22)
  assert.ok(ko.weight >= 500 && ko.weight <= 600 && ko.lineHeight >= 33)
  assert.notEqual(ko.color, jp.color)
  assert.deepEqual(await readStyle(line(page, 'neutral').last()), ko)
  const gap = await line(page, 'blank').evaluateAll((lines) => lines.reduce((n, el) => n + el.getBoundingClientRect().height, 0))
  assert.ok(gap > 0 && gap <= ko.lineHeight, `빈 줄 세 개의 합계 ${gap}px`)
  assert.deepEqual(await saved(page), legacy)
  await pressed(page, '발음 강조', true)
  await button(page, '발음 강조').tap()
  await pressed(page, '발음 강조', false)
  assert.deepEqual(await readStyle(original), await readStyle(reading))
  await button(page, '원문 표시').tap()
  await pressed(page, '원문 표시', false)
  assert.equal(await line(page, 'original').count(), 0)
  assert.equal(await text.textContent(), mixed.slice(mixed.indexOf('토오이')))
  assert.ok(await line(page, 'pronunciation').filter({ hasText: '愛してる (아이시테루)' }).isVisible())
  await page.reload()
  await pressed(page, '발음 강조', false)
  await pressed(page, '원문 표시', false)
  await button(page, '목록으로 돌아가기').tap()
  await page.locator('a[data-song-id="jp"]').tap()
  await page.getByText('원문 숨김이 켜져 있어 표시할 발음 가사가 없습니다.', { exact: true }).waitFor()
  await button(page, '원문 다시 보기').tap()
  await pressed(page, '원문 표시', true)
  assert.equal(await line(page, 'original').count(), 2)
  assert.equal(await text.textContent(), songs.find((song) => song.id === 'jp').lyrics)
  assert.equal((await saved(page)).showOriginal, true)
}

async function inspectSizes(page) {
  const smaller = button(page, '글자 작게')
  const larger = button(page, '글자 크게')
  const reading = line(page, 'pronunciation').first()
  for (const [control, start, end, step] of [[smaller, 22, 16, -2], [larger, 16, 36, 2]]) {
    const box = await control.boundingBox()
    assert.ok(box.width >= 44 && box.height >= 44)
    for (let size = start; size !== end; size += step) {
      await control.tap()
      assert.equal((await readStyle(reading)).size, size + step)
      assert.equal((await saved(page)).fontSize, size + step)
      assert.match(await page.locator('footer').innerText(), new RegExp(`${size + step}\\s*px`))
    }
    assert.ok(await control.isDisabled())
    if (end === 16) assert.equal((await readStyle(line(page, 'original').first())).size, 12)
  }
  await page.reload()
  assert.equal((await readStyle(reading)).size, 36)
  await button(page, '목록으로 돌아가기').tap()
  await page.locator('a[data-song-id="long"]').tap()
  assert.equal((await readStyle(reading)).size, 36)
  const main = page.getByRole('main', { name: '가사' })
  const before = await page.locator('footer').boundingBox()
  // 30번째 발음 줄을 화면 상단에 두고 위쪽 원문이 사라져도 읽던 줄이 유지되는지 확인한다.
  const anchor = line(page, 'pronunciation').nth(29)
  await anchor.evaluate((el) => el.scrollIntoView({ block: 'start' }))
  const start = await anchor.boundingBox()
  assert.ok(Math.abs(start.y - (await main.boundingBox()).y) < 2)
  await button(page, '원문 표시').tap()
  assert.ok(Math.abs((await anchor.boundingBox()).y - start.y) < 2)
  await main.evaluate((el) => { el.scrollTop = el.scrollHeight })
  const last = await line(page, 'pronunciation').last().boundingBox()
  const after = await page.locator('footer').boundingBox()
  assert.deepEqual(after, before)
  assert.ok(last.y >= (await main.boundingBox()).y && last.y + last.height <= after.y)
  assert.ok(await main.evaluate((el) => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth))
}

async function inspectFailure(page, method) {
  await page.evaluate(({ method, key }) => {
    const original = Storage.prototype[method]
    window.probe.writes = 0
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, value) {
      if (k === key) {
        window.probe.writes++
        if (method === 'setItem') throw new DOMException('테스트', 'QuotaExceededError')
      }
      return set.call(this, k, value)
    }
    if (method === 'getItem') {
      Storage.prototype.getItem = function (k) {
        if (k === key) throw new DOMException('테스트', 'SecurityError')
        return original.call(this, k)
      }
    }
    window.probe.restore = () => {
      Storage.prototype.setItem = set
      Storage.prototype[method] = original
    }
  }, { method, key: keys.settings })
  const warning = page.locator('[role=status]').filter({ hasText: '저장하지 못' })
  await button(page, '글자 크게').tap()
  await warning.waitFor()
  assert.equal((await readStyle(line(page, 'pronunciation').first())).size, 24)
  assert.equal(await page.evaluate(() => window.probe.writes), method === 'setItem' ? 1 : 0)
  await page.evaluate(() => window.probe.restore())
  assert.deepEqual(await saved(page), legacy)
  // 직접 재시도하거나, 다른 설정을 바꿀 때 직전에 실패한 글자 크기까지 저장한다.
  const retry = method === 'setItem'
  await button(page, retry ? '다시 시도' : '발음 강조').tap()
  await warning.waitFor({ state: 'hidden' })
  const result = await saved(page)
  assert.equal(result.fontSize, 24)
  assert.equal(result.autoStyleLyrics, retry)
  assert.equal(result.showOriginal, true)
}

// 큰 글자·확대 화면에서도 긴 소수 설정이 옆 버튼을 밀지 않고, 실패 안내의 양 끝을 읽을 수 있어야 한다.
async function inspectCompactLayout(page) {
  const fontSize = 22.666666666666664
  await page.evaluate(({ key, fontSize }) => {
    localStorage.setItem(key, JSON.stringify({ fontSize }))
  }, { key: keys.settings, fontSize })
  await page.reload()
  await button(page, '글자 크게').waitFor()
  await page.evaluate((key) => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, value) {
      if (k === key) throw new DOMException('테스트', 'QuotaExceededError')
      return set.call(this, k, value)
    }
  }, keys.settings)
  await button(page, '글자 크게').tap()
  const message = page.getByRole('status').filter({ hasText: '저장하지 못' })
  await message.waitFor()
  assert.ok(Math.abs((await readStyle(line(page, 'pronunciation').first())).size - (fontSize + 2)) < 0.01)
  for (const [width, height, root] of [[320, 568, 32], [160, 284, 16], [390, 844, 16]]) {
    await page.setViewportSize({ width, height })
    await page.evaluate((size) => { document.documentElement.style.fontSize = size + 'px' }, root)
    assert.ok(await page.locator('footer button').evaluateAll((buttons) => buttons.length === 5 && buttons.every((button) => {
      const b = button.getBoundingClientRect()
      return b.width >= 44 && b.height >= 44 && b.left >= 0 && b.right <= innerWidth &&
        button.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
    })), width + 'px 조작 바 터치 영역')
    assert.ok(await message.evaluate((el) => {
      const box = el.getBoundingClientRect()
      const node = el.firstChild
      const range = document.createRange()
      el.scrollTop = 0
      range.setStart(node, 0)
      range.setEnd(node, 1)
      const first = range.getBoundingClientRect()
      el.scrollTop = el.scrollHeight
      range.setStart(node, node.length - 1)
      range.setEnd(node, node.length)
      const last = range.getBoundingClientRect()
      return first.top >= box.top - 1 && last.bottom <= box.bottom + 1 && first.height > 0 && last.height > 0
    }), width + 'px 저장 실패 안내')
  }
  assert.equal((await saved(page)).fontSize, fontSize)
}

async function inspectOffline(page) {
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.reload()
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
  await page.context().setOffline(true)
  await button(page, '글자 크게').tap()
  await button(page, '원문 표시').tap()
  await button(page, '발음 강조').tap()
  const response = await page.reload()
  assert.ok(response?.fromServiceWorker())
  await pressed(page, '원문 표시', false)
  await pressed(page, '발음 강조', false)
  assert.equal((await readStyle(line(page, 'pronunciation').first())).size, 24)
  assert.equal(await line(page, 'original').count(), 0)
  await button(page, '목록으로 돌아가기').tap()
  await page.locator('a[data-song-id="jp"]').tap()
  await button(page, '원문 다시 보기').tap()
  assert.equal((await readStyle(line(page, 'original').first())).size, 24)
  assert.equal((await saved(page)).showOriginal, true)
}

async function inspectIndent(page) {
  // Phase 2 BUG-4. 긴 일본어 원문 앞 공백 두 칸이 첫 줄 전체를 차지하면 안 된다.
  await button(page, '목록으로 돌아가기').tap()
  await page.locator('a[data-song-id="indent"]').tap()
  for (const emphasis of [true, false]) {
    if (!emphasis) await button(page, '발음 강조').tap()
    const first = line(page, 'original').first()
    assert.equal(await first.textContent(), indented)
    const positions = await first.evaluate((el) => {
      const range = document.createRange()
      return [0, 2, el.textContent.length - 1].map((index) => {
        range.setStart(el.firstChild, index)
        range.setEnd(el.firstChild, index + 1)
        const { top, left } = range.getBoundingClientRect()
        return { top, left }
      })
    })
    const [space, glyph, last] = positions
    assert.equal(glyph.top, space.top)
    assert.ok(glyph.left > space.left && last.top > glyph.top)
  }
}

async function inspectWake(page) {
  const control = button(page, '화면 유지')
  await page.waitForFunction(() => window.probe.calls.length === 1)
  await pressed(page, '화면 유지', true)
  await page.evaluate(() => window.probe.visibility('hidden'))
  await page.waitForFunction(() => window.probe.releases === 1)
  await page.evaluate(() => window.probe.visibility('visible'))
  await page.waitForFunction(() => window.probe.calls.length === 2)
  await page.evaluate(() => window.probe.revoke())
  await control.filter({ hasText: '유지 중단' }).waitFor()
  await pressed(page, '화면 유지', false)
  await page.evaluate(() => {
    window.probe.visibility('hidden')
    window.probe.visibility('visible')
  })
  await page.waitForFunction(() => window.probe.calls.length === 3)
  assert.deepEqual(await page.evaluate(() => window.probe.calls), ['screen', 'screen', 'screen'])
  await control.tap()
  await page.waitForFunction(() => window.probe.releases === 2)
  await pressed(page, '화면 유지', false)
  assert.equal((await saved(page)).keepScreenOn, false)
  await page.reload()
  await pressed(page, '화면 유지', false)
  assert.deepEqual(await page.evaluate(() => window.probe.calls), [])
  await control.tap()
  await page.waitForFunction(() => window.probe.calls.length === 1)
  assert.equal((await saved(page)).keepScreenOn, true)
  await button(page, '목록으로 돌아가기').tap()
  await page.waitForFunction(() => window.probe.releases === 1)
  assert.deepEqual(await page.evaluate(() => window.probe.calls), ['screen'])
}

async function inspectUnavailable(page, mode) {
  const control = button(page, '화면 유지')
  await control.filter({ hasText: mode === 'unsupported' ? '미지원' : '유지 실패' }).waitFor()
  await pressed(page, '화면 유지', false)
  if (mode === 'unsupported') assert.ok(await control.isDisabled())
  assert.deepEqual(await page.evaluate(() => window.probe.calls), mode === 'unsupported' ? [] : ['screen'])
  await button(page, '글자 크게').tap()
  assert.equal((await readStyle(line(page, 'pronunciation').first())).size, 24)
}

const cases = [
  ['원문·발음 계층, 혼합 줄 보존, 빈 줄 압축, 원문 복구', inspectLyrics],
  ['16~36px, 영속성, 320px 화면 마지막 줄', inspectSizes],
  ['설정 쓰기 실패와 재시도', inspectFailure, 'setItem'],
  ['설정 읽기 실패와 재시도', inspectFailure, 'getItem'],
  ['확대 화면·큰 글자, 긴 소수 설정과 실패 안내', inspectCompactLayout],
  ['오프라인 설정 변경·새로고침·원문 복구', inspectOffline],
  ['긴 일본어 첫 줄의 들여쓰기 유지', inspectIndent],
  ['화면 유지 요청·복귀·브라우저 해제·끄기·다시 켜기·뷰어 이탈', inspectWake],
  ['화면 유지 미지원', inspectUnavailable, 'unsupported'],
  ['화면 유지 요청 거부', inspectUnavailable, 'denied'],
]

const dir = await mkdtemp(join(tmpdir(), 'karaoke-phase3-'))
let server, browser
try {
  const options = { root: join(import.meta.dirname, '..'), build: { outDir: join(dir, 'dist'), emptyOutDir: true }, logLevel: 'warn' }
  // Workbox의 임시 파일도 이 실행의 디렉터리 안에 둔다.
  const prev = process.env.TMPDIR
  try {
    process.env.TMPDIR = dir
    await build(options)
  } finally {
    if (prev === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = prev
  }
  server = await preview({ ...options, preview: { host: '127.0.0.1', port: 0, open: false } })
  browser = await chromium.launch()
  for (const [title, check, mode] of cases) {
    const page = await browser.newPage({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.setDefaultTimeout(5000)
    try {
      await page.addInitScript(installMocks, { keys, rawSongs, legacy, mode })
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/#/song/mix`)
      await page.locator('main[aria-label="가사"] .lyric-line').first().waitFor()
      await check(page, mode)
      assert.equal(await page.evaluate((key) => localStorage.getItem(key), keys.songs), rawSongs)
      assert.deepEqual(errors, [])
      console.log(`[통과] ${title}`)
    } catch (error) {
      console.error(`[실패] ${title}`, error)
      process.exitCode = 1
    } finally {
      await page.close()
    }
  }
} finally {
  await browser?.close()
  await server?.close()
  await rm(dir, { recursive: true, force: true })
}
