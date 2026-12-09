#!/usr/bin/env node
/**
 * 노래방 가사 PWA · 서비스 워커 업데이트(빌드 A → 빌드 B) 검증 스크립트
 *
 * 실행: npm run verify:update   (= node scripts/verify-sw-update.mjs [옵션])
 *
 * 확인하는 업데이트 정책(vite.config.ts: registerType 'prompt', workbox.skipWaiting·clientsClaim false)
 * - 새 버전은 설치 후 대기하고, 이 앱의 탭과 설치형 앱 창이 모두 닫히면 다음 실행 때 활성화된다.
 *   (제어 중인 페이지가 있을 때의 동작이다. 첫 방문(미제어) 페이지만 열려 있을 때의 예외는 vite.config.ts 주석 참고.
 *   이 스크립트는 공통 준비에서 페이지를 제어 상태로 만든 뒤 확인한다)
 * - 가사를 읽는 중에는 새로고침도 스크롤 초기화도 없다. 업데이트 팝업도 skipWaiting 메시지도 없다.
 *
 * 흐름
 * 1. 임시 디렉터리에 빌드 A(현재 소스)와 빌드 B(src/documentTitle.ts의 APP_NAME만 '노래방 가사 B'로 바꾼 실제 새 배포)를
 *    Vite JS API로 만든다. 저장소 dist/는 건드리지 않는다.
 * 2. 127.0.0.1의 빈 포트에 Node 정적 서버를 띄운다. origin은 그대로 두고 제공 루트만 A → B로 바꾼다.
 * 3. 시나리오마다 새 브라우저 프로필에서 공통 준비를 한다.
 *    '/' 첫 방문 → 서비스 워커 activated → (제어되지 않으면) 온라인 새로고침 1회 → 저장값에 150줄 곡 추가 → 새로고침
 *    → 목록 카드로 뷰어 열기(pushState) → 가사 본문 1,350px 스크롤
 * 4. U1(자체 업데이트 경로): 서버를 B로 바꾸고 페이지에서 registration.update() → B가 대기하는 동안 열람 상태 유지
 *    → 대기 중 새 탭도 A → 탭만 모두 닫기(브라우저 유지) → 서버 종료·오프라인 → 새 탭에서 B로 150줄 열람
 * 5. U2(외부 업데이트 경로): 등록 후 61초 넘게 열람 → 서버를 B로 바꾸고 두 번째 탭에서 '/' 탐색(브라우저의 업데이트 확인)
 *    → 첫 탭 열람 유지·두 탭 모두 A → 브라우저 완전 종료 → 서버 종료 → 같은 프로필로 오프라인 재실행 → B로 150줄 열람
 *    탐색 뒤 30초 안에 대기 상태가 생기지 않으면 두 번째 탭에서 registration.update()로 보조하고, 이때 "탐색으로 발견"
 *    부분은 미검증으로 따로 남긴다.
 * 경로의 직접 증거: workbox-window는 업데이트를 외부로 판정한 분기에서만 자기 updatefound 리스너를 제거한다. 그 호출을
 * 기록해 U1에서는 없음, U2의 첫 탭에서는 있음을 확인한다. 대기 중인 워커가 B인지는 B 진입 번들이 업데이트 전에는
 * Cache Storage에 없다가 대기 중에는 있는지(B의 precache 설치)로 확인한다.
 * 항목마다 통과/실패/미검증과 관찰값을 출력하고, 실패가 하나라도 있으면 종료 코드 1로 끝난다.
 *
 * 전제 조건: scripts/verify-e2e.mjs와 같다(Node 20 이상, 전역 Playwright와 미리 설치된 Chromium,
 * `playwright install`은 실행하지 않음). 외부 네트워크는 필요 없다. U2가 61초 넘게 기다리므로 전체 2~3분 걸린다.
 * 끝나면(실패·Ctrl+C 포함) 서버·브라우저를 닫고 임시 디렉터리(빌드·프로필)를 지운다.
 *
 * 옵션
 *   --only=U1 | --only=U2  한 시나리오만 실행한다(나머지 시나리오 항목은 미검증으로 남는다)
 * 환경 변수
 *   VERIFY_UPDATE_CONFIG  A·B 빌드에 쓸 Vite 설정 파일(기본: 저장소의 vite.config.ts). 예전 정책과 비교하는 대조
 *                         실험용이다. 저장소에 임시 파일을 만들지 않도록 저장소 사본에서 실행한다: 임시 디렉터리에
 *                         src·public·scripts·index.html·package.json·tsconfig*.json·vite.config.ts를 복사하고
 *                         node_modules는 저장소의 것을 심볼릭 링크로 연결한 뒤, 대조용 설정 파일을 사본 안에 두고
 *                         사본의 scripts/verify-sw-update.mjs를 실행한다(빌드 기준 디렉터리는 스크립트 위치로 정해진다).
 *                         설정 파일은 vite-plugin-pwa 등을 자기 위치 기준으로 찾으므로 node_modules가 닿는 곳에 있어야 한다.
 *   E2E_SHOTS_DIR         스크린샷 디렉터리(기본: <OS 임시 디렉터리>/karaoke-update-shots). 390x844, deviceScaleFactor 1
 *   E2E_RESULTS_JSON      결과를 JSON으로도 저장할 파일 경로(선택)
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import http from 'node:http'
import { createRequire } from 'node:module'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// ───────────────────────── 설정 ─────────────────────────

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const HOST = '127.0.0.1'
const ARGS = process.argv.slice(2)
const ONLY = ARGS.find((a) => a.startsWith('--only='))?.slice('--only='.length).toUpperCase() ?? null
const CONFIG_FILE = process.env.VERIFY_UPDATE_CONFIG
  ? path.resolve(process.env.VERIFY_UPDATE_CONFIG)
  : path.join(ROOT, 'vite.config.ts')
const SHOTS_DIR = path.resolve(process.env.E2E_SHOTS_DIR || path.join(os.tmpdir(), 'karaoke-update-shots'))
const RESULTS_JSON = process.env.E2E_RESULTS_JSON ? path.resolve(process.env.E2E_RESULTS_JSON) : null

/** 앱이 곡 목록을 저장하는 localStorage 키(src/storage/songStorage.ts의 SONGS_STORAGE_KEY와 같아야 한다) */
const SONGS_KEY = 'karaoke.songs.v1'
/** 빌드 A의 앱 이름(src/documentTitle.ts의 APP_NAME)과, 빌드 B에서 바꿔 넣는 이름 */
const APP_NAME_A = '노래방 가사'
const APP_NAME_B = '노래방 가사 B'
const APP_NAME_SOURCE = (name) => `export const APP_NAME = '${name}'`
/** 가사를 읽던 위치(px). 검수자가 재현한 값 */
const SCROLL_TOP = 1350
/** workbox-window는 등록 후 60초가 지나 발견된 업데이트를 외부(isExternal) 업데이트로 본다. 그보다 길게 기다린다 */
const EXTERNAL_AFTER_MS = 61_000
/** 대기(waiting) 상태가 생기기를 기다리는 시간과, 생긴 뒤 새로고침 같은 후속 동작이 없는지 더 지켜보는 시간 */
const WAITING_TIMEOUT_MS = 30_000
const SETTLE_MS = 8_000

/** 150줄짜리 긴 가사 곡. 저장소의 유효성 규칙(제목·가사 필수, 필드 타입)을 지킨 고정 ID 곡이다 */
const LONG_SONG = (() => {
  const lines = []
  for (let i = 1; i <= 150; i += 1) {
    lines.push(i % 2 === 1 ? `${i}行目 夜の歌を口ずさむ` : `${i}번째 줄 요루노 우타오 쿠치즈사무`)
  }
  lines[149] = '150번째 마지막 줄 끝까지 읽음'
  return {
    id: 'verify-update-long-150',
    title: '업데이트 검증 150줄',
    artist: '',
    lyrics: lines.join('\n'),
    isFavorite: false,
    createdAt: 1767225600000,
    updatedAt: 1767225600000,
  }
})()
const LONG_FIRST_LINE = LONG_SONG.lyrics.split('\n')[0]
const LONG_LAST_LINE = LONG_SONG.lyrics.split('\n').at(-1)

/** 휴대폰 화면(390x844, deviceScaleFactor 1). verify-e2e.mjs와 같다 */
const MOBILE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
  locale: 'ko-KR',
}

/**
 * 모든 문서에 앱보다 먼저 넣는 스크립트. 등록·업데이트 동작 자체는 바꾸지 않고 시각만 남긴다.
 * - navigator.serviceWorker.register가 끝난 시각(performance.now)을 window.__verifyRegisteredAt에 남긴다.
 *   workbox-window도 같은 시점을 등록 시각으로 기록하므로 "등록 후 몇 초 뒤에 업데이트가 발견됐는지"를 같은 기준으로 잴 수 있다.
 * - registration의 'updatefound' 리스너가 처음 제거된 시각(등록 후 ms)을 window.__verifyUpdatefoundRemovedAt에 남긴다.
 *   workbox-window는 발견한 업데이트를 외부(isExternal)로 판정한 분기에서만 자기 updatefound 리스너를 제거한다
 *   (앱과 이 스크립트는 제거하지 않는다). 그래서 이 값이 있으면 외부 분기를 실제로 탔다는 직접 증거가 된다.
 */
