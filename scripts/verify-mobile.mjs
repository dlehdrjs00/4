// npm run verify:mobile — Chromium에서 운영 CSS의 안전 영역·입력 크기·터치 영역을 확인한다.
// 실제 iOS/Android의 키보드, 상태 표시줄, 홈 화면 설치는 실기기에서 별도로 검사한다.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build, preview } from 'vite'

const require = createRequire(import.meta.url)
function loadPlaywright() {
  try {
    return require('playwright')
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error
    return require(join(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim(), 'playwright'))
  }
}

const songs = Array.from({ length: 10 }, (_, i) => ({
  id: String(i), title: '화면 확인 ' + i, artist: '테스트', lyrics: '星\n호시\n'.repeat(50) + '마지막 줄',
  isFavorite: false, createdAt: i, updatedAt: i,
}))
const settings = { fontSize: 22, showOriginal: true, autoStyleLyrics: true, keepScreenOn: false }
const button = (page, name) => page.getByRole('button', { name, exact: true })

async function checkControls(scope, minInputs, minButtons) {
  const fields = await scope.locator('input, textarea').evaluateAll(nodes =>
    nodes.map(node => [node.type, parseFloat(getComputedStyle(node).fontSize)]))
  assert.ok(fields.length >= minInputs, '입력 필드 누락')
  for (const [kind, size] of fields) assert.ok(size >= 16, kind + ' 입력 글자 ' + size + 'px')
  const buttons = await scope.locator('button:visible, a[data-song-id]:visible, label:has(input[type=radio])').evaluateAll(nodes =>
    nodes.map(node => [node.getAttribute('aria-label') ?? node.innerText, node.offsetWidth, node.offsetHeight]))
  assert.ok(buttons.length >= minButtons, '주요 조작 버튼 누락')
  for (const [label, w, h] of buttons) assert.ok(w >= 44 && h >= 44, label + ' 터치 영역 ' + w + '×' + h)
}

async function checkInsets(locator, top, maxY) {
  const boxes = await locator.evaluateAll(nodes => nodes.map(node => {
    const { top, bottom, left, right } = node.getBoundingClientRect()
    return { name: node.getAttribute('aria-label') ?? node.innerText, top, bottom, left, right }
  }))
  assert.ok(boxes.length > 0)
  const width = await locator.page().evaluate(() => innerWidth)
  for (const box of boxes) {
    assert.ok(box.top >= top && box.bottom <= maxY && box.left >= 0 && box.right <= width,
      '안전 영역 밖에 위치한 요소 ' + JSON.stringify(box))
  }
}

async function checkViewport(page, origin, { top, bottom, height }) {
  // 실제 번들에서 env()만 바꾼다. 여백을 추가하는 CSS 규칙을 테스트 쪽에서 만들지 않는다.
  await page.route('**/*.css', async route => {
    const response = await route.fetch()
    const body = (await response.text()).replace(/env\(safe-area-inset-(top|bottom)(?:,[^)]*)?\)/g,
      (_, edge) => (edge === 'top' ? top : bottom) + 'px')
    await route.fulfill({ response, body })
  })
  await page.addInitScript(({ songs, settings }) => {
    localStorage.setItem('karaoke.songs.v1', JSON.stringify({ initialized: true, songs }))
    localStorage.setItem('karaoke.settings.v1', JSON.stringify(settings))
  }, { songs, settings })
  await page.goto(origin)
  const search = page.getByRole('searchbox')
  await search.waitFor()
  const maxY = height - bottom
  const metadata = await page.evaluate(() => Object.fromEntries(Array.from(
    document.querySelectorAll('meta[name]'), meta => [meta.name, meta.content])))
  assert.match(metadata.viewport, /viewport-fit=cover/)
  assert.equal(metadata['apple-mobile-web-app-capable'], 'yes')
  assert.equal(metadata['apple-mobile-web-app-status-bar-style'], 'black-translucent')
  assert.equal(metadata['theme-color'].toLowerCase(), '#0f0f12')
  assert.deepEqual(await page.evaluate(() => {
    const style = getComputedStyle(document.body)
    return [style.backgroundColor, style.color]
  }), ['rgb(15, 15, 18)', 'rgb(245, 245, 247)'])

  const manage = button(page, '데이터 관리')
  await checkInsets(manage, top, maxY)
  await manage.tap()
  const dialog = page.getByRole('dialog')
  await dialog.waitFor()
  await checkControls(dialog, 1, 3)
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), songs, settings })),
  })
  await dialog.getByRole('radio').first().waitFor()
  await checkControls(dialog, 2, 4)
  await button(dialog, '닫기').tap()
  await search.fill('화면')
  await checkControls(page, 1, 6)
  const add = button(page, '곡 추가')
  await checkInsets(add, top, maxY)
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  assert.ok(await page.evaluate(() => window.scrollY > 100))
  await checkInsets(search, top, top + 80)
  await checkInsets(add, top, maxY)
  await add.tap()
  await page.locator('textarea').waitFor()
  await checkControls(page, 5, 2)
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await checkInsets(page.locator('header button'), top, top + 80)
  await checkInsets(page.locator('textarea'), top, maxY)
  await button(page, '취소').tap()
  await page.locator('a[data-song-id]').first().tap()
  const main = page.locator('main[aria-label="가사"]')
  await main.waitFor()
  await checkControls(page, 0, 9)
  await main.evaluate(el => { el.scrollTop = el.scrollHeight })
  assert.ok(await main.evaluate(el => el.scrollTop > 500))
  await checkInsets(page.locator('header button'), top, top + 80)
  await checkInsets(page.locator('footer button'), maxY - 90, maxY)
  const last = await main.locator('.lyric-line').last().boundingBox()
  const footer = await page.locator('footer').boundingBox()
  assert.ok(last.y >= top && last.y + last.height <= footer.y, '마지막 줄이 조작 바에 가려짐')
  await button(page, '곡 수정').tap()
  await page.locator('textarea').waitFor()
  await checkControls(page, 5, 2)
  await checkInsets(page.locator('header button'), top, top + 80)
}

const dir = await mkdtemp(join(tmpdir(), 'karaoke-mobile-'))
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
  browser = await loadPlaywright().chromium.launch()
  for (const size of [{ width: 320, height: 568, top: 24, bottom: 16 }, { width: 390, height: 844, top: 59, bottom: 34 }]) {
    const { width, height, top, bottom } = size
    const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true })
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    try {
      await checkViewport(page, origin, size)
      assert.deepEqual(errors, [])
      console.log('[통과] Chromium ' + width + '×' + height + ' 안전 영역 모의값 ' + top + '/' + bottom + 'px, 입력·터치 크기·다크 모드·iOS 메타')
    } finally {
      await page.close()
    }
  }
} finally {
  await browser?.close()
  await server?.close()
  await rm(dir, { recursive: true, force: true })
}