const REGISTER_SPY = `(() => {
  if (!('serviceWorker' in navigator)) return;
  const proto = ServiceWorkerContainer.prototype;
  const register = proto.register;
  proto.register = function (...args) {
    const promise = register.apply(this, args);
    promise.then(() => { window.__verifyRegisteredAt = performance.now(); }, () => {});
    return promise;
  };
  if (typeof ServiceWorkerRegistration === 'undefined') return;
  const regProto = ServiceWorkerRegistration.prototype;
  const removeListener = regProto.removeEventListener;
  regProto.removeEventListener = function (type, ...rest) {
    if (type === 'updatefound' && window.__verifyUpdatefoundRemovedAt === undefined) {
      window.__verifyUpdatefoundRemovedAt = performance.now() - (window.__verifyRegisteredAt ?? 0);
    }
    return removeListener.call(this, type, ...rest);
  };
})();`

// ───────────────────────── 결과 기록 ─────────────────────────

/** @type {Map<string, {id: string, name: string, parts: {ok: boolean|null|'blocked', text: string}[]}>} */
const checks = new Map()
const screenshots = []

function defineCheck(id, name) {
  checks.set(id, { id, name, parts: [] })
}
defineCheck('B1', 'A/B 빌드(임시 디렉터리): index JS 파일명·sw.js의 index.html revision이 다르고 마커는 B에만')
defineCheck('B2', '빌드 산출물의 업데이트 정책: sw.js에 clientsClaim 호출 없음, skipWaiting()은 SKIP_WAITING 메시지 핸들러 안에만, 등록 코드의 자동 업데이트 플래그 "false"')
defineCheck('U1', 'U1 자체 업데이트 경로(등록 직후 registration.update): 열람 중 문서·스크롤 1,350px·제목·controller 유지, B는 대기')
defineCheck('U1R', 'U1 이어서: 이 앱의 탭만 모두 닫기(브라우저 유지) → 서버 종료·오프라인 → 새 탭에서 B로 150줄 열람')
defineCheck('U2', 'U2 외부 업데이트 경로(등록 61초 뒤 두 번째 탭 탐색): 첫 탭 문서·스크롤 유지, 두 탭 모두 A, B는 대기')
defineCheck('U2R', 'U2 이어서: 브라우저 완전 종료(context.close) → 서버 종료 → 같은 프로필로 오프라인 재실행 → B로 150줄 열람')
defineCheck('N', '모든 단계: 외부 요청 0건·페이지 예외 0건·콘솔 에러 0건')
defineCheck('S', '설치형 앱 창(standalone)에서 같은 흐름')
defineCheck('C', '정리: 서버 포트 닫힘·브라우저 종료·임시 디렉터리(빌드·프로필) 삭제')

function addPart(id, ok, text) {
  checks.get(id).parts.push({ ok, text })
  const mark = ok === true ? 'OK' : ok === false ? 'X ' : ok === 'blocked' ? '--' : '··'
  console.log(`  [${id}][${mark}] ${text}`)
}
const info = (id, text) => addPart(id, null, text)
const blocked = (id, text) => addPart(id, 'blocked', text)
function expectThat(id, cond, text) {
  addPart(id, Boolean(cond), text)
  return Boolean(cond)
}
function statusOf(check) {
  if (check.parts.some((p) => p.ok === false)) return '실패'
  if (check.parts.some((p) => p.ok === 'blocked')) return '미검증'
  if (check.parts.some((p) => p.ok === true)) return '통과'
  return '미검증'
}
/** 단계 하나를 실행한다. 예외는 그 항목의 실패로 기록하고 false를 돌려준다(다음 단계로 넘어간다) */
async function guard(id, fn) {
  try {
    const value = await fn()
    return value === undefined ? true : value
  } catch (err) {
    addPart(id, false, `예외: ${errMsg(err)}`)
    return false
  }
}

// ───────────────────────── 공통 도구 ─────────────────────────

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const fmt = (value) => JSON.stringify(value)
const secs = (ms) => (typeof ms === 'number' ? `${(ms / 1000).toFixed(1)}s` : '?')
const stripAnsi = (text) => text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')

function errMsg(err) {
  return stripAnsi(String(err?.message ?? err))
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 4)
    .join(' | ')
}
async function waitUntil(fn, timeoutMs, intervalMs = 100) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await fn()) return true
    await sleep(intervalMs)
  }
  return Boolean(await fn())
}

/** 전역 Playwright를 불러온다(scripts/verify-e2e.mjs와 같은 순서로 찾는다) */
function loadPlaywright() {
  const require = createRequire(import.meta.url)
  const tried = []
  try {
    return require('playwright')
  } catch (err) {
    tried.push(`require('playwright'): ${err.code ?? err.message}`)
  }
  const dirs = (process.env.NODE_PATH ?? '').split(path.delimiter).filter(Boolean)
  try {
    dirs.push(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim())
  } catch (err) {
    tried.push(`npm root -g: ${err.message}`)
  }
  for (const dir of dirs) {
    const candidate = path.join(dir, 'playwright')
    try {
      return require(candidate)
    } catch (err) {
      tried.push(`${candidate}: ${err.code ?? err.message}`)
    }
  }
  throw new Error(
    `Playwright를 찾지 못했습니다. 전역 설치(npm i -g playwright)와 NODE_PATH를 확인하세요.\n  ${tried.join('\n  ')}`,
  )
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.on('error', reject)
    server.listen(0, HOST, () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

function isPortOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: HOST, port })
    socket.setTimeout(1000)
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('timeout', () => {
      socket.destroy()
      resolve(false)
    })
    socket.once('error', () => resolve(false))
  })
}

// ───────────────────────── 임시 디렉터리·정리 ─────────────────────────

/** 빌드 A·B와 브라우저 프로필을 담는 임시 디렉터리. 어떤 식으로 끝나든 지운다 */
let TMP_ROOT = null
const servers = []
const openContexts = new Set()

function removeTempSync() {
  if (TMP_ROOT && existsSync(TMP_ROOT)) rmSync(TMP_ROOT, { recursive: true, force: true })
}
process.on('exit', removeTempSync)
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.once(signal, () => {
    console.error(`\n${signal} 수신: 브라우저·서버를 닫고 임시 디렉터리를 지웁니다`)
    const contexts = [...openContexts].map((c) => c.close().catch(() => {}))
    Promise.race([Promise.all([...contexts, ...servers.map((s) => s.stop())]), sleep(5000)]).finally(() => process.exit(130))
  })
}

// ───────────────────────── 빌드 A·B ─────────────────────────

/**
 * fn을 실행하는 동안 OS 임시 디렉터리(os.tmpdir())를 dir로 바꾼다. workbox-build(generateSW)는 sw.js를 묶을 때
 * 임시 디렉터리에 파일을 만들고 지우지 않으므로, TMP_ROOT 안을 쓰게 해 이 스크립트가 끝날 때 함께 지운다.
 */
async function withTempDirInside(dir, fn) {
  mkdirSync(dir, { recursive: true })
  const names = ['TMPDIR', 'TMP', 'TEMP']
  const saved = names.map((name) => [name, process.env[name]])
  for (const name of names) process.env[name] = dir
  try {
    return await fn()
  } finally {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
}

/** 저장소 설정 파일 그대로(A) 또는 앱 이름만 바꾼 소스로(B) 임시 디렉터리에 빌드한다 */
async function buildVariant(label, outDir) {
  const { build } = await import('vite')
  let replaced = 0
  const plugins =
    label === 'B'
      ? [
          {
            // 실제 새 배포를 흉내 낸다: 화면(목록 헤더·문서 제목)에 보이는 앱 이름만 바꾼다
            name: 'verify-update-build-b',
            enforce: 'pre',
            transform(code, id) {
              if (!id.replace(/\\/g, '/').split('?')[0].endsWith('/src/documentTitle.ts')) return null
              const next = code.replace(APP_NAME_SOURCE(APP_NAME_A), APP_NAME_SOURCE(APP_NAME_B))
              if (next === code) return null
              replaced += 1
              return { code: next, map: null }
            },
          },
        ]
      : []
  const started = Date.now()
  await build({
    root: ROOT,
    configFile: CONFIG_FILE,
    plugins,
    build: { outDir, emptyOutDir: true },
    logLevel: 'warn',
  })
  if (label === 'B' && replaced !== 1) {
    throw new Error(`빌드 B: src/documentTitle.ts에서 "${APP_NAME_SOURCE(APP_NAME_A)}"를 찾지 못함(바꾼 횟수 ${replaced})`)
  }
  return { label, ms: Date.now() - started, ...inspectBuild(outDir) }
}

/** 빌드 결과에서 진입 JS·sw.js·index.html revision·마커가 든 파일을 읽는다 */
function inspectBuild(dir) {
  const indexHtml = readFileSync(path.join(dir, 'index.html'), 'utf8')
  const entry = indexHtml.match(/<script type="module"[^>]*\ssrc="\/(assets\/index-[^"]+\.js)"/)?.[1] ?? null
  const sw = readFileSync(path.join(dir, 'sw.js'), 'utf8')
  const indexRevision = sw.match(/\{url:"index\.html",revision:"([^"]+)"\}/)?.[1] ?? null
  const textFiles = listFiles(dir).filter((f) => /\.(js|html|css|webmanifest|json)$/.test(f))
  const markerFiles = textFiles.filter((f) => readFileSync(path.join(dir, f), 'utf8').includes(APP_NAME_B))
  const entryJs = entry ? readFileSync(path.join(dir, entry), 'utf8') : ''
  return { dir, entry, entryJs, sw, indexRevision, markerFiles }
}

function listFiles(dir, prefix = '') {
  return readdirSync(dir).flatMap((name) => {
    const rel = prefix ? `${prefix}/${name}` : name
    return statSync(path.join(dir, name)).isDirectory() ? listFiles(path.join(dir, name), rel) : [rel]
  })
}

/**
 * 업데이트 정책을 빌드 산출물에서 직접 읽는다.
 * - sw.js: clientsClaim() 호출 수, skipWaiting() 호출 수와 그 호출이 SKIP_WAITING 메시지 핸들러 안에 있는지
 * - 등록 코드(vite-plugin-pwa의 registerSW): "__SW_AUTO_UPDATE__"·"__SW_SELF_DESTROYING__" 자리에 빌드 때 들어간 값
 */
function inspectPolicy(b) {
  const clientsClaimCalls = (b.sw.match(/clientsClaim\s*\(/g) ?? []).length
  const skipWaitingCalls = (b.sw.match(/skipWaiting\s*\(/g) ?? []).length
  const handler =
    b.sw.match(
      /self\.addEventListener\(\s*["']message["']\s*,\s*\(?[\w$]+\)?\s*=>\s*\{?[^{}]*["']SKIP_WAITING["'][^{}]*self\.skipWaiting\(\)[^{}]*\}?\s*\)/,
    )?.[0] ?? null
  const flag = b.entryJs.match(/([\w$]+)=(["'`])(true|false)\2,([\w$]+)=(["'`])(true|false)\5,[\w$]+=\1===(["'`])true\7/)
  return {
    clientsClaimCalls,
    skipWaitingCalls,
    handler,
    autoUpdate: flag?.[3] ?? null,
    selfDestroying: flag?.[6] ?? null,
    flagSnippet: flag?.[0] ?? null,
    hasRegisterCode: b.entryJs.includes('messageSkipWaiting') && b.entryJs.includes('/sw.js'),
  }
}

// ───────────────────────── 정적 서버(제공 루트 전환) ─────────────────────────

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json; charset=utf-8',
}

/**
 * 127.0.0.1의 빈 포트에 정적 서버를 띄운다. origin은 그대로 두고 setRoot로 제공 루트(빌드 A·B)를 바꾼다.
 * '/'는 index.html, 모든 응답은 Cache-Control: no-cache. 요청마다 그때의 루트 이름을 기록한다.
 */
async function startSwitchableServer(scenario, root, rootLabel) {
  const port = await getFreePort()
  const sockets = new Set()
  const state = { scenario, port, origin: `http://${HOST}:${port}`, root, rootLabel, switchedAt: null, log: [], stopped: null }
  const server = http.createServer(async (req, res) => {
    const servedFrom = state.rootLabel
    let pathname
    try {
      pathname = decodeURIComponent(new URL(req.url, state.origin).pathname)
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' }).end('Bad Request')
      return
    }
    if (pathname.endsWith('/')) pathname += 'index.html'
    const file = path.resolve(state.root, `.${pathname}`)
    const inside = file.startsWith(state.root + path.sep)
    const body = inside && (req.method === 'GET' || req.method === 'HEAD') ? await readFile(file).catch(() => null) : null
    state.log.push({ at: Date.now(), root: servedFrom, method: req.method, path: pathname, status: body ? 200 : 404 })
    if (!body) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' }).end('Not Found')
      return
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-cache',
    })
    res.end(req.method === 'HEAD' ? undefined : body)
  })
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, HOST, resolve)
  })
  state.setRoot = (nextRoot, nextLabel) => {
    state.root = nextRoot
    state.rootLabel = nextLabel
    state.switchedAt = Date.now()
  }
  state.stop = async () => {
    if (!state.stopped) {
      state.stopped = new Promise((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections?.()
        for (const socket of sockets) socket.destroy()
      }).then(async () => ({ portOpen: await isPortOpen(port) }))
    }
    return state.stopped
  }
  servers.push(state)
  return state
}

/** 서버 기록 중 루트 B에서 내준 요청을 "경로 횟수"로 요약한다 */
function describeServed(log, root) {
  const counts = new Map()
  for (const e of log.filter((x) => x.root === root)) counts.set(`${e.path}(${e.status})`, (counts.get(`${e.path}(${e.status})`) ?? 0) + 1)
  return counts.size === 0 ? '없음' : [...counts].map(([p, n]) => `${p}×${n}`).join(', ')
}

// ───────────────────────── 브라우저 도구 ─────────────────────────

/** 컨텍스트의 모든 요청(페이지·서비스 워커)과 페이지 콘솔·예외를 단계(phase)별로 모은다 */
function createMonitor(scenario, origin) {
  const attached = new WeakSet()
  const monitor = {
    scenario,
    origin,
    phase: 'init',
    requests: [],
    console: [],
    pageErrors: [],
    attachContext(context) {
      context.on('request', (req) =>
        monitor.requests.push({
          phase: monitor.phase,
          url: req.url(),
          external: isExternal(req.url(), origin),
          fromServiceWorker: Boolean(req.serviceWorker?.()),
        }),
      )
      for (const page of context.pages()) monitor.attachPage(page)
      context.on('page', (page) => monitor.attachPage(page))
    },
    attachPage(page) {
      if (attached.has(page)) return
      attached.add(page)
      page.on('console', (msg) => {
        if (msg.type() === 'error' || msg.type() === 'warning') {
          monitor.console.push({ phase: monitor.phase, type: msg.type(), text: msg.text(), url: msg.location()?.url })
        }
      })
      page.on('pageerror', (err) => monitor.pageErrors.push({ phase: monitor.phase, text: String(err?.message ?? err) }))
    },
  }
  return monitor
}

function isExternal(url, origin) {
  if (/^(data|blob|about|chrome|chrome-extension|devtools):/.test(url)) return false
  try {
    return new URL(url).origin !== origin
  } catch {
    return true
  }
}

async function launchProfile(chromium, profileDir, monitor, extra = {}) {
  const context = await chromium.launchPersistentContext(profileDir, { ...MOBILE, ...extra })
  openContexts.add(context)
  context.on('close', () => openContexts.delete(context))
  context.setDefaultTimeout(15_000)
  context.setDefaultNavigationTimeout(60_000)
  await context.addInitScript(REGISTER_SPY)
  monitor.attachContext(context)
  return context
}

async function shot(page, name) {
  const file = path.join(SHOTS_DIR, name)
  await page.screenshot({ path: file })
  screenshots.push(file)
  return file
}

/** 목록 화면(빌드 A 또는 B의 앱 이름 제목 + 곡 카드)이 나올 때까지 기다린다 */
async function waitForList(page, timeout = 15_000) {
  await page.waitForFunction(
    (names) => {
      const h1 = document.querySelector('header h1')
      return h1 !== null && names.includes(h1.textContent.trim()) && document.querySelector('a[data-song-id]') !== null
    },
    [APP_NAME_A, APP_NAME_B],
    { timeout },
  )
}

/** 서비스 워커가 activated가 될 때까지 기다리고, 현재 페이지가 제어되는지(최대 5초) 확인한다 */
async function waitForActivatedServiceWorker(page, timeoutMs = 20_000) {
  const state = await page.evaluate(async (timeoutMs) => {
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs))
    const reg = await Promise.race([navigator.serviceWorker.ready, timeout])
    if (!reg) return null
    const sw = reg.active
    if (sw.state !== 'activated') {
      await Promise.race([
        new Promise((resolve) => sw.addEventListener('statechange', () => sw.state === 'activated' && resolve())),
        timeout,
      ])
    }
    return sw.state
  }, timeoutMs)
  const controlled = await page
    .waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 5000 })
    .then(() => true, () => false)
  return { state: state ?? '없음', controlled }
}

/** 목록 화면에서 앱 이름·문서 제목·진입 번들·카드·서비스 워커 상태를 읽는다 */
async function readList(page) {
  return page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration()
    return {
      h1: document.querySelector('header h1')?.textContent.trim() ?? null,
      title: document.title,
      entry: document.querySelector('script[type="module"][src]')?.getAttribute('src') ?? null,
      cards: Array.from(document.querySelectorAll('a[data-song-id]')).map((a) => a.dataset.songId),
      controlled: navigator.serviceWorker.controller !== null,
      reg: reg
        ? { active: reg.active?.state ?? null, waiting: reg.waiting?.state ?? null, installing: reg.installing?.state ?? null }
        : null,
    }
  })
}

/**
 * 열람 중인 탭(뷰어)의 문서·스크롤·서비스 워커 상태를 읽는다.
 * cacheUrl을 주면 그 주소가 Cache Storage에 있는지(cached)도 읽는다. B 진입 번들을 주면 B의 precache 설치 여부가 된다.
 */
async function readReader(page, cacheUrl = null) {
  return page.evaluate(async (cacheUrl) => {
    const main = document.querySelector('main[aria-label="가사"]')
    const reg = await navigator.serviceWorker.getRegistration()
    const controller = navigator.serviceWorker.controller
    return {
      cached: cacheUrl === null ? null : Boolean(await caches.match(cacheUrl)),
      externalBranchAt: window.__verifyUpdatefoundRemovedAt ?? null,
      marker: window.__docMarker ?? null,
      timeOrigin: performance.timeOrigin,
      href: location.href,
      title: document.title,
      header: document.querySelector('header h1')?.textContent.trim() ?? null,
      scrollTop: main ? main.scrollTop : null,
      entry: document.querySelector('script[type="module"][src]')?.getAttribute('src') ?? null,
      controllerSame: controller !== null && window.__verifyController !== undefined && controller === window.__verifyController,
      controllerChanges: window.__verifyControllerChanges ?? null,
      sinceRegister: typeof window.__verifyRegisteredAt === 'number' ? performance.now() - window.__verifyRegisteredAt : null,
      updateFoundAfterRegister: window.__verifyUpdateFoundAfterRegister ?? null,
      reg: reg
        ? { active: reg.active?.state ?? null, waiting: reg.waiting?.state ?? null, installing: reg.installing?.state ?? null }
        : null,
    }
  }, cacheUrl)
}

/**
 * 열람 중인 문서에 표식을 남긴다: 문서 표식(난수), 지금의 controller, controllerchange 횟수,
 * 등록에서 updatefound까지 걸린 시간. 문서가 다시 로드되면 이 값들이 모두 사라진다. cacheUrl은 readReader와 같다.
 */
async function markReader(page, cacheUrl = null) {
  await page.evaluate(async () => {
    window.__docMarker = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2)
    window.__verifyController = navigator.serviceWorker.controller
    window.__verifyControllerChanges = 0
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      window.__verifyControllerChanges += 1
    })
    const reg = await navigator.serviceWorker.getRegistration()
    reg?.addEventListener('updatefound', () => {
      if (window.__verifyUpdateFoundAfterRegister === undefined) {
        window.__verifyUpdateFoundAfterRegister = performance.now() - window.__verifyRegisteredAt
      }
    })
  })
  return readReader(page, cacheUrl)
}

/**
 * registration.waiting(state installed)이 생길 때까지 기다린다.
 * 그 전에 문서가 다시 로드되면(marker가 사라지거나 화면이 B로 바뀌면) 바로 멈춘다. A의 문서는 B를 보여 줄 수 없으므로
 * 화면이 B라면 대기 없이 B가 활성화되어 문서가 바뀐 것이다.
 */
async function pollUntilWaiting(page, { marker = null, timeoutMs }) {
  const started = Date.now()
  let last = null
  while (Date.now() - started < timeoutMs) {
    try {
      last = await page.evaluate(async (nameB) => {
        const reg = await navigator.serviceWorker.getRegistration()
        return {
          marker: window.__docMarker ?? null,
          showsB: document.title === nameB || document.title.endsWith(` - ${nameB}`),
          active: reg?.active?.state ?? null,
          waiting: reg?.waiting?.state ?? null,
          installing: reg?.installing?.state ?? null,
        }
      }, APP_NAME_B)
      const result = (fields) => ({ waiting: false, reloaded: false, showsB: last.showsB, ms: Date.now() - started, last, ...fields })
      if (last.waiting === 'installed') return result({ waiting: true })
      if ((marker !== null && last.marker !== marker) || last.showsB) return result({ reloaded: true })
    } catch {
      // 문서가 바뀌는 중이면 실행 컨텍스트가 사라질 수 있다. 다음 회차에 다시 읽는다
    }
    await sleep(200)
  }
  return { waiting: false, reloaded: false, showsB: Boolean(last?.showsB), ms: Date.now() - started, last }
}

function describeNoWaiting(w) {
  if (!w.reloaded) return `${secs(w.ms)} 안에 생기지 않음`
  return w.showsB ? '생기지 않고 문서가 B로 다시 로드됨(대기 없이 B가 바로 활성화)' : '생기기 전에 문서가 다시 로드됨'
}

/**
 * 이 origin의 서비스 워커 버전 상태를 CDP(ServiceWorker 도메인)로 읽는다. 페이지가 이 앱의 문서가 아니어도
 * (about:blank) 읽을 수 있어서, 앱 탭이 하나도 없을 때의 상태를 볼 수 있다. waitActivatedMs를 주면 가장 최근
 * 버전이 activated가 될 때까지 그만큼 기다린다. 버전 ID가 작을수록 먼저 설치된 버전이다.
 * responseTime은 그 버전의 sw.js 응답을 받은 시각(ms)으로, 서버를 B로 바꾼 시각과 비교해 A·B를 가른다.
 */
async function readServiceWorkerVersions(context, page, origin, { waitActivatedMs = 0 } = {}) {
  let cdp
  try {
    cdp = await context.newCDPSession(page)
    const registrations = new Map()
    const versions = new Map()
    cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => {
      for (const r of e.registrations) registrations.set(r.registrationId, r)
    })
    cdp.on('ServiceWorker.workerVersionUpdated', (e) => {
      for (const v of e.versions) versions.set(v.versionId, v)
    })
    await cdp.send('ServiceWorker.enable')
    const list = () => {
      const ids = new Set(
        [...registrations.values()].filter((r) => r.scopeURL.startsWith(origin) && !r.isDeleted).map((r) => r.registrationId),
      )
      return [...versions.values()]
        .filter((v) => ids.has(v.registrationId))
        .sort((a, b) => Number(a.versionId) - Number(b.versionId))
        .map((v) => ({
          id: v.versionId,
          status: v.status,
          clients: (v.controlledClients ?? []).length,
          responseTime: typeof v.scriptResponseTime === 'number' && v.scriptResponseTime > 0 ? v.scriptResponseTime * 1000 : null,
        }))
    }
    await waitUntil(() => list().length > 0, 3000)
    if (waitActivatedMs > 0) await waitUntil(() => list().at(-1)?.status === 'activated', waitActivatedMs)
    return { versions: list() }
  } catch (err) {
    return { error: errMsg(err) }
  } finally {
    await cdp?.detach().catch(() => {})
  }
}

/** 버전 목록을 "#1=B installed(제어 중인 문서 0개)"처럼 적는다. switchedAt(서버를 B로 바꾼 시각) 뒤에 받은 sw.js면 B다 */
function describeVersions(result, switchedAt) {
  if (result.error) return `읽지 못함(${result.error})`
  if (result.versions.length === 0) return '버전 없음'
  const label = (v) => (v.responseTime === null || switchedAt === null ? '?' : v.responseTime >= switchedAt ? 'B' : 'A')
  return result.versions.map((v) => `#${v.id}=${label(v)} ${v.status}(제어 중인 문서 ${v.clients}개)`).join(', ')
}

/** 뷰어의 150줄 가사 본문(가장 안쪽에서 첫 줄을 담은 요소)을 읽는다 */
async function readLongViewer(page) {
  return page.evaluate((firstLine) => {
    const main = document.querySelector('main[aria-label="가사"]')
    const holders = main ? Array.from(main.querySelectorAll('*')).filter((el) => el.textContent.includes(firstLine)) : []
    const el = holders.at(-1) ?? null
    return {
      hash: location.hash,
      header: document.querySelector('header h1')?.textContent.trim() ?? null,
      title: document.title,
      text: el?.textContent ?? null,
      plainText: el ? el.children.length === 0 : null,
    }
  }, LONG_FIRST_LINE)
}

/** 가사 본문을 끝까지 내리고 마지막 줄이 본문 영역 안에 보이는지 잰다 */
async function scrollLyricsToEnd(page) {
  return page.evaluate(async (lastLine) => {
    const main = document.querySelector('main[aria-label="가사"]')
    main.scrollTop = main.scrollHeight
    await new Promise((resolve) => setTimeout(resolve, 100))
    const el = Array.from(main.querySelectorAll('*')).filter((x) => x.textContent.includes(lastLine)).at(-1)
    const text = el.firstChild
    const idx = text.textContent.lastIndexOf(lastLine)
    const range = document.createRange()
    range.setStart(text, idx)
    range.setEnd(text, idx + lastLine.length)
    const line = range.getBoundingClientRect()
    const box = main.getBoundingClientRect()
    return {
      scrollTop: Math.round(main.scrollTop),
      max: main.scrollHeight - main.clientHeight,
      atBottom: main.scrollTop + main.clientHeight >= main.scrollHeight - 2,
      lastLineVisible: line.height > 0 && line.top >= box.top && line.bottom <= box.bottom,
      lastLineTop: Math.round(line.top),
      mainBottom: Math.round(box.bottom),
    }
  }, LONG_LAST_LINE)
}

// ───────────────────────── 시나리오 공통 ─────────────────────────

/**
 * 공통 준비(a~e). 성공하면 true.
 * b. '/' 첫 방문 → 서비스 워커 activated → 제어되지 않으면 온라인 새로고침 1회 → 제어 확인
 * c. 저장값에 150줄 곡 추가 → 새로고침  d. 목록 카드 클릭으로 뷰어(pushState)  e. 가사 본문 1,350px 스크롤
 */
async function prepareReading(id, page, server, monitor, builds) {
  return guard(id, async () => {
    monitor.phase = `${id}-first-visit`
    await page.goto(`${server.origin}/`)
    await waitForList(page)
    let sw = await waitForActivatedServiceWorker(page)
    const controlledOnFirstVisit = sw.controlled
    if (!sw.controlled) {
      await page.reload()
      await waitForList(page)
      sw = await waitForActivatedServiceWorker(page)
    }
    const list = await readList(page)
    if (
      !expectThat(
        id,
        sw.state === 'activated' && sw.controlled && list.h1 === APP_NAME_A && list.entry === `/${builds.A.entry}`,
        `준비: '/' 첫 방문 → 서비스 워커 ${sw.state}, ` +
          `${controlledOnFirstVisit ? '첫 방문에서 바로 제어됨' : `첫 방문 제어 없음 → 온라인 새로고침 1회 후 제어=${sw.controlled}`}, ` +
          `헤더 "${list.h1}", 번들 ${list.entry}(A)`,
      )
    ) {
      return false
    }

    monitor.phase = `${id}-add-song`
    const stored = await page.evaluate(
      ([key, song]) => {
        const store = JSON.parse(localStorage.getItem(key))
        store.songs.push(song)
        localStorage.setItem(key, JSON.stringify(store))
        return store.songs.map((s) => s.id)
      },
      [SONGS_KEY, LONG_SONG],
    )
    await page.reload()
    await waitForList(page)
    const withSong = await readList(page)
    if (
      !expectThat(
        id,
        withSong.cards.includes(LONG_SONG.id) && withSong.controlled,
        `준비: 저장값(${SONGS_KEY})에 150줄 곡 추가 ${fmt(stored)} → 새로고침 → 카드 ${fmt(withSong.cards)}, 제어=${withSong.controlled}`,
      )
    ) {
      return false
    }

    monitor.phase = `${id}-open-song`
    await page.locator(`a[data-song-id="${LONG_SONG.id}"]`).click()
    await page.getByRole('main', { name: '가사' }).waitFor()
    const scrolled = await page.evaluate(async (top) => {
      const main = document.querySelector('main[aria-label="가사"]')
      main.scrollTop = top
      await new Promise((resolve) => setTimeout(resolve, 100))
      return {
        hash: location.hash,
        fromList: window.history.state?.fromList === true,
        header: document.querySelector('header h1')?.textContent.trim() ?? null,
        scrollTop: main.scrollTop,
        max: main.scrollHeight - main.clientHeight,
      }
    }, SCROLL_TOP)
    return expectThat(
      id,
      scrolled.hash === `#/song/${LONG_SONG.id}` && scrolled.fromList && scrolled.scrollTop === SCROLL_TOP,
      `준비: 카드 클릭 → 뷰어 ${scrolled.hash}(pushState, history.state.fromList=${scrolled.fromList}), 제목 "${scrolled.header}", ` +
        `가사 본문 scrollTop ${scrolled.scrollTop}/${scrolled.max}`,
    )
  })
}

/**
 * 열람하던 문서가 그대로인지(새로고침·스크롤 초기화·controller 교체 없음, B는 대기) 확인한다.
 * before·after는 B 진입 번들(bEntry)을 cacheUrl로 넘겨 읽은 값이어야 한다. 대기 중인 워커가 B인지는
 * B 번들이 업데이트 전에는 Cache Storage에 없다가 대기 중에는 있는지(B의 precache 설치)로 본다.
 */
function checkReaderKept(id, before, after, loads, { titleA, bEntry }) {
  const sameDoc = after.marker !== null && after.marker === before.marker && after.timeOrigin === before.timeOrigin && loads === 0
  expectThat(
    id,
    sameDoc,
    `${sameDoc ? '문서 재로드 없음' : '문서 재로드됨'}: 표식 ${after.marker === before.marker ? '같음' : `사라짐(${after.marker ?? '없음'})`}, ` +
      `timeOrigin ${before.timeOrigin} → ${after.timeOrigin}, 메인 프레임 load 이벤트 ${loads}회`,
  )
  expectThat(id, after.href === before.href, `주소 유지: ${before.href} → ${after.href}`)
  expectThat(id, after.scrollTop === SCROLL_TOP, `가사 본문 scrollTop ${before.scrollTop} → ${after.scrollTop}`)
  expectThat(
    id,
    after.title === titleA && !after.title.includes(APP_NAME_B),
    `document.title "${after.title}"(A의 제목 "${titleA}"과 같음=${after.title === titleA}), 번들 ${after.entry}`,
  )
  expectThat(
    id,
    after.controllerSame && after.controllerChanges === 0,
    `controller 그대로=${after.controllerSame}, ` +
      `${after.controllerChanges === null ? 'controllerchange 기록 없음(문서가 바뀜)' : `controllerchange ${after.controllerChanges}회`}`,
  )
  expectThat(
    id,
    after.reg?.active === 'activated' && after.reg?.waiting === 'installed',
    `registration: active ${after.reg?.active ?? '없음'}, waiting ${after.reg?.waiting ?? '없음'}${after.reg?.waiting === 'installed' ? '(B 대기 중)' : ''}`,
  )
  expectThat(
    id,
    after.reg?.waiting === 'installed' && before.cached === false && after.cached === true,
    `대기 중인 워커가 B인지: waiting ${after.reg?.waiting ?? '없음'}, ` +
      `Cache Storage의 B 번들 /${bEntry} 업데이트 전 ${before.cached} → 확인 시점 ${after.cached}(B의 precache 설치)`,
  )
}

/** 재실행한 페이지가 B인지 확인하고, 150줄 곡을 열어 원문과 끝 줄까지 확인한다 */
async function checkRelaunchedB(id, page, response, builds, shotPrefix) {
  await waitForList(page)
  const list = await readList(page)
  const isB = list.h1 === APP_NAME_B && list.title === APP_NAME_B && list.entry === `/${builds.B.entry}`
  expectThat(
    id,
    isB && response?.fromServiceWorker() === true,
    `오프라인 '/' → 헤더 "${list.h1}", document.title "${list.title}", 번들 ${list.entry}(B=${list.entry === `/${builds.B.entry}`}), ` +
      `서비스 워커 응답=${response?.fromServiceWorker()}, 카드 ${list.cards.length}개`,
  )
  expectThat(
    id,
    list.controlled && list.reg?.active === 'activated' && list.reg?.waiting === null,
    `registration: active ${list.reg?.active ?? '없음'}, waiting ${list.reg?.waiting ?? '없음'}, 제어=${list.controlled}`,
  )
  const cache = await page.evaluate(
    async ([a, b]) => ({ a: Boolean(await caches.match(a)), b: Boolean(await caches.match(b)) }),
    [`/${builds.A.entry}`, `/${builds.B.entry}`],
  )
  info(id, `Cache Storage: B 번들 있음=${cache.b}, A 번들 남음=${cache.a}(B가 활성화되며 이전 precache 항목을 정리)`)
  await shot(page, `${shotPrefix}-2-relaunch-B-list.png`)

  await page.locator(`a[data-song-id="${LONG_SONG.id}"]`).click()
  await page.getByRole('main', { name: '가사' }).waitFor()
  const v = await readLongViewer(page)
  const lineCount = v.text === null ? 0 : v.text.split('\n').length
  expectThat(
    id,
    v.text === LONG_SONG.lyrics && v.plainText && v.header === LONG_SONG.title && v.title === `${LONG_SONG.title} - ${APP_NAME_B}`,
    `B에서 150줄 곡 열기: 제목 "${v.header}", document.title "${v.title}", 본문 ${lineCount}줄, 원문과 정확히 같음=${v.text === LONG_SONG.lyrics}`,
  )
  const end = await scrollLyricsToEnd(page)
  expectThat(
    id,
    end.atBottom && end.lastLineVisible,
    `끝까지 스크롤: scrollTop ${end.scrollTop}/${end.max}, 마지막 줄 "${LONG_LAST_LINE}" 보임=${end.lastLineVisible}` +
      `(top ${end.lastLineTop} ≤ 본문 하단 ${end.mainBottom})`,
  )
  await shot(page, `${shotPrefix}-3-relaunch-B-lyrics.png`)
}

// ───────────────────────── U1: 자체 업데이트 경로, 탭만 닫기 ─────────────────────────

async function scenarioU1(chromium, builds, monitors) {
  const server = await startSwitchableServer('U1', builds.A.dir, 'A')
  const monitor = createMonitor('U1', server.origin)
  monitors.push(monitor)
  const profileDir = mkdtempSync(path.join(TMP_ROOT, 'profile-U1-'))
  const context = await launchProfile(chromium, profileDir, monitor)
  try {
    info('U1', `서버 ${server.origin}(제공 루트 A), 새 프로필로 launchPersistentContext(390x844, isMobile)`)
    const reader = context.pages()[0] ?? (await context.newPage())
    if (!(await prepareReading('U1', reader, server, monitor, builds))) {
      blocked('U1R', '공통 준비가 끝나지 않아 실행하지 못함')
      return
    }
    const titleA = `${LONG_SONG.title} - ${APP_NAME_A}`

    const u1Finished = await guard('U1', async () => {
      // 1. 열람 상태 기록
      monitor.phase = 'U1-reading'
      let loads = 0
      reader.on('load', () => (loads += 1))
      const bEntryUrl = `/${builds.B.entry}`
      const before = await markReader(reader, bEntryUrl)
      info(
        'U1',
        `기록: 표식 ${before.marker.slice(0, 8)}…, timeOrigin ${before.timeOrigin}, 주소 ${before.href.replace(server.origin, '')}, ` +
          `제목 "${before.title}", scrollTop ${before.scrollTop}, 등록 후 ${secs(before.sinceRegister)}`,
      )

      // 2. 서버를 B로 바꾸고 페이지에서 업데이트 확인(브라우저의 업데이트 확인을 흉내)
      server.setRoot(builds.B.dir, 'B')
      monitor.phase = 'U1-update'
      const logStart = server.log.length
      const update = await reader
        .evaluate(async () => {
          const reg = await navigator.serviceWorker.getRegistration()
          if (!reg) return { ok: false, error: '등록 없음' }
          try {
            await reg.update()
            return { ok: true }
          } catch (err) {
            return { ok: false, error: String(err) }
          }
        })
        .catch((err) => ({ ok: false, error: `evaluate: ${errMsg(err)}` }))
      expectThat('U1', update.ok, `서버 루트 A → B, 페이지에서 registration.update() → ${update.ok ? '완료' : update.error}`)

      // 3. 대기(waiting)가 생길 때까지 → 8초 더
      const w = await pollUntilWaiting(reader, { marker: before.marker, timeoutMs: WAITING_TIMEOUT_MS })
      expectThat(
        'U1',
        w.waiting,
        `registration.waiting: ${w.waiting ? `installed(update 후 ${secs(w.ms)})` : describeNoWaiting(w)}` +
          ` — 서버가 B에서 내준 요청: ${describeServed(server.log.slice(logStart), 'B')}`,
      )
      await sleep(SETTLE_MS)

      // 4. 그대로인지 확인
      const after = await readReader(reader, bEntryUrl)
      checkReaderKept('U1', before, after, loads, { titleA, bEntry: builds.B.entry })
      const found = after.updateFoundAfterRegister
      expectThat(
        'U1',
        typeof found === 'number' && found <= 60_000,
        `updatefound: ${typeof found === 'number' ? `등록 후 ${secs(found)}(${found <= 60_000 ? '60초 이내 → workbox-window 자체 업데이트 경로' : '60초 초과라 자체 경로가 아님'})` : '기록 없음(문서가 바뀜)'}, ` +
          `대기 확인 뒤 ${secs(SETTLE_MS)} 더 지켜봄`,
      )
      // 직접 증거: workbox-window는 외부 분기에서만 updatefound 리스너를 제거한다. 자체 경로라면 제거가 없어야 한다
      const sameDoc = after.marker === before.marker
      expectThat(
        'U1',
        sameDoc && after.externalBranchAt === null,
        `workbox-window 분기: ${
          !sameDoc
            ? '기록 없음(문서가 바뀜)'
            : after.externalBranchAt === null
              ? 'updatefound 리스너 제거 없음 → 자체(own) 업데이트 분기'
              : `updatefound 리스너 제거 있음(등록 후 ${secs(after.externalBranchAt)}) → 외부 분기`
        }`,
      )
      await shot(reader, 'U1-1-waiting-reader-1350.png')

      // 5. 대기 중 새 탭도 A인지
      monitor.phase = 'U1-second-tab'
      const tab = await context.newPage()
      const res = await tab.goto(`${server.origin}/`)
      await waitForList(tab)
      const t = await readList(tab)
      expectThat(
        'U1',
        t.h1 === APP_NAME_A && t.entry === `/${builds.A.entry}` && t.controlled && res?.fromServiceWorker() === true && t.reg?.waiting === 'installed',
        `대기 중 새 탭에서 '/' → 헤더 "${t.h1}", 번들 ${t.entry}(A=${t.entry === `/${builds.A.entry}`}), 서비스 워커 응답=${res?.fromServiceWorker()}, ` +
          `제어=${t.controlled}, waiting ${t.reg?.waiting ?? '없음'}`,
      )
      await tab.close()
      const afterTab = await readReader(reader)
      expectThat(
        'U1',
        afterTab.marker === before.marker && afterTab.scrollTop === SCROLL_TOP && loads === 0,
        `새 탭을 닫은 뒤에도 읽던 탭 유지: 표식 같음=${afterTab.marker === before.marker}, scrollTop ${afterTab.scrollTop}, load 이벤트 ${loads}회`,
      )
      const versions = await readServiceWorkerVersions(context, reader, server.origin)
      info('U1', `탭을 닫기 전 서비스 워커 버전(CDP): ${describeVersions(versions, server.switchedAt)}`)
    })
    if (!u1Finished) info('U1R', 'U1 단계가 예외로 중단됐지만 이어서 실행한다')

    await guard('U1R', async () => {
      // 6. 이 컨텍스트의 탭을 모두 닫는다(브라우저는 유지)
      const count = context.pages().length
      for (const page of context.pages()) await page.close()
      expectThat('U1R', context.pages().length === 0, `열린 탭 ${count}개를 모두 닫음(브라우저는 유지), 남은 탭 ${context.pages().length}개`)

      // 7. 서버 종료 → 오프라인 → 새 탭에서 '/'
      const stopped = await server.stop()
      expectThat('U1R', !stopped.portOpen, `서버 종료: 포트 ${server.port} 닫힘=${!stopped.portOpen}`)
      await context.setOffline(true)
      monitor.phase = 'U1-relaunch'
      const page = await context.newPage()
      const versions = await readServiceWorkerVersions(context, page, server.origin, { waitActivatedMs: 5000 })
      info('U1R', `탭을 모두 닫은 뒤, 새 탐색 전(about:blank) 서비스 워커 버전(CDP): ${describeVersions(versions, server.switchedAt)}`)
      const res = await page.goto(`${server.origin}/`)

      // 8. B 확인 → 150줄 곡 열람
      await checkRelaunchedB('U1R', page, res, builds, 'U1')
    })
  } finally {
    await context.close().catch(() => {})
    await server.stop()
  }
}

// ───────────────────────── U2: 외부 업데이트 경로, 브라우저 완전 종료 ─────────────────────────

async function scenarioU2(chromium, builds, monitors) {
  const server = await startSwitchableServer('U2', builds.A.dir, 'A')
  const monitor = createMonitor('U2', server.origin)
  monitors.push(monitor)
  const profileDir = mkdtempSync(path.join(TMP_ROOT, 'profile-U2-'))
  let context = await launchProfile(chromium, profileDir, monitor)
  try {
    info('U2', `서버 ${server.origin}(제공 루트 A), 새 프로필로 launchPersistentContext(390x844, isMobile)`)
    const reader = context.pages()[0] ?? (await context.newPage())
    if (!(await prepareReading('U2', reader, server, monitor, builds))) {
      blocked('U2R', '공통 준비가 끝나지 않아 실행하지 못함')
      return
    }
    const titleA = `${LONG_SONG.title} - ${APP_NAME_A}`

    let waitingBeforeClose = false
    await guard('U2', async () => {
      // 1. 등록 후 61초 넘게 열람 상태 유지
      monitor.phase = 'U2-reading'
      let loads = 0
      reader.on('load', () => (loads += 1))
      const bEntryUrl = `/${builds.B.entry}`
      const before = await markReader(reader, bEntryUrl)
      if (typeof before.sinceRegister !== 'number') throw new Error('서비스 워커 등록 시각(window.__verifyRegisteredAt)을 기록하지 못함')
      const waitStarted = Date.now()
      let since = before.sinceRegister
      while (since < EXTERNAL_AFTER_MS) {
        await sleep(Math.min(5000, EXTERNAL_AFTER_MS - since + 250))
        since = await reader.evaluate(() => performance.now() - window.__verifyRegisteredAt)
      }
      info(
        'U2',
        `기록: 표식 ${before.marker.slice(0, 8)}…, scrollTop ${before.scrollTop}, 제목 "${before.title}" → 열람 상태로 ${secs(Date.now() - waitStarted)} 유지, ` +
          `등록 후 ${secs(since)} 경과`,
      )

      // 2. 서버를 B로 바꾸고 두 번째 탭에서 '/' 탐색(탐색 뒤 브라우저가 업데이트를 확인하는 실제 경로)
      server.setRoot(builds.B.dir, 'B')
      monitor.phase = 'U2-second-tab'
      const logStart = server.log.length
      const tab = await context.newPage()
      const navStarted = Date.now()
      const res = await tab.goto(`${server.origin}/`)
      await waitForList(tab)
      let w = await pollUntilWaiting(tab, { timeoutMs: WAITING_TIMEOUT_MS })
      // 보조: 탐색만으로 대기 상태가 생기지 않으면 두 번째 탭에서 registration.update()를 부른다. 이때는 아래에서
      // "탐색으로 발견" 부분을 미검증으로 따로 남기고, 나머지(첫 탭 유지·외부 분기·B 대기)는 그대로 판정한다
      let assistedAt = null
      if (!w.waiting && !w.reloaded) {
        assistedAt = Date.now()
        await tab
          .evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update())
          .catch(() => {})
        w = await pollUntilWaiting(tab, { timeoutMs: WAITING_TIMEOUT_MS })
      }
      const served = server.log.slice(logStart)
      const swFetch = served.find((e) => e.path === '/sw.js' && e.root === 'B')
      expectThat(
        'U2',
        w.waiting,
        `registration.waiting ${w.waiting ? `installed(탐색 시작 후 ${secs(Date.now() - navStarted)})` : describeNoWaiting(w)} ` +
          `(B 요청: ${describeServed(served, 'B')})`,
      )
      // 업데이트를 발견한 것이 두 번째 탭의 탐색(브라우저의 업데이트 확인)인지: B의 /sw.js 요청이 보조 update()보다 먼저 있었는지
      const foundByNavigation = swFetch !== undefined && (assistedAt === null || swFetch.at < assistedAt)
      if (assistedAt === null || foundByNavigation) {
        expectThat(
          'U2',
          foundByNavigation,
          `업데이트 발견 경로: 두 번째 탭 탐색 뒤 브라우저가 B의 /sw.js를 ` +
            `${swFetch ? `탐색 시작 ${secs(swFetch.at - navStarted)} 뒤 요청` : '요청하지 않음'}` +
            `(${assistedAt === null ? '보조 update() 없음' : `보조 update() 호출(탐색 시작 ${secs(assistedAt - navStarted)} 뒤)보다 먼저`})`,
        )
      } else {
        blocked(
          'U2',
          `업데이트 발견 경로 미검증: 탐색 시작 후 ${secs(assistedAt - navStarted)} 동안 대기 상태도 B의 /sw.js 요청도 없어 ` +
            `두 번째 탭에서 registration.update()로 보조함(B의 /sw.js는 ${swFetch ? `보조 ${secs(swFetch.at - assistedAt)} 뒤 요청` : '요청되지 않음'})`,
        )
      }
      await sleep(SETTLE_MS)

      // 3. 첫 탭은 그대로, 두 번째 탭도 A인지
      const after = await readReader(reader, bEntryUrl)
      checkReaderKept('U2', before, after, loads, { titleA, bEntry: builds.B.entry })
      const found = after.updateFoundAfterRegister
      expectThat(
        'U2',
        typeof found === 'number' && found > 60_000,
        `첫 탭의 updatefound: ${typeof found === 'number' ? `등록 후 ${secs(found)}(${found > 60_000 ? '60초 초과 → workbox-window 외부 업데이트 경로' : '60초 이내라 외부 경로가 아님'})` : '기록 없음(문서가 바뀜)'}`,
      )
      // 직접 증거: workbox-window가 외부 분기에서만 실행하는 updatefound 리스너 제거가 첫 탭에서 있었는지
      const sameDoc = after.marker === before.marker
      expectThat(
        'U2',
        sameDoc && typeof after.externalBranchAt === 'number',
        `첫 탭의 workbox-window 분기: ${
          !sameDoc
            ? '기록 없음(문서가 바뀜)'
            : typeof after.externalBranchAt === 'number'
              ? `updatefound 리스너 제거 있음(등록 후 ${secs(after.externalBranchAt)}) → 외부 분기에서만 실행되는 코드`
              : 'updatefound 리스너 제거 없음 → 외부 분기를 타지 않음'
        }`,
      )
      await shot(reader, 'U2-1-waiting-reader-1350.png')
      const t = await readList(tab)
      expectThat(
        'U2',
        t.h1 === APP_NAME_A && t.entry === `/${builds.A.entry}` && t.controlled && res?.fromServiceWorker() === true,
        `두 번째 탭: 헤더 "${t.h1}", 번들 ${t.entry}(A=${t.entry === `/${builds.A.entry}`}), 서비스 워커 응답=${res?.fromServiceWorker()}, 제어=${t.controlled}`,
      )
      waitingBeforeClose = t.reg?.waiting === 'installed'
      const versions = await readServiceWorkerVersions(context, tab, server.origin)
      info('U2', `브라우저를 닫기 전 서비스 워커 버전(CDP): ${describeVersions(versions, server.switchedAt)}`)
    })

    await guard('U2R', async () => {
      // 4. B가 대기 중인 상태로 브라우저를 완전히 종료하고 서버도 끈다
      expectThat('U2R', waitingBeforeClose, `종료 직전 B 대기(waiting installed)=${waitingBeforeClose}`)
      const pages = context.pages().length
      await context.close()
      const stopped = await server.stop()
      expectThat('U2R', !stopped.portOpen, `탭 ${pages}개가 열린 채 context.close()로 브라우저 완전 종료, 서버 종료(포트 ${server.port} 닫힘=${!stopped.portOpen})`)

      // 5. 같은 프로필을 오프라인으로 다시 띄워 '/'
      context = await launchProfile(chromium, profileDir, monitor, { offline: true })
      monitor.phase = 'U2-relaunch'
      const page = context.pages()[0] ?? (await context.newPage())
      const versions = await readServiceWorkerVersions(context, page, server.origin)
      info('U2R', `재실행 직후, 탐색 전(about:blank) 서비스 워커 버전(CDP): ${describeVersions(versions, server.switchedAt)}`)
      const res = await page.goto(`${server.origin}/`)
      await checkRelaunchedB('U2R', page, res, builds, 'U2')
    })
  } finally {
    await context.close().catch(() => {})
    await server.stop()
  }
}

// ───────────────────────── 실행 ─────────────────────────

function printSummary() {
  console.log('\n══════════ 서비스 워커 업데이트 검증 결과 ══════════')
  for (const check of checks.values()) {
    console.log(`\n[${statusOf(check)}] ${check.id}. ${check.name}`)
    for (const part of check.parts) {
      const mark = part.ok === true ? 'OK' : part.ok === false ? 'X ' : part.ok === 'blocked' ? '--' : '··'
      console.log(`   [${mark}] ${part.text}`)
    }
    if (check.parts.length === 0) console.log('   (실행되지 않음)')
  }
  console.log(`\n스크린샷 ${screenshots.length}개: ${SHOTS_DIR}`)
  for (const file of screenshots) console.log(`  ${file}`)
}

function tallyMonitors(monitors) {
  const requests = monitors.flatMap((m) => m.requests)
  const external = requests.filter((r) => r.external)
  const consoleErrors = monitors.flatMap((m) => m.console.filter((e) => e.type === 'error'))
  const warnings = monitors.flatMap((m) => m.console.filter((e) => e.type === 'warning'))
  const pageErrors = monitors.flatMap((m) => m.pageErrors)
  expectThat(
    'N',
    requests.length > 0 && external.length === 0,
    `요청 ${requests.length}건(서비스 워커가 보낸 요청 ${requests.filter((r) => r.fromServiceWorker).length}건 포함) 중 외부 origin ` +
      `${external.length}건${external.length ? `: ${external.slice(0, 5).map((r) => r.url).join(', ')}` : ''}`,
  )
  const errors = [...consoleErrors.map((e) => `[${e.phase}] console: ${e.text}`), ...pageErrors.map((e) => `[${e.phase}] pageerror: ${e.text}`)]
  expectThat(
    'N',
    errors.length === 0,
    `페이지 예외 ${pageErrors.length}건, 콘솔 에러 ${consoleErrors.length}건${errors.length ? `: ${errors.slice(0, 5).join(' | ')}` : ''}`,
  )
  info('N', `콘솔 경고 ${warnings.length}건${warnings.length ? `: ${warnings.slice(0, 3).map((e) => e.text).join(' | ')}` : ''}`)
}

async function main() {
  const startedAt = new Date()
  if (ONLY !== null && ONLY !== 'U1' && ONLY !== 'U2') {
    console.error(`알 수 없는 옵션 --only=${ONLY} (U1 또는 U2)`)
    process.exitCode = 2
    return
  }
  mkdirSync(SHOTS_DIR, { recursive: true })
  // 이전 실행의 스크린샷(이 스크립트가 만든 이름 형식)만 지운다
  for (const name of readdirSync(SHOTS_DIR)) {
    if (/^U\d-\d-[\w-]+\.png$/.test(name)) rmSync(path.join(SHOTS_DIR, name))
  }
  console.log(`노래방 가사 PWA 서비스 워커 업데이트 검증 — 저장소 ${ROOT}`)
  console.log(`설정 파일 ${path.relative(ROOT, CONFIG_FILE) || CONFIG_FILE}, 스크린샷 ${SHOTS_DIR}`)
  if (!existsSync(CONFIG_FILE)) {
    console.error(`설정 파일이 없습니다: ${CONFIG_FILE}`)
    process.exitCode = 1
    return
  }

  let playwright
  try {
    playwright = loadPlaywright()
  } catch (err) {
    console.error(err.message)
    process.exitCode = 1
    return
  }
  const { chromium } = playwright
  TMP_ROOT = mkdtempSync(path.join(os.tmpdir(), 'karaoke-verify-update-'))
  const monitors = []

  try {
    console.log('\n▶ 빌드 A·B (임시 디렉터리)')
    let builds = null
    await guard('B1', async () => {
      const { A, B } = await withTempDirInside(path.join(TMP_ROOT, 'build-tmp'), async () => ({
        A: await buildVariant('A', path.join(TMP_ROOT, 'A')),
        B: await buildVariant('B', path.join(TMP_ROOT, 'B')),
      }))
      info('B1', `빌드 A ${secs(A.ms)}, 빌드 B ${secs(B.ms)} → ${TMP_ROOT} (Vite JS API, 설정 ${path.basename(CONFIG_FILE)})`)
      expectThat('B1', A.entry && B.entry && A.entry !== B.entry, `index JS 파일명: A ${A.entry}, B ${B.entry}`)
      expectThat(
        'B1',
        A.indexRevision && B.indexRevision && A.indexRevision !== B.indexRevision && A.sw !== B.sw,
        `sw.js의 index.html revision: A ${A.indexRevision}, B ${B.indexRevision} (sw.js 내용 다름=${A.sw !== B.sw})`,
      )
      expectThat(
        'B1',
        B.markerFiles.length > 0 && A.markerFiles.length === 0,
        `마커 "${APP_NAME_B}": B ${fmt(B.markerFiles)}, A ${A.markerFiles.length ? fmt(A.markerFiles) : '없음'}`,
      )
      builds = { A, B }
    })
    if (builds) {
      await guard('B2', async () => {
        for (const b of [builds.A, builds.B]) {
          const p = inspectPolicy(b)
          expectThat(
            'B2',
            p.clientsClaimCalls === 0 && p.skipWaitingCalls === 1 && p.handler !== null,
            `[${b.label}] sw.js: clientsClaim 호출 ${p.clientsClaimCalls}회, skipWaiting() ${p.skipWaitingCalls}회` +
              `${p.handler ? `, SKIP_WAITING 메시지 핸들러 안에만: ${p.handler}` : ', SKIP_WAITING 메시지 핸들러 밖에서 호출되거나 핸들러 없음'}`,
          )
          expectThat(
            'B2',
            p.hasRegisterCode && p.autoUpdate === 'false',
            `[${b.label}] 등록 코드(${b.entry}): ${p.flagSnippet ?? '플래그 패턴을 찾지 못함'} → 자동 업데이트 "${p.autoUpdate}", 자체 제거 "${p.selfDestroying}"`,
          )
        }
      })
    } else {
      blocked('B2', '빌드가 끝나지 않아 확인하지 못함')
    }

    const run = (name) => ONLY === null || ONLY === name
    if (!builds) {
      for (const id of ['U1', 'U1R', 'U2', 'U2R', 'N']) blocked(id, '빌드 A·B가 없어 실행하지 못함')
    } else {
      if (run('U1')) {
        console.log('\n▶ U1: 자체 업데이트 경로(registration.update) → 탭만 모두 닫기 → 오프라인 새 탭')
        await guard('U1', () => scenarioU1(chromium, builds, monitors))
      } else {
        for (const id of ['U1', 'U1R']) blocked(id, `--only=${ONLY} 옵션으로 건너뜀`)
      }
      if (run('U2')) {
        console.log('\n▶ U2: 외부 업데이트 경로(등록 61초 뒤 두 번째 탭 탐색) → 브라우저 완전 종료 → 오프라인 재실행')
        await guard('U2', () => scenarioU2(chromium, builds, monitors))
      } else {
        for (const id of ['U2', 'U2R']) blocked(id, `--only=${ONLY} 옵션으로 건너뜀`)
      }
      console.log('\n▶ 집계')
      if (monitors.length > 0) tallyMonitors(monitors)
      else blocked('N', '실행한 시나리오가 없음')
    }

    blocked('S', '헤드리스 Chromium에서는 설치형 앱 창(display: standalone)을 띄울 수 없어 미검증(탭 시나리오 U1·U2로 대신 확인)')
    info(
      'S',
      '재현 절차(데스크톱 Chrome): ① npm run build → npm run preview로 http://localhost:4173 열기 → 주소창의 설치 아이콘으로 앱 설치 ' +
        '② 설치형 창에서 긴 곡을 열고 스크롤 ③ src/documentTitle.ts의 APP_NAME 등을 바꿔 다시 build, preview 재시작 ' +
        '④ 설치형 창에서 DevTools > Application > Service Workers로 새 버전 "waiting to activate" 확인, 화면이 새로고침되지 않고 스크롤이 그대로인지 확인 ' +
        '⑤ 설치형 창과 이 앱의 브라우저 탭을 모두 닫고 preview 종료(또는 오프라인) → 설치형 앱 다시 실행 → 바뀐 이름과 가사 열람 확인. ' +
        'Android·iOS 홈 화면 설치본은 HTTPS 배포본에서 같은 순서로 확인한다.',
    )
  } finally {
    for (const context of [...openContexts]) await context.close().catch(() => {})
    const stops = await Promise.all(servers.map(async (s) => ({ s, r: await s.stop() })))
    for (const { s, r } of stops) expectThat('C', !r.portOpen, `${s.scenario} 서버(${s.origin}) 종료: 포트 열림=${r.portOpen}`)
    expectThat('C', openContexts.size === 0, `열린 브라우저 컨텍스트 ${openContexts.size}개`)
    removeTempSync()
    expectThat('C', TMP_ROOT !== null && !existsSync(TMP_ROOT), `임시 디렉터리 삭제: ${TMP_ROOT} 남음=${TMP_ROOT !== null && existsSync(TMP_ROOT)}`)
  }

  printSummary()
  const failed = [...checks.values()].filter((c) => statusOf(c) === '실패')
  if (RESULTS_JSON) {
    const json = {
      startedAt: startedAt.toISOString(),
      finishedAt: new Date().toISOString(),
      root: ROOT,
      config: CONFIG_FILE,
      checks: [...checks.values()].map((c) => ({ id: c.id, name: c.name, status: statusOf(c), parts: c.parts })),
      screenshots,
    }
    mkdirSync(path.dirname(RESULTS_JSON), { recursive: true })
    writeFileSync(RESULTS_JSON, `${JSON.stringify(json, null, 2)}\n`)
    console.log(`결과 JSON: ${RESULTS_JSON}`)
  }
  console.log(failed.length === 0 ? '\n결과: 실패 항목 없음' : `\n결과: 실패 ${failed.length}개 (${failed.map((c) => c.id).join(', ')})`)
  process.exitCode = failed.length === 0 ? 0 : 1
}

main()
  .catch((err) => {
    console.error(`검증 스크립트 오류: ${err?.stack ?? err}`)
    process.exitCode = 1
  })
  .finally(() => {
    // 빌드 도구가 남긴 핸들 때문에 프로세스가 끝나지 않는 경우를 막는다(정상이면 이 타이머 전에 끝난다)
    setTimeout(() => process.exit(process.exitCode ?? 0), 2000).unref()
  })
