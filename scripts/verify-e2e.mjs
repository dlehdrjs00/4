#!/usr/bin/env node
/**
 * 노래방 가사 PWA · 브라우저(E2E) 회귀 검증 스크립트(Phase 1의 보장 + Phase 2~4 화면 구조)
 *
 * 실행: npm run verify:e2e   (= node scripts/verify-e2e.mjs [옵션])
 *
 * Phase 1 지시서 4절 순서대로 확인한다:
 *   npm install → npm run dev(목록·첫 방문·전체 삭제·손상 데이터) → npx vitest run → npm run build →
 *   npm run preview(빌드 결과·뷰어 스타일·오프라인 새로고침·서버 종료 후 새로고침·앱 재실행)
 * 항목마다 통과/실패/미검증과 관찰값을 출력하고, 실패가 하나라도 있으면 종료 코드 1로 끝난다.
 * 앱 코드는 바꾸지 않는다. 삭제·손상 상태의 쓰기는 개발 서버에서 실제 저장소 모듈
 * (/src/storage/songStorage.ts)을 import해 호출하고, 빌드 결과에서는 localStorage 값을 직접 넣는다.
 *
 * Phase 2(곡 등록·수정·삭제, 검색, 즐겨찾기)로 화면이 바뀌어 갱신한 항목(Phase 2 지시서 5절 2항)
 * - E3: '입력·버튼 0개(목록)·뒤로가기 버튼만(뷰어)' 대신, Phase 2 필수 UI(목록 검색창·즐겨찾기만 보기·곡 추가·카드 별,
 *   뷰어 헤더 네 버튼, 곡 추가·수정 폼의 입력 다섯 개와 저장·취소)와 뷰어 전용 Phase 3 조작 바를 확인한다.
 *   데이터 관리는 목록 헤더에서 열고, 백업·복원 입력은 관리 창이 닫혀 있으면 없어야 한다.
 * - E5: 고정된 Tab 횟수 대신 실제 포커스 순서(목록: 데이터 관리 → 곡 검색 → 즐겨찾기만 보기 → 첫 카드, 뷰어: 가사에서 Shift+Tab)를 단언한다.
 * - 11: 헤더의 첫 버튼('header button') 대신 이름이 '목록으로 돌아가기'인 헤더 버튼을 집는다.
 * - 7은 0곡 화면의 '첫 번째 곡 등록하기'를, 8·E6·E2는 손상·접근 불가·없는 곡 화면의 구조(8은 손상 안내 우선, E6은 접근 불가
 *   안내 우선 — 안내 본문이 원인에 맞는 문구이고 다른 원인의 문구가 아닌지까지, 등록 유도 없음, 없는 곡 뷰어에는 목록 복귀
 *   버튼만)를 함께 확인한다. 나머지 보장은 Phase 1과 같다.
 * Phase 2 기능의 실제 UI 흐름(등록 → 뷰어 → 수정 → 즐겨찾기 → 삭제, 검색, 이탈 확인, 쓰기 실패 재시도 등)은
 * 이 스크립트가 아니라 Phase 2 E2E가 맡는다.
 *
 * 전제 조건
 * - Node 20 이상, Linux 기준. 서버 프로세스 그룹이 남았는지 /proc로 확인한다(다른 OS에서는 포트 닫힘만 확인).
 * - 프로젝트 의존성 설치 상태(1단계에서 npm install을 다시 실행해 lock 정합성을 확인한다).
 * - Playwright는 프로젝트 의존성이 아니라 전역 설치본을 쓴다(package.json에 추가하지 않는다).
 *   ESM의 import는 NODE_PATH를 보지 않으므로 createRequire(CommonJS 해석)로 불러온다.
 *   찾는 순서: 이 파일 기준 require 해석(로컬 node_modules와 NODE_PATH 포함) → NODE_PATH의 각 디렉터리 → `npm root -g`.
 * - Chromium 브라우저가 미리 설치돼 있어야 한다(PLAYWRIGHT_BROWSERS_PATH 등). 이 스크립트는
 *   `playwright install`을 실행하지 않고, chromium.launch()를 옵션 없이(헤드리스) 부른다.
 * - 개발·미리보기 서버는 127.0.0.1의 빈 포트를 골라 --strictPort로 띄운다. 끝나면(실패·Ctrl+C 포함)
 *   프로세스 그룹째 종료하고 포트가 닫혔는지 확인한다.
 * - 브라우저 확인에는 외부 네트워크가 필요 없다(npm install은 레지스트리에 접속할 수 있다).
 * - 실행 중 dist/를 다시 만든다(npm run build). 같은 저장소에서 다른 빌드를 동시에 돌리지 않는다.
 * - npm run build 동안에는 TMPDIR·TMP·TEMP를 OS 임시 디렉터리 아래에 새로 만든 빈 디렉터리(karaoke-e2e-build-*)로 돌리고,
 *   빌드가 끝나면(실패·중단 포함) 지운다. workbox-build가 서비스 워커를 묶을 때 임시 폴더를 만들고 지우지 않아, 그대로 두면
 *   실행할 때마다 OS 임시 디렉터리에 폴더가 쌓인다. 다른 자식 명령(npm install·개발 서버·vitest·미리보기 서버)의 TMPDIR도
 *   실행 전체용 임시 디렉터리(karaoke-e2e-run-*)로 돌려 끝나면 지운다(vite CLI가 남기는 node-compile-cache). E7(앱 재실행)의
 *   브라우저 프로필 디렉터리도 같은 방식으로 지운다. 그래서 실행 뒤 OS 임시 디렉터리에는 이 스크립트가 만든 것이 남지 않는다
 *   (스크린샷 기본 디렉터리 karaoke-e2e-shots는 결과물이라 남긴다).
 *
 * 옵션
 *   --skip-install  npm install 단계를 건너뛴다(해당 항목은 미검증)
 *   --skip-unit     vitest 단계를 건너뛴다
 *   --skip-build    빌드를 건너뛰고 기존 dist/를 쓴다
 * 환경 변수
 *   E2E_SHOTS_DIR     스크린샷 디렉터리(기본: <OS 임시 디렉터리>/karaoke-e2e-shots). 390x844, deviceScaleFactor 1
 *   E2E_RESULTS_JSON  결과를 JSON으로도 저장할 파일 경로(선택). 시작할 때 이전 실행의 결과 파일을 먼저 지우고, 끝까지 실행했을
 *                     때만 새로 쓴다. 중단(SIGINT·SIGTERM·SIGHUP)되면 파일이 남지 않는다(지난 결과를 이번 결과로 읽지 않게)
 */
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// ───────────────────────── 설정 ─────────────────────────

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(ROOT, 'dist')
const HOST = '127.0.0.1'
const ARGS = new Set(process.argv.slice(2))
const SHOTS_DIR = path.resolve(process.env.E2E_SHOTS_DIR || path.join(os.tmpdir(), 'karaoke-e2e-shots'))
const RESULTS_JSON = process.env.E2E_RESULTS_JSON ? path.resolve(process.env.E2E_RESULTS_JSON) : null

/** 앱이 곡 목록을 저장하는 localStorage 키(src/storage/songStorage.ts의 SONGS_STORAGE_KEY와 같아야 한다) */
const SONGS_KEY = 'karaoke.songs.v1'
/** 목록 화면 제목(앱 이름) */
const APP_NAME = '노래방 가사'
const EMPTY_TEXT = '저장된 곡이 없어요'
const BACK_BUTTON_NAME = '목록으로 돌아가기'
const NOT_FOUND_TEXT = '곡을 찾을 수 없어요'

// Phase 2 화면의 접근 가능한 이름·문구(src/pages·src/components의 aria-label·레이블·글자와 같아야 한다)
/** 목록 검색 입력(type="search", role searchbox) */
const SEARCH_NAME = '곡 검색'
const DATA_MANAGEMENT_NAME = '데이터 관리'
const FAVORITES_ONLY_NAME = '즐겨찾기만 보기'
const ADD_SONG_NAME = '곡 추가'
/** 정상 0곡 화면의 등록 버튼 */
const FIRST_SONG_CTA = '첫 번째 곡 등록하기'
const NO_RESULTS_TEXT = '일치하는 곡이 없습니다'
/** 공백·보이지 않는 문자뿐인지(src/lib/text.ts의 isBlank와 같은 기준) */
const isBlankText = (value) => !/[^\s\p{Default_Ignorable_Code_Point}]/u.test(value)
/**
 * 목록 카드 별 버튼 이름(src/components/SongCard.tsx): '<곡 제목>, <가수> 즐겨찾기', 가수가 없으면 '<곡 제목> 즐겨찾기'.
 * 제목이 같은 곡도 구분되게 가수를 넣는다. song은 저장값 형식의 곡({ title, artist })이다
 */
const starName = (song) =>
  isBlankText(song.artist ?? '') ? `${song.title.trim()} 즐겨찾기` : `${song.title.trim()}, ${song.artist.trim()} 즐겨찾기`
/** 곡이 있는 뷰어 헤더의 버튼(문서 순서 = Tab 순서) */
const VIEWER_BUTTONS = [BACK_BUTTON_NAME, '즐겨찾기', '곡 수정', '곡 삭제']
const VIEWER_FOOTER_BUTTONS = ['글자 작게', '글자 크게', '원문 표시', '발음 강조', '화면 유지']
/** 곡 추가·수정 폼의 입력 요소(레이블)와 버튼(문서 순서) */
const FORM_INPUTS = ['곡 제목', '가수', 'TJ 번호', '금영(KY) 번호', '가사']
const FORM_INPUT_KINDS = ['input:text', 'input:text', 'input:text', 'input:text', 'textarea']
const FORM_BUTTONS = ['취소', '저장']
/** 목록에서 첫 카드 링크 전에 Tab이 거치는 요소 */
const LIST_TAB_STOPS = [DATA_MANAGEMENT_NAME, SEARCH_NAME, FAVORITES_ONLY_NAME]
/** 뷰어 가사 본문에서 Shift+Tab으로 거치는 요소 */
const VIEWER_SHIFT_TAB_STOPS = ['곡 삭제', '곡 수정', '즐겨찾기', BACK_BUTTON_NAME]
/** Tab·Shift+Tab을 누르는 상한(무한히 돌지 않게) */
const MAX_TAB_PRESSES = 10
/** 저장된 곡을 읽지 못했을 때의 안내(LoadProblemNotice) 제목 */
const LOAD_PROBLEM_TITLE = '저장된 곡을 불러오지 못했어요'
/**
 * 불러오기 문제 안내 본문에서 원인을 가르는 문구(LoadProblemNotice). 제목은 같으므로 본문으로 원인을 구분한다:
 * corrupted = 저장값을 읽었지만 손상(깨진 JSON·구조 오류), unavailable = 저장소에 접근할 수 없음(getItem 예외 등)
 */
const LOAD_PROBLEM_BODY = { corrupted: '손상돼 읽을 수 없어요', unavailable: '저장소에 접근할 수 없어요' }
/** 원인별 판정 이름(메시지 라벨) */
const LOAD_PROBLEM_LABEL = { corrupted: '손상 안내 우선', unavailable: '접근 불가 안내 우선' }
/**
 * Phase 3·4 전용 컨트롤의 이름·글자에 들어갈 낱말(글자 크기 조절, 원문·발음 줄 스타일, 원문 숨김, 화면 꺼짐 방지,
 * JSON 백업·복원, 설정 화면). 데이터 관리 창은 닫혀 있으므로 파일 선택과 백업·복원 동작이 노출되면 안 된다.
 */
const PHASE4_WORDS = ['백업', '복원', '내보내기', '가져오기', '설정']
const PHASE34_WORDS = ['글자 크기', '원문', '발음', '화면 꺼짐', ...VIEWER_FOOTER_BUTTONS, ...PHASE4_WORDS]
/** Phase 3·4 전용 컨트롤 모양(글자 크기 슬라이더, 백업 파일 선택, 켜고 끄는 스위치) */
const PHASE34_SHAPES = 'input[type="range"], input[type="file"], [role="slider"], [role="switch"]'

/** 지시서 3절의 샘플 두 곡(가사 개행까지 원문 그대로) */
const SAMPLE1 = {
  id: 'sample-paper-moon-walk',
  title: '종이달 산책',
  marker: '紙の月をポケットに',
  lyrics: ['紙の月をポケットに', '카미노 츠키오 포켓토니', '', '小さな夜を持ち帰る', '치이사나 요루오 모치카에루'].join('\n'),
}
const SAMPLE2 = {
  id: 'sample-blue-umbrella',
  title: '파란 우산',
  marker: '아오이 카사오 히라이테',
  lyrics: ['아오이 카사오 히라이테', '아메노 리즈무데 아루쿠'].join('\n'),
}
const SAMPLE_IDS = [SAMPLE1.id, SAMPLE2.id]

/** 손상 데이터 사례: 깨진 JSON, 구조 오류 */
const CORRUPT_CASES = [
  { label: '깨진 JSON', slug: 'syntax', raw: '{"initialized":tr' },
  { label: '구조 오류', slug: 'structure', raw: '{"initialized":true,"songs":"x"}' },
]
const EMPTY_STORE_RAW = '{"initialized":true,"songs":[]}'

/** 휴대폰 화면(지시: 390x844, deviceScaleFactor 1) */
const MOBILE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
  locale: 'ko-KR',
}
const DESKTOP = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, locale: 'ko-KR' }

/**
 * 모든 페이지에 앱보다 먼저 넣는 스크립트.
 * - 문서가 열리기 전(앱 실행 전)의 곡 키 원문을 기록한다(window.__e2e.initialRaw).
 * - localStorage 쓰기(setItem·removeItem·clear)를 문서 단위로 기록한다(window.__e2e.log).
 *   새로고침하면 새 문서라 기록이 비므로, "이번 로드에서 몇 번 썼는지"를 셀 수 있다.
 */
const STORAGE_SPY = `(() => {
  const KEY = ${JSON.stringify(SONGS_KEY)};
  const log = [];
  let initialRaw;
  try { initialRaw = window.localStorage.getItem(KEY); } catch (e) { initialRaw = { error: String(e) }; }
  Object.defineProperty(window, '__e2e', { value: { log, initialRaw } });
  const proto = Storage.prototype;
  const set = proto.setItem, remove = proto.removeItem, clear = proto.clear;
  const isLocal = (s) => { try { return s === window.localStorage; } catch { return false; } };
  proto.setItem = function (k, v) {
    if (isLocal(this)) log.push({ op: 'setItem', key: String(k), value: String(v) });
    return set.call(this, k, v);
  };
  proto.removeItem = function (k) {
    if (isLocal(this)) log.push({ op: 'removeItem', key: String(k) });
    return remove.call(this, k);
  };
  proto.clear = function () {
    if (isLocal(this)) log.push({ op: 'clear' });
    return clear.call(this);
  };
})();`

// ───────────────────────── 결과 기록 ─────────────────────────

/** @type {Map<string, {id: string, name: string, parts: {ok: boolean|null|'blocked', text: string}[]}>} */
const checks = new Map()
const screenshots = []

function defineCheck(id, name) {
  checks.set(id, { id, name, parts: [] })
}
defineCheck('1', 'npm install 재실행·lock 정합성')
defineCheck('2', 'npm run dev 기동 → 목록에 두 곡 표시')
defineCheck('3', 'npx vitest run')
defineCheck('4', 'npm run build (tsc -b → vite build)')
defineCheck('5', 'npm run preview로 빌드 결과 열기')
defineCheck('6', '첫 방문 2곡 → 새로고침 후 동일한 두 ID, setItem 증가 없음 (dev·preview)')
defineCheck('7', '전체 삭제(deleteSong) → 새로고침 → 0곡 + "저장된 곡이 없어요"·"첫 번째 곡 등록하기"')
defineCheck('8', '손상된 곡 JSON(깨진 JSON·구조 오류) → 화면 열림·손상 안내 우선·원본 보존·샘플 미주입·쓰기 실패 반환')
defineCheck('9', '오프라인 일반 새로고침 → 두 곡 열람·헤더/브라우저 뒤로가기 (서버 종료 교차 확인 포함)')
defineCheck('10', '오프라인 중 외부 네트워크 요청 0건·콘솔 에러 0건')
defineCheck('11', '뷰어 가사 계산 스타일(22px·pre-wrap)·본문 스크롤 후 "목록으로 돌아가기" 버튼(헤더 버튼 모두 화면 안)')
defineCheck('E1', '추가: 빌드 산출물(manifest·iOS 설치 메타·실제 PNG 아이콘·서비스 워커·등록 코드·precache 목록)')
defineCheck('E2', '추가: 잘못된 곡 ID 주소 → 안내(목록 복귀 버튼만) 후 목록 복귀')
defineCheck('E3', '추가: 목록 데이터 관리, Phase 2 필수 UI와 뷰어 전용 조작 바(목록·뷰어·곡 수정 폼·곡 추가 폼)')
defineCheck('E4', '추가: 레이아웃·색상(모바일 폭, 데스크톱 중앙 max-w-md, #0F0F12/#F5F5F7)')
defineCheck('E5', '추가: 키보드 포커스 순서(목록 Tab: 데이터 관리 → 곡 검색 → 즐겨찾기만 보기 → 첫 카드, 뷰어 Shift+Tab: 곡 삭제 → 곡 수정 → 즐겨찾기 → 목록으로 돌아가기)·Enter로 열기·복귀 → 카드 포커스 복귀')
defineCheck('E6', '추가: localStorage 읽기 예외(getItem throw) → 화면 열림·접근 불가 안내 우선·쓰기 없음')
defineCheck('E7', '추가: 앱 재실행(브라우저 프로필 유지, 서버 종료·오프라인 상태로 새로 열기)')
defineCheck('E8', '추가: 서버 종료 확인(dev·preview 프로세스 그룹·포트)')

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
/** 항목 하나를 실행한다. 예외는 그 항목의 실패로 기록하고 다음 항목으로 넘어간다 */
async function guard(id, fn) {
  try {
    await fn()
  } catch (err) {
    addPart(id, false, `예외: ${errMsg(err)}`)
  }
}

// ───────────────────────── 공통 도구 ─────────────────────────

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const fmt = (value) => JSON.stringify(value)
const secs = (ms) => `${(ms / 1000).toFixed(1)}s`
const stripAnsi = (text) => text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')

function errMsg(err) {
  return stripAnsi(String(err?.message ?? err))
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 4)
    .join(' | ')
}
function lastLines(text, n) {
  return text.trim().split('\n').map((l) => l.trim()).filter(Boolean).slice(-n).join(' / ')
}
function sameArray(a, b) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i])
}
function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}
function parseJson(raw) {
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}
async function waitUntil(fn, timeoutMs, intervalMs = 100) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await fn()) return true
    await sleep(intervalMs)
  }
  return Boolean(await fn())
}

/** 전역 Playwright를 불러온다(상단 전제 조건 참고) */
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

// ───────────────────────── 프로세스·서버 ─────────────────────────

/** 실행 중인 자식 프로세스(그룹). 어떤 식으로 끝나든 종료한다 */
const liveGroups = new Map()
const startedServers = []

function killAllSync() {
  for (const pgid of liveGroups.keys()) {
    try {
      process.kill(-pgid, 'SIGKILL')
    } catch {
      // 이미 종료됨
    }
  }
  liveGroups.clear()
}
/**
 * 이 스크립트가 OS 임시 디렉터리에 만든 디렉터리(자식 명령용 TMPDIR, 빌드용 TMPDIR, E7 브라우저 프로필). 쓴 곳의 finally가
 * 지우지만, 중단 신호로 process.exit하면 finally가 돌지 않으므로 exit 처리기에서도 지운다
 */
const tempDirs = new Set()
function makeTempDir(prefix) {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.add(dir)
  return dir
}
function removeTempDir(dir) {
  tempDirs.delete(dir)
  // 방금 SIGKILL한 빌드 프로세스가 아직 파일을 닫는 중이면 ENOTEMPTY 등이 날 수 있어 몇 번 다시 시도한다
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
process.on('exit', () => {
  killAllSync()
  // exit 처리기가 예외를 던지면 그 뒤에 등록된 처리기(Playwright의 브라우저 정리)가 건너뛰어지므로 여기서 삼키고 알리기만 한다
  for (const dir of [...tempDirs]) {
    try {
      removeTempDir(dir)
    } catch (err) {
      console.error(`임시 디렉터리를 지우지 못함(${dir}): ${err?.message ?? err}`)
    }
  }
})
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.once(signal, () => {
    console.error(`\n${signal} 수신: 실행 중인 서버를 종료합니다`)
    killAllSync()
    process.exit(130)
  })
}

/**
 * 자식 명령(npm·vite·vitest)의 TMPDIR·TMP·TEMP. vite CLI는 Node 컴파일 캐시(node-compile-cache)를 OS 임시 디렉터리에 만들고
 * 지우지 않으므로, 이 스크립트가 만든 디렉터리로 돌리고 실행이 끝나면(실패·중단 포함) 지운다. 빌드는 아래 checkBuild가 따로 돌린다
 */
const CHILD_TMP = makeTempDir('karaoke-e2e-run-')
const CHILD_ENV = { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', BROWSER: 'none', TMPDIR: CHILD_TMP, TMP: CHILD_TMP, TEMP: CHILD_TMP }

/** 명령을 실행하고 끝날 때까지 기다린다(출력은 모아서 돌려준다). env를 주면 자식 환경을 그것으로 바꾼다 */
function runCommand(cmd, args, { timeoutMs = 600_000, env = CHILD_ENV } = {}) {
  return new Promise((resolve) => {
    const started = Date.now()
    const child = spawn(cmd, args, { cwd: ROOT, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
    liveGroups.set(child.pid, `${cmd} ${args.join(' ')}`)
    let output = ''
    child.stdout.on('data', (chunk) => (output += chunk))
    child.stderr.on('data', (chunk) => (output += chunk))
    const timer = setTimeout(() => {
      output += `\n[verify-e2e] ${timeoutMs}ms 초과로 강제 종료`
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {
        // 이미 종료됨
      }
    }, timeoutMs)
    child.on('error', (err) => {
      clearTimeout(timer)
      liveGroups.delete(child.pid)
      resolve({ code: -1, output: String(err), ms: Date.now() - started })
    })
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      liveGroups.delete(child.pid)
      resolve({ code: code ?? signal, output: stripAnsi(output), ms: Date.now() - started })
    })
  })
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

/** node:http GET(프록시 환경 변수의 영향을 받지 않는다) */
function httpGet(url, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => (body += chunk))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
    })
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })))
    req.on('error', reject)
  })
}

/** 프로세스 그룹에 남은(좀비 제외) 프로세스 ID 목록 */
function groupProcesses(pgid) {
  if (process.platform !== 'linux') {
    try {
      process.kill(-pgid, 0)
      return [pgid]
    } catch {
      return []
    }
  }
  const pids = []
  for (const name of readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue
    try {
      const stat = readFileSync(`/proc/${name}/stat`, 'utf8')
      // "pid (comm) state ppid pgrp ..." — comm에 공백·괄호가 있을 수 있어 마지막 ')' 뒤를 자른다
      const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
      if (Number(fields[2]) === pgid && fields[0] !== 'Z') pids.push(Number(name))
    } catch {
      // 읽는 사이 종료된 프로세스
    }
  }
  return pids
}

/** npm run <script> -- --host 127.0.0.1 --port <빈 포트> --strictPort 로 서버를 띄우고 응답을 기다린다 */
async function startServer(label, script) {
  const port = await getFreePort()
  const args = ['run', script, '--', '--host', HOST, '--port', String(port), '--strictPort']
  const child = spawn('npm', args, { cwd: ROOT, env: CHILD_ENV, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
  const server = {
    label,
    command: `npm ${args.join(' ')}`,
    port,
    origin: `http://${HOST}:${port}`,
    pgid: child.pid,
    output: '',
    exited: false,
    exitCode: null,
    stopped: null,
  }
  liveGroups.set(child.pid, server.command)
  startedServers.push(server)
  child.stdout.on('data', (chunk) => (server.output += chunk))
  child.stderr.on('data', (chunk) => (server.output += chunk))
  child.on('exit', (code, signal) => {
    server.exited = true
    server.exitCode = code ?? signal
  })

  const started = Date.now()
  const deadline = started + 60_000
  while (Date.now() < deadline) {
    if (server.exited) {
      throw new Error(`${label} 서버가 일찍 종료됨(코드 ${server.exitCode}): ${lastLines(stripAnsi(server.output), 6)}`)
    }
    const res = await httpGet(`${server.origin}/`).catch(() => null)
    if (res && res.status === 200) {
      server.readyMs = Date.now() - started
      server.firstResponse = res
      return server
    }
    await sleep(250)
  }
  throw new Error(`${label} 서버가 60초 안에 응답하지 않음: ${lastLines(stripAnsi(server.output), 6)}`)
}

/** 서버 프로세스 그룹을 종료하고(SIGTERM → 5초 뒤 SIGKILL) 포트·프로세스가 정리됐는지 돌려준다 */
async function stopServer(server) {
  if (server.stopped) return server.stopped
  if (liveGroups.has(server.pgid)) {
    try {
      process.kill(-server.pgid, 'SIGTERM')
    } catch {
      // 이미 종료됨
    }
    let gone = await waitUntil(() => server.exited && groupProcesses(server.pgid).length === 0, 5000)
    if (!gone) {
      try {
        process.kill(-server.pgid, 'SIGKILL')
      } catch {
        // 이미 종료됨
      }
      gone = await waitUntil(() => groupProcesses(server.pgid).length === 0, 5000)
    }
    liveGroups.delete(server.pgid)
  }
  server.stopped = { portOpen: await isPortOpen(server.port), remaining: groupProcesses(server.pgid) }
  return server.stopped
}

// ───────────────────────── 브라우저 도구 ─────────────────────────

/** 페이지의 콘솔·예외·요청을 단계(phase)별로 모은다 */
function createMonitor(origin) {
  const monitor = {
    phase: 'init',
    console: [],
    pageErrors: [],
    requests: [],
    failed: [],
    responses: [],
    attach(page, label) {
      page.on('console', (msg) => {
        if (msg.type() === 'error' || msg.type() === 'warning') {
          monitor.console.push({ phase: monitor.phase, page: label, type: msg.type(), text: msg.text(), url: msg.location()?.url })
        }
      })
      page.on('pageerror', (err) => monitor.pageErrors.push({ phase: monitor.phase, page: label, text: String(err?.message ?? err) }))
      page.on('request', (req) =>
        monitor.requests.push({ phase: monitor.phase, page: label, url: req.url(), type: req.resourceType(), external: isExternal(req.url(), origin) }),
      )
      page.on('requestfailed', (req) =>
        monitor.failed.push({ phase: monitor.phase, page: label, url: req.url(), error: req.failure()?.errorText }),
      )
      page.on('response', (res) =>
        monitor.responses.push({ phase: monitor.phase, page: label, url: res.url(), status: res.status(), fromSW: res.fromServiceWorker() }),
      )
      return page
    },
    errorsIn(phases) {
      const inPhase = (e) => phases.includes(e.phase)
      return {
        consoleErrors: monitor.console.filter((e) => inPhase(e) && e.type === 'error'),
        consoleWarnings: monitor.console.filter((e) => inPhase(e) && e.type === 'warning'),
        pageErrors: monitor.pageErrors.filter(inPhase),
      }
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

function describeErrors({ consoleErrors, pageErrors }) {
  const all = [...consoleErrors.map((e) => `console: ${e.text}`), ...pageErrors.map((e) => `pageerror: ${e.text}`)]
  return all.length === 0 ? '없음' : all.slice(0, 5).join(' | ')
}

async function newMobileContext(browser) {
  const context = await browser.newContext(MOBILE)
  await context.addInitScript(STORAGE_SPY)
  return context
}

async function newPage(context, monitor, label) {
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  page.setDefaultNavigationTimeout(60_000)
  if (monitor) monitor.attach(page, label)
  return page
}

async function shot(page, name) {
  const file = path.join(SHOTS_DIR, name)
  await page.screenshot({ path: file })
  screenshots.push(file)
  return file
}

/** 목록 화면(앱 이름 제목 + 카드·빈 목록 안내·불러오기 문제 안내 중 하나)이 나올 때까지 기다린다 */
async function waitForListScreen(page, timeout = 15_000) {
  await page.waitForFunction(
    ({ appName, emptyText }) => {
      const h1 = document.querySelector('h1')
      if (!h1 || h1.textContent.trim() !== appName) return false
      return (
        document.querySelector('a[href^="#/song/"]') !== null ||
        document.body.innerText.includes(emptyText) ||
        document.querySelector('[role="alert"]') !== null
      )
    },
    { appName: APP_NAME, emptyText: EMPTY_TEXT },
    { timeout },
  )
  // 렌더 직후 효과(effect)에서 일어날 수 있는 쓰기까지 기다린다
  await sleep(200)
}

/** 화면·저장소 상태를 한 번에 읽는다 */
async function readState(page) {
  return page.evaluate(
    ({ key, emptyText }) => {
      let raw
      try {
        raw = window.localStorage.getItem(key)
      } catch (e) {
        raw = { error: String(e) }
      }
      const cards = Array.from(document.querySelectorAll('a[href^="#/song/"]')).map((a) => {
        const href = a.getAttribute('href') ?? ''
        let id = a.dataset.songId
        if (id === undefined) {
          try {
            id = decodeURIComponent(href.slice('#/song/'.length))
          } catch {
            id = href
          }
        }
        return { id, text: a.innerText.replace(/\s+/g, ' ').trim() }
      })
      return {
        hash: location.hash,
        h1: Array.from(document.querySelectorAll('h1')).map((h) => h.textContent.trim()),
        cards,
        emptyText: document.body.innerText.includes(emptyText),
        alert: document.querySelector('[role="alert"]')?.innerText.replace(/\s+/g, ' ').trim() ?? null,
        raw,
        initialRaw: window.__e2e ? window.__e2e.initialRaw : undefined,
        log: window.__e2e ? window.__e2e.log.slice() : [],
      }
    },
    { key: SONGS_KEY, emptyText: EMPTY_TEXT },
  )
}

/**
 * 화면의 컨트롤 구조를 읽는다(E2·E3·E5·7·8·E6에서 쓴다). 저장소는 읽지 않는다(E6의 getItem 예외와 무관).
 * - 접근 가능한 이름은 이 앱이 쓰는 방식만 간단히 계산한다: aria-labelledby → aria-label → 연결된 <label> →
 *   (입력 요소) title·placeholder / (그 밖) 글자·title. 필수 컨트롤은 E3에서 Playwright의 역할·이름 조회로도 교차 확인한다.
 * - Phase 3·4 전용 UI는 두 가지로 찾는다. 모양(PHASE34_SHAPES: 슬라이더·파일 선택·스위치)과, 포커스·조작할 수 있는 요소의
 *   이름·글자·title·placeholder에 PHASE34_WORDS(뷰어는 PHASE4_WORDS)가 들어 있는지. 입력 요소의 값(사용자 가사 등)과 가사 본문 스크롤 영역
 *   (main[tabindex])은 컨트롤 이름이 아니므로 보지 않는다. 카드 링크의 이름은 곡 제목·가수·번호라서, 이 검사는 샘플 곡처럼
 *   그런 낱말이 없는 데이터에서 돌린다.
 */
async function inspectUi(page, words = PHASE34_WORDS) {
  return page.evaluate(
    ({ words, shapes }) => {
      const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
      const nameOf = (el) => {
        const ids = el.getAttribute('aria-labelledby')
        if (ids) {
          const text = clean(ids.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' '))
          if (text) return text
        }
        const aria = clean(el.getAttribute('aria-label'))
        if (aria) return aria
        if (el.labels && el.labels.length > 0) return clean(Array.from(el.labels, (label) => label.textContent).join(' '))
        if (el.matches('input, textarea, select')) return clean(el.getAttribute('title') || el.getAttribute('placeholder'))
        return clean(el.textContent) || clean(el.getAttribute('title'))
      }
      const isVisible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
      const kindOf = (el) => {
        if (el.tagName === 'INPUT') return `input:${el.type}`
        if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return el.tagName.toLowerCase()
        return `${el.tagName.toLowerCase()}[role=${el.getAttribute('role') ?? ''}]`
      }
      const isField = (el) => el.matches('input, textarea, select')

      const buttons = Array.from(document.querySelectorAll('button, [role="button"]'), (el) => ({
        name: nameOf(el),
        pressed: el.getAttribute('aria-pressed'),
        visible: isVisible(el),
      }))
      const inputs = Array.from(
        document.querySelectorAll(
          'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="searchbox"], [role="textbox"], ' +
            '[role="combobox"], [role="spinbutton"], [role="slider"], [role="switch"], [role="checkbox"], [role="radio"]',
        ),
        (el) => ({ name: nameOf(el), kind: kindOf(el), inputmode: el.getAttribute('inputmode'), visible: isVisible(el) }),
      )
      // 카드 링크 안에 다른 컨트롤이 들어 있으면 잘못된 중첩이다(별 버튼은 링크의 형제여야 한다)
      const cards = Array.from(document.querySelectorAll('a[href^="#/song/"]'), (a) => ({
        id: a.dataset.songId ?? null,
        nested: a.querySelectorAll('a, button, input, select, textarea, [role="button"], [tabindex]').length,
      }))

      const controls = document.querySelectorAll(
        'a[href], button, input, select, textarea, summary, [contenteditable=""], [contenteditable="true"], ' +
          '[role="button"], [role="link"], [role="switch"], [role="slider"], [role="checkbox"], [role="radio"], [role="menuitem"], ' +
          '[role="menuitemcheckbox"], [role="menuitemradio"], [role="tab"], [role="option"], [role="combobox"], [role="spinbutton"], ' +
          '[role="searchbox"], [role="textbox"], [tabindex]:not([tabindex="-1"]):not(main)',
      )
      const phase34Named = []
      for (const el of controls) {
        const name = nameOf(el)
        const hay = [name, isField(el) ? '' : el.textContent, el.getAttribute('title'), el.getAttribute('placeholder')].map(clean).join(' ')
        const hits = words.filter((word) => hay.includes(word))
        if (hits.length > 0) phase34Named.push(`${el.tagName.toLowerCase()} "${name}"(${hits.join('·')})`)
      }
      const phase34Shapes = Array.from(document.querySelectorAll(shapes), (el) => {
        const role = el.getAttribute('role')
        return `${el.tagName.toLowerCase()}${el.tagName === 'INPUT' ? `[type=${el.type}]` : ''}${role ? `[role=${role}]` : ''} "${nameOf(el)}"`
      })

      const active = document.activeElement
      const focused = active && active !== document.body && active !== document.documentElement
      return {
        hash: location.hash,
        h1s: Array.from(document.querySelectorAll('h1'), (h) => clean(h.textContent)),
        alerts: Array.from(document.querySelectorAll('[role="alert"]'), (el) => clean(el.innerText)),
        bodyText: document.body.innerText,
        buttons,
        inputs,
        cards,
        phase34Named,
        phase34Shapes,
        active: {
          tag: active ? active.tagName.toLowerCase() : null,
          name: focused ? nameOf(active) : '',
          cardId: focused && active.matches('a[href^="#/song/"]') ? (active.dataset.songId ?? active.getAttribute('href')) : null,
          isLyrics: Boolean(focused && active.matches('main[aria-label="가사"]')),
        },
      }
    },
    { words, shapes: PHASE34_SHAPES },
  )
}

const buttonNames = (ui) => ui.buttons.map((b) => b.name)
/** 버튼이 하나 이상 있고 전부 '목록으로 돌아가기'인지(없는 곡·불러오기 문제 뷰어: 즐겨찾기·수정·삭제가 없어야 한다) */
const onlyBackButtons = (ui) => ui.buttons.length > 0 && ui.buttons.every((b) => b.name === BACK_BUTTON_NAME)

/** 다른 화면이나 닫힌 데이터 관리 창의 전용 UI가 없는지 */
function expectUnrelatedUiAbsent(id, label, ui, phases = '3·4') {
  return expectThat(
    id,
    ui.phase34Shapes.length === 0 && ui.phase34Named.length === 0,
    `${label}: Phase ${phases} 전용 입력 없음 — 슬라이더·파일 선택·스위치 ${ui.phase34Shapes.length ? fmt(ui.phase34Shapes) : '0개'}, ` +
      `Phase ${phases} 낱말이 이름·글자에 든 컨트롤 ${ui.phase34Named.length ? fmt(ui.phase34Named) : '0개'}`,
  )
}

/** 빈 목록과 손상된 목록에서도 복원할 수 있다. 저장소에 접근할 수 없을 때만 입구를 잠근다. */
async function expectDataManagement(id, label, page, enabled) {
  const button = page.locator('header').getByRole('button', { name: DATA_MANAGEMENT_NAME, exact: true })
  const visible = (await button.count()) === 1 && (await button.isVisible())
  const actual = visible && (await button.isEnabled())
  expectThat(id, visible && actual === enabled, `${label} 헤더 "${DATA_MANAGEMENT_NAME}" 보임=${visible}, 활성=${actual}(기대 ${enabled})`)
}

/**
 * 저장된 곡을 읽지 못한 목록(손상·접근 불가): 불러오기 문제 안내가 첫 알림이고, 정상 0곡·검색 결과 없음·첫 등록 CTA로
 * 유도하지 않는다(Phase 2 지시서 1절). kind('corrupted' | 'unavailable')는 기대하는 원인이다. 첫 알림 본문에 그 원인의
 * 문구가 있고 다른 원인의 문구가 없어야 한다(접근 불가를 손상으로 안내하거나 그 반대면 실패).
 * 정상 목록용 컨트롤(검색창·즐겨찾기만 보기·곡 추가)은 관찰값으로만 남긴다
 */
async function expectLoadProblemFirst(id, prefix, page, kind) {
  if (!Object.hasOwn(LOAD_PROBLEM_BODY, kind)) throw new Error(`expectLoadProblemFirst: 알 수 없는 kind ${fmt(kind)}`)
  const other = kind === 'corrupted' ? 'unavailable' : 'corrupted'
  const ui = await inspectUi(page)
  await expectDataManagement(id, prefix, page, kind === 'corrupted')
  const leaks = [EMPTY_TEXT, NO_RESULTS_TEXT, FIRST_SONG_CTA].filter((text) => ui.bodyText.includes(text))
  const first = ui.alerts[0] ?? null
  const hasOwn = first !== null && first.includes(LOAD_PROBLEM_BODY[kind])
  const hasOther = first !== null && first.includes(LOAD_PROBLEM_BODY[other])
  expectThat(
    id,
    first !== null && first.startsWith(LOAD_PROBLEM_TITLE) && hasOwn && !hasOther && leaks.length === 0,
    `${prefix} ${LOAD_PROBLEM_LABEL[kind]}: 첫 알림 ${first === null ? '없음' : fmt(`${first.slice(0, 60)}…`)}, ` +
      `'${LOAD_PROBLEM_BODY[kind]}' 있음=${hasOwn}·'${LOAD_PROBLEM_BODY[other]}' 없음=${!hasOther}, ` +
      `정상 0곡·검색 결과 없음·첫 등록 문구 ${leaks.length ? fmt(leaks) : '없음'}`,
  )
  info(id, `${prefix} 화면 컨트롤: 버튼 ${fmt(buttonNames(ui))}, 입력 ${fmt(ui.inputs.map((i) => i.name))}`)
  return ui
}

/** 곡 추가·수정 폼: 주소, 입력 다섯 개(레이블·종류), 저장·취소, Phase 3·4 부재 */
async function expectFormUi(id, page, label, expectedHash) {
  const ui = await inspectUi(page)
  expectThat(id, ui.hash === expectedHash, `${label}: 주소 ${ui.hash}(기대 ${expectedHash}), 제목 ${fmt(ui.h1s)}`)
  const inputsOk =
    sameArray(ui.inputs.map((i) => i.name), FORM_INPUTS) &&
    sameArray(ui.inputs.map((i) => i.kind), FORM_INPUT_KINDS) &&
    ui.inputs.every((i) => i.visible)
  expectThat(
    id,
    inputsOk,
    `${label}: 입력 요소(문서 순서) ${fmt(ui.inputs.map((i) => `${i.name}(${i.kind}${i.inputmode ? `, inputmode ${i.inputmode}` : ''})`))}, ` +
      `모두 보임=${ui.inputs.every((i) => i.visible)}`,
  )
  // Playwright의 레이블 조회로도 입력 요소가 하나씩 찾아지는지(레이블-입력 연결)
  const byLabel = []
  for (const name of FORM_INPUTS) byLabel.push([name, await page.getByLabel(name, { exact: true }).count()])
  expectThat(id, byLabel.every(([, count]) => count === 1), `${label}: 레이블로 찾은 입력 ${byLabel.map(([n, c]) => `${n} ${c}개`).join(', ')}`)
  expectThat(
    id,
    sameArray(buttonNames(ui), FORM_BUTTONS) && ui.buttons.every((b) => b.visible),
    `${label}: 버튼(문서 순서) ${fmt(buttonNames(ui))}, 모두 보임=${ui.buttons.every((b) => b.visible)}`,
  )
  expectUnrelatedUiAbsent(id, label, ui)
  return ui
}

/** 이번 문서에서 곡 키에 대한 쓰기(setItem·removeItem·clear) */
const songKeyWrites = (log) => log.filter((e) => e.op === 'clear' || e.key === SONGS_KEY)
const cardIds = (state) => state.cards.map((c) => c.id)

/** 줄별 span을 포함한 가사 전체와 기본 글자 크기를 읽는다. 각 줄에는 텍스트만 허용한다 */
async function readViewer(page, marker) {
  return page.evaluate((marker) => {
    const main = document.querySelector('main[aria-label="가사"]')
    const el = main?.querySelector('p.lyrics-text')
    const lines = Array.from(el?.children ?? [])
    const cs = el ? getComputedStyle(el) : null
    return {
      hash: location.hash,
      headerTitle: document.querySelector('header h1')?.textContent.trim() ?? null,
      tag: el?.tagName.toLowerCase() ?? null,
      text: el?.textContent ?? null,
      plainLines: lines[0]?.textContent.includes(marker) &&
        lines.every((line) => line.matches('span.lyric-line[data-kind][data-line-index]') && line.children.length === 0),
      fontSize: cs?.fontSize ?? null,
      whiteSpace: cs?.whiteSpace ?? null,
      overflowWrap: cs?.overflowWrap ?? null,
      wordBreak: cs?.wordBreak ?? null,
      mainOverflowY: main ? getComputedStyle(main).overflowY : null,
    }
  }, marker)
}

/** 목록에서 곡 카드를 눌러 뷰어를 열고 본문을 확인한다 */
async function openSongFromList(page, sample) {
  await page.getByRole('link', { name: new RegExp(sample.title) }).click()
  await page.getByRole('main', { name: '가사' }).waitFor()
  await page.waitForFunction((marker) => document.querySelector('main')?.textContent.includes(marker), sample.marker)
  return readViewer(page, sample.marker)
}

function viewerMatches(v, sample) {
  return (
    v.hash === `#/song/${encodeURIComponent(sample.id)}` &&
    v.headerTitle === sample.title &&
    v.text === sample.lyrics &&
    v.plainLines
  )
}
function describeViewer(v) {
  return `주소 ${v.hash}, 제목 "${v.headerTitle}", 본문 ${v.text === null ? '없음' : `${fmt(v.text.slice(0, 24))}…(${v.text.length}자)`}`
}

async function backViaHeader(page, expectedCards) {
  await page.getByRole('button', { name: BACK_BUTTON_NAME, exact: true }).click()
  await waitForListScreen(page)
  const state = await readState(page)
  return { ok: state.cards.length === expectedCards && (state.hash === '' || state.hash === '#/'), state }
}

async function backViaBrowser(page, expectedCards) {
  await page.goBack()
  await waitForListScreen(page)
  const state = await readState(page)
  return { ok: state.cards.length === expectedCards && (state.hash === '' || state.hash === '#/'), state }
}

/** 목록 → 곡 열기 → 뒤로가기(헤더 버튼 또는 브라우저) 한 번을 확인하고 기록한다 */
async function roundTrip(id, page, sample, via, { prefix = '', screenshot = null, cards = 2 } = {}) {
  const v = await openSongFromList(page, sample)
  expectThat(id, viewerMatches(v, sample), `${prefix}"${sample.title}" 열기: ${describeViewer(v)}, 원문과 정확히 같음=${v.text === sample.lyrics}`)
  if (screenshot) await shot(page, screenshot)
  const back = via === 'header' ? await backViaHeader(page, cards) : await backViaBrowser(page, cards)
  expectThat(
    id,
    back.ok,
    `${prefix}${via === 'header' ? '헤더 뒤로 버튼' : '브라우저 뒤로가기(page.goBack)'} → 목록(주소 "${back.state.hash}", 카드 ${back.state.cards.length}개)`,
  )
  return v
}

/** 저장된 곡 목록 원문이 샘플 두 곡과 초기화 플래그를 담고 있는지 */
function isSampleStore(raw) {
  const store = parseJson(raw)
  return store?.initialized === true && Array.isArray(store.songs) && sameArray(store.songs.map((s) => s.id), SAMPLE_IDS)
}

// ───────────────────────── 1. npm install ─────────────────────────

async function checkInstall() {
  if (ARGS.has('--skip-install')) return blocked('1', '--skip-install 옵션으로 건너뜀')
  const lockPath = path.join(ROOT, 'package-lock.json')
  if (!expectThat('1', existsSync(lockPath), 'package-lock.json 존재')) return
  const before = sha256(lockPath)
  const r = await runCommand('npm', ['install', '--no-audit', '--no-fund'])
  expectThat('1', r.code === 0, `npm install --no-audit --no-fund 종료 코드 ${r.code} (${secs(r.ms)}): ${lastLines(r.output, 2)}`)
  const after = sha256(lockPath)
  expectThat(
    '1',
    before === after,
    before === after
      ? `package-lock.json 변경 없음(sha256 ${before.slice(0, 12)}…)`
      : `package-lock.json이 바뀜(${before.slice(0, 12)}… → ${after.slice(0, 12)}…): lock이 package.json과 어긋나 있었음`,
  )
  const ls = await runCommand('npm', ['ls', '--depth=0'])
  expectThat('1', ls.code === 0, `npm ls --depth=0 종료 코드 ${ls.code}${ls.code === 0 ? ' (누락·불일치 없음)' : `: ${lastLines(ls.output, 4)}`}`)

  const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const lockRoot = JSON.parse(readFileSync(lockPath, 'utf8')).packages?.[''] ?? {}
  const mismatches = []
  for (const field of ['dependencies', 'devDependencies']) {
    const want = pkg[field] ?? {}
    const have = lockRoot[field] ?? {}
    for (const name of new Set([...Object.keys(want), ...Object.keys(have)])) {
      if (want[name] !== have[name]) mismatches.push(`${field}.${name}: package.json ${want[name]} / lock ${have[name]}`)
    }
  }
  expectThat(
    '1',
    mismatches.length === 0,
    mismatches.length === 0 ? 'lock 최상위 의존성 범위가 package.json과 일치' : `불일치: ${mismatches.join('; ')}`,
  )
}

// ───────────────────────── 3. vitest ─────────────────────────

async function checkUnitTests() {
  if (ARGS.has('--skip-unit')) return blocked('3', '--skip-unit 옵션으로 건너뜀')
  const r = await runCommand('npx', ['vitest', 'run'])
  const files = r.output.match(/Test Files\s+(.+)/)?.[1]?.trim()
  const tests = r.output.match(/^\s*Tests\s+(.+)$/m)?.[1]?.trim()
  expectThat('3', r.code === 0, `npx vitest run 종료 코드 ${r.code} (${secs(r.ms)}): Test Files ${files ?? '?'}, Tests ${tests ?? '?'}`)
  if (r.code !== 0) info('3', `출력 끝부분: ${lastLines(r.output, 12)}`)
}

// ───────────────────────── 4. build + E1 산출물 ─────────────────────────

async function checkBuild() {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const buildScript = pkg.scripts?.build ?? ''
  expectThat('4', /^tsc -b(\s|$).*&&\s*vite build/.test(buildScript), `build 스크립트: "${buildScript}" (프로젝트 전체 tsc -b 성공 시에만 vite build)`)
  if (ARGS.has('--skip-build')) {
    blocked('4', '--skip-build 옵션으로 빌드를 건너뛰고 기존 dist/ 사용(빌드 자체는 미검증)')
    return existsSync(path.join(DIST, 'index.html'))
  }
  // workbox-build(vite-plugin-pwa)는 서비스 워커를 묶을 때 OS 임시 디렉터리에 폴더를 만들고 지우지 않는다. 빌드하는 동안만
  // TMPDIR·TMP·TEMP를 이 스크립트가 만든 빈 디렉터리로 돌리고, 빌드가 끝나면(실패 포함, 중단은 exit 처리기에서) 통째로 지운다
  const buildTmp = makeTempDir('karaoke-e2e-build-')
  let r
  try {
    r = await runCommand('npm', ['run', 'build'], { env: { ...CHILD_ENV, TMPDIR: buildTmp, TMP: buildTmp, TEMP: buildTmp } })
  } finally {
    removeTempDir(buildTmp)
  }
  const tsErrors = (r.output.match(/error TS\d+/g) ?? []).length
  const built = r.output.match(/built in ([\d.]+\s*m?s)/)?.[1]
  const modules = r.output.match(/(\d+) modules transformed/)?.[1]
  const precache = r.output.match(/precache\s+(\d+)\s+entries\s+\(([^)]+)\)/)
  expectThat(
    '4',
    r.code === 0 && tsErrors === 0,
    `npm run build 종료 코드 ${r.code} (${secs(r.ms)}): TS 오류 ${tsErrors}건, 모듈 ${modules ?? '?'}개 변환, built in ${built ?? '?'}, ` +
      `PWA precache ${precache ? `${precache[1]}개 (${precache[2]})` : '출력 없음'}`,
  )
  if (r.code !== 0) info('4', `출력 끝부분: ${lastLines(r.output, 12)}`)
  return r.code === 0
}

function pngSize(file) {
  const buf = readFileSync(file)
  const signature = buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
  if (buf.length < 24 || !signature || buf.subarray(12, 16).toString('latin1') !== 'IHDR') return null
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

/** dist 정적 검사. precache 대상 경로 목록을 돌려준다(오프라인 단계에서 캐시 내용과 비교) */
function checkDistArtifacts() {
  const id = 'E1'
  const indexHtml = readFileSync(path.join(DIST, 'index.html'), 'utf8')
  expectThat(id, /<link rel="manifest" href="\/manifest\.webmanifest"/.test(indexHtml), 'dist/index.html에 <link rel="manifest" href="/manifest.webmanifest">')
  expectThat(id, /<meta name="viewport" content="[^"]*width=device-width/.test(indexHtml), 'dist/index.html에 모바일 viewport meta')

  const manifestPath = path.join(DIST, 'manifest.webmanifest')
  const manifest = existsSync(manifestPath) ? parseJson(readFileSync(manifestPath, 'utf8')) : undefined
  if (expectThat(id, manifest !== undefined, 'dist/manifest.webmanifest 존재·JSON 파싱')) {
    const fieldsOk =
      typeof manifest.name === 'string' && manifest.name !== '' &&
      typeof manifest.short_name === 'string' && manifest.short_name !== '' &&
      typeof manifest.start_url === 'string' && manifest.display === 'standalone' &&
      /^#[0-9a-f]{6}$/i.test(manifest.theme_color ?? '') && /^#[0-9a-f]{6}$/i.test(manifest.background_color ?? '')
    expectThat(
      id,
      fieldsOk,
      `manifest: name "${manifest.name}", short_name "${manifest.short_name}", start_url "${manifest.start_url}", display "${manifest.display}", ` +
        `theme ${manifest.theme_color}, background ${manifest.background_color}`,
    )
    for (const [size, purpose] of [[192, 'any'], [512, 'any'], [512, 'maskable']]) {
      const icon = (manifest.icons ?? []).find((i) =>
        i.sizes === `${size}x${size}` && i.type === 'image/png' && (i.purpose ?? 'any').split(/\s+/).includes(purpose),
      )
      const file = icon ? path.join(DIST, icon.src.replace(/^\//, '')) : null
      const dims = file && existsSync(file) ? pngSize(file) : null
      expectThat(
        id,
        dims?.width === size && dims?.height === size,
        `아이콘 ${purpose} ${size}x${size}: ${icon ? icon.src : '항목 없음'} → 실제 PNG ${dims ? `${dims.width}x${dims.height}` : '읽기 실패'}`,
      )
    }
  }

  const swPath = path.join(DIST, 'sw.js')
  const sw = existsSync(swPath) ? readFileSync(swPath, 'utf8') : ''
  expectThat(id, sw !== '', 'dist/sw.js(서비스 워커) 존재')
  const precacheUrls = [...sw.matchAll(/url:"([^"]+)"/g)].map((m) => m[1])
  const assetFiles = readdirSync(path.join(DIST, 'assets')).map((f) => `assets/${f}`)
  const jsFiles = assetFiles.filter((f) => f.endsWith('.js')).map((f) => readFileSync(path.join(DIST, f), 'utf8'))
  expectThat(
    id,
    jsFiles.some((t) => t.includes('/sw.js')) && jsFiles.some((t) => t.includes('serviceWorker.register')),
    '번들에 서비스 워커 등록 코드 포함("/sw.js" 참조 + serviceWorker.register)',
  )
  // 앱 셸·화면 자산이 전부 precache 목록에 있어야 한다(sw.js·workbox 런타임 자신은 제외)
  const required = [
    'index.html',
    'manifest.webmanifest',
    ...assetFiles.filter((f) => /\.(js|css)$/.test(f)),
    ...readdirSync(path.join(DIST, 'icons')).map((f) => `icons/${f}`),
  ]
  const missing = required.filter((f) => !precacheUrls.includes(f))
  expectThat(
    id,
    missing.length === 0,
    `precache ${precacheUrls.length}개: ${precacheUrls.join(', ')}${missing.length ? ` / 누락: ${missing.join(', ')}` : ' (HTML·JS·CSS·아이콘·manifest 모두 포함)'}`,
  )
  const external = [...indexHtml.matchAll(/(?:src|href)="(https?:\/\/[^"]+)"/g)].map((m) => m[1])
  expectThat(id, external.length === 0, `index.html의 외부 리소스 참조 ${external.length}건${external.length ? `: ${external.join(', ')}` : ''}`)
  return precacheUrls
}

/** 실제 배포 HTML의 iOS 설정과 설치 아이콘을 확인한다. PNG 헤더가 멀쩡해도 디코딩에 실패하면 거부한다. */
async function checkMobileInstall(page) {
  const meta = (name) => page.locator(`meta[name="${name}"]`).getAttribute('content')
  const viewport = await meta('viewport')
  expectThat('E1', viewport?.split(',').some((part) => part.trim() === 'viewport-fit=cover'), `viewport-fit=cover 포함 여부 (${viewport})`)
  for (const [name, value] of [['apple-mobile-web-app-capable', 'yes'], ['apple-mobile-web-app-status-bar-style', 'black-translucent']]) {
    const content = await meta(name)
    expectThat('E1', content === value, `${name} = ${content} (기대 ${value})`)
  }
  const apple = page.locator('link[rel="apple-touch-icon"][sizes="180x180"]')
  const href = await apple.getAttribute('href')
  const dims = href?.startsWith('/icons/') && existsSync(path.join(DIST, href)) ? pngSize(path.join(DIST, href)) : null
  expectThat('E1', dims?.width === 180 && dims?.height === 180, `apple-touch-icon ${href} → 실제 PNG ${dims ? `${dims.width}x${dims.height}` : '읽기 실패'}`)
  const manifest = JSON.parse(readFileSync(path.join(DIST, 'manifest.webmanifest'), 'utf8'))
  const icons = [...manifest.icons, { src: href, sizes: '180x180' }]
  for (const { src, sizes } of icons) {
    const actual = await page.evaluate(async (url) => {
      if (new URL(url, location.href).origin !== location.origin) return '외부 경로'
      const image = new Image()
      image.src = url
      await image.decode()
      return `${image.naturalWidth}x${image.naturalHeight}`
    }, src)
    expectThat('E1', actual === sizes, `${src} 브라우저 디코딩 ${actual} (기대 ${sizes})`)
  }
}

// ───────────────────────── 개발 서버 단계: 2, 6, 7, 8 ─────────────────────────

async function devPhase(browser) {
  let server
  try {
    server = await startServer('dev', 'dev')
  } catch (err) {
    expectThat('2', false, `npm run dev 기동 실패: ${errMsg(err)}`)
    for (const id of ['6', '7', '8']) blocked(id, '[dev] 개발 서버를 띄우지 못해 실행하지 못함')
    return
  }
  const viteVersion = stripAnsi(server.output).match(/VITE v([\d.]+)/)?.[1]
  info('2', `${server.command} → ${server.origin} 응답 200 (${secs(server.readyMs)}, Vite ${viteVersion ?? '?'})`)

  try {
    // 의존성 사전 번들(optimizeDeps) 때문에 첫 접속 중 전체 새로고침이 일어날 수 있어, 버리는 컨텍스트로 먼저 한 번 연다
    const warm = await browser.newContext(MOBILE)
    const warmPage = await warm.newPage()
    await warmPage.goto(`${server.origin}/`, { timeout: 60_000 })
    await waitForListScreen(warmPage, 30_000).catch(() => {})
    await sleep(1000)
    await warm.close()

    const context = await newMobileContext(browser)
    const monitor = createMonitor(server.origin)
    const page = await newPage(context, monitor, 'dev')
    let loads = 0
    page.on('load', () => (loads += 1))

    // 2 + 6(dev): 첫 방문
    let first
    await guard('2', async () => {
      monitor.phase = 'dev-first'
      await page.goto(`${server.origin}/`)
      await waitForListScreen(page)
      first = await readState(page)
      const [c1, c2] = first.cards
      expectThat('2', first.cards.length === 2, `목록 카드 ${first.cards.length}개: ${first.cards.map((c) => `"${c.text}"`).join(', ')}`)
      expectThat(
        '2',
        c1?.text.includes(SAMPLE1.title) && /TJ\s+\S+/.test(c1.text) && /금영\s+\S+/.test(c1.text) && c2?.text.includes(SAMPLE2.title) &&
          (/TJ\s+\S+/.test(c2.text) !== /금영\s+\S+/.test(c2.text)),
        '첫 곡은 TJ·금영 배지 둘 다, 둘째 곡은 번호 배지 하나만',
      )
      await shot(page, '02-dev-list.png')
      const errs = monitor.errorsIn(['dev-first'])
      expectThat('2', errs.consoleErrors.length === 0 && errs.pageErrors.length === 0, `개발 서버 첫 방문 콘솔 에러·페이지 예외: ${describeErrors(errs)}`)
    })

    await guard('6', async () => {
      if (!first) throw new Error('첫 방문 상태를 읽지 못함')
      await checkFirstVisitAndReload(page, first, 'dev', () => loads)
    })

    // 7: 실제 deleteSong으로 두 곡 삭제 → 새로고침
    await guard('7', async () => {
      monitor.phase = 'dev-delete'
      const del = await page.evaluate(async () => {
        const m = await import('/src/storage/songStorage.ts')
        const before = m.getSongs().map((s) => s.id)
        const results = before.map((songId) => ({ songId, result: m.deleteSong(songId) }))
        return { key: m.SONGS_STORAGE_KEY, before, results, after: m.getSongs().map((s) => s.id), raw: localStorage.getItem(m.SONGS_STORAGE_KEY) }
      })
      expectThat('7', del.key === SONGS_KEY, `[dev] 저장소 모듈 import 성공, SONGS_STORAGE_KEY "${del.key}"`)
      expectThat(
        '7',
        del.results.length === 2 && del.results.every((r) => r.result?.ok === true),
        `[dev] deleteSong 호출: ${del.results.map((r) => `${r.songId} → ${fmt(r.result)}`).join(', ')}`,
      )
      const parsed = parseJson(del.raw)
      expectThat(
        '7',
        parsed?.initialized === true && Array.isArray(parsed.songs) && parsed.songs.length === 0 && Object.keys(parsed).length === 2,
        `[dev] 삭제 직후 저장값 ${del.raw} (getSongs → ${fmt(del.after)})`,
      )
      await page.reload()
      await waitForListScreen(page)
      const s = await readState(page)
      await expectDataManagement('7', '0곡 목록', page, true)
      const cta = page.getByRole('button', { name: FIRST_SONG_CTA, exact: true })
      const ctaVisible = (await cta.count()) === 1 && (await cta.isVisible())
      expectThat(
        '7',
        s.cards.length === 0 && s.emptyText && s.alert === null && ctaVisible,
        `[dev] 새로고침 후 카드 ${s.cards.length}개, "${EMPTY_TEXT}" 표시=${s.emptyText}, "${FIRST_SONG_CTA}" 버튼 보임=${ctaVisible}, ` +
          `불러오기 문제 안내 ${s.alert === null ? '없음' : fmt(s.alert)}`,
      )
      expectThat('7', songKeyWrites(s.log).length === 0 && s.raw === del.raw, `[dev] 새로고침 중 곡 키 쓰기 ${songKeyWrites(s.log).length}회, 저장값 유지=${s.raw === del.raw} (샘플 재주입 없음)`)
      await shot(page, '07-dev-empty-after-delete.png')
    })

    // 8(dev): 손상 데이터 → 새로고침, 그 상태에서 실제 saveSong·deleteSong·toggleFavorite 호출
    await guard('8', async () => {
      for (const c of CORRUPT_CASES) {
        monitor.phase = `dev-corrupt-${c.slug}`
        await page.evaluate(([k, v]) => localStorage.setItem(k, v), [SONGS_KEY, c.raw])
        await page.reload()
        await waitForListScreen(page)
        const s = await readState(page)
        const errs = monitor.errorsIn([monitor.phase])
        expectThat(
          '8',
          s.h1.includes(APP_NAME) && s.cards.length === 0 && errs.consoleErrors.length === 0 && errs.pageErrors.length === 0,
          `[dev ${c.label}] 화면 열림(제목 "${s.h1[0]}", 카드 ${s.cards.length}개, 안내 "${s.alert ?? '없음'}"), 콘솔 에러·예외: ${describeErrors(errs)}`,
        )
        expectThat(
          '8',
          s.initialRaw === c.raw && s.raw === c.raw && songKeyWrites(s.log).length === 0,
          `[dev ${c.label}] 원본 ${fmt(c.raw)} 바이트 그대로 보존=${s.raw === c.raw}, 로드 중 곡 키 쓰기 ${songKeyWrites(s.log).length}회(샘플 미주입)`,
        )
        await expectLoadProblemFirst('8', `[dev ${c.label}]`, page, 'corrupted')
        await shot(page, `08-dev-corrupted-${c.slug}.png`)
        const w = await page.evaluate(
          async ([id]) => {
            const m = await import('/src/storage/songStorage.ts')
            return {
              saveNew: m.saveSong({ title: 'E2E 새 곡', lyrics: 'E2E 가사' }),
              saveEdit: m.saveSong({ id, title: 'E2E 수정', lyrics: 'E2E 가사' }),
              del: m.deleteSong(id),
              fav: m.toggleFavorite(id),
              songs: m.getSongs().length,
              status: m.getSongLoadStatus ? m.getSongLoadStatus() : '(없음)',
              raw: localStorage.getItem(m.SONGS_STORAGE_KEY),
            }
          },
          [SAMPLE1.id],
        )
        const failedAll = [w.saveNew, w.saveEdit, w.del, w.fav].every((r) => r?.ok === false)
        expectThat(
          '8',
          failedAll && w.saveNew.error === 'corrupted' && w.raw === c.raw,
          `[dev ${c.label}] 실제 saveSong(신규) → ${fmt(w.saveNew)}, saveSong(수정)·deleteSong·toggleFavorite → ` +
            `${[w.saveEdit, w.del, w.fav].map((r) => r?.error).join('/')}, getSongs ${w.songs}곡, 상태 ${w.status}, 원본 보존=${w.raw === c.raw}`,
        )
      }
    })

    await context.close()
  } finally {
    const stopped = await stopServer(server)
    expectThat('E8', !stopped.portOpen && stopped.remaining.length === 0, `dev 서버 종료: 포트 ${server.port} 열림=${stopped.portOpen}, 남은 프로세스 ${fmt(stopped.remaining)}`)
  }
}

/** 6: 첫 방문 상태(first)를 확인하고 새로고침 뒤 같은 두 ID인지, 쓰기가 늘지 않는지 본다 */
async function checkFirstVisitAndReload(page, first, label, getLoads) {
  const loadsBefore = getLoads()
  const writes = songKeyWrites(first.log)
  const stored = parseJson(first.raw)
  const ids = stored?.songs?.map((s) => s.id)
  expectThat('6', first.initialRaw === null, `[${label}] 새 컨텍스트: 앱 실행 전 곡 키 getItem → ${fmt(first.initialRaw)}`)
  expectThat(
    '6',
    writes.length >= 1 && writes.every((w) => w.op === 'setItem' && isSampleStore(w.value)),
    `[${label}] 첫 방문 곡 키 setItem ${writes.length}회(문서 로드 ${loadsBefore}회), 매 기록이 initialized:true + 샘플 2곡을 함께 담음=${writes.every((w) => isSampleStore(w.value))}`,
  )
  expectThat(
    '6',
    stored?.initialized === true && sameArray(ids, SAMPLE_IDS) && sameArray(cardIds(first), ids),
    `[${label}] 첫 방문 ID 목록: 저장소 ${fmt(ids)}, 화면 ${fmt(cardIds(first))}`,
  )
  await page.reload()
  await waitForListScreen(page)
  const second = await readState(page)
  const ids2 = parseJson(second.raw)?.songs?.map((s) => s.id)
  expectThat(
    '6',
    sameArray(ids2, ids) && sameArray(cardIds(second), ids),
    `[${label}] 새로고침 후 ID 목록: 저장소 ${fmt(ids2)}, 화면 ${fmt(cardIds(second))} (첫 방문과 동일=${sameArray(ids2, ids)})`,
  )
  expectThat(
    '6',
    songKeyWrites(second.log).length === 0 && second.log.length === 0 && second.raw === first.raw,
    `[${label}] 새로고침 중 localStorage 쓰기 ${second.log.length}회(곡 키 ${songKeyWrites(second.log).length}회), 저장 원문 동일=${second.raw === first.raw}(${first.raw?.length}자, createdAt 유지)`,
  )
}

/**
 * E3: Phase 2 필수 UI와 뷰어 전용 조작 바, 목록 헤더의 데이터 관리 버튼을 확인한다.
 * 샘플 두 곡 목록 → 샘플 1 뷰어 → 곡 수정 폼 → 취소 → 뷰어 → 목록 → 곡 추가 폼 → 취소 → 목록.
 * 아무것도 입력·저장하지 않으므로 곡 키 쓰기 0회와 저장 원문 유지도 함께 본다.
 */
async function checkRequiredUi(page) {
  const id = 'E3'
  const start = await readState(page)
  const store = parseJson(start.raw)
  const songsById = new Map((store?.songs ?? []).map((song) => [song.id, song]))
  info(id, `Phase 3·4 낱말: ${PHASE34_WORDS.join(', ')} / 모양: ${PHASE34_SHAPES}`)

  // 목록(정상, 샘플 2곡)
  const list = await inspectUi(page)
  const listIds = list.cards.map((c) => c.id)
  await expectDataManagement(id, '목록', page, true)
  const search = page.getByRole('searchbox', { name: SEARCH_NAME, exact: true })
  const searchOk = (await search.count()) === 1 && (await search.isVisible())
  expectThat(
    id,
    searchOk && sameArray(list.inputs.map((i) => `${i.name}/${i.kind}`), [`${SEARCH_NAME}/input:search`]),
    `목록: 검색 입력 "${SEARCH_NAME}"(role searchbox, 보임=${searchOk}), 입력 요소 전체 ${fmt(list.inputs.map((i) => `${i.name}(${i.kind})`))}`,
  )
  const toggle = page.getByRole('button', { name: FAVORITES_ONLY_NAME, exact: true })
  const toggleOk = (await toggle.count()) === 1 && (await toggle.isVisible())
  const togglePressed = toggleOk ? await toggle.getAttribute('aria-pressed') : null
  expectThat(id, toggleOk && togglePressed === 'false', `목록: "${FAVORITES_ONLY_NAME}" 토글(보임=${toggleOk}), aria-pressed="${togglePressed}"(꺼짐)`)
  const add = page.getByRole('button', { name: ADD_SONG_NAME, exact: true })
  const addOk = (await add.count()) === 1 && (await add.isVisible())
  expectThat(id, addOk, `목록: "${ADD_SONG_NAME}" 버튼 보임=${addOk}`)
  const stars = []
  for (const cardId of listIds) {
    const song = songsById.get(cardId)
    const name = starName(song ?? { title: `(저장값에 없는 ID ${cardId})`, artist: '' })
    const star = page.getByRole('button', { name, exact: true })
    const count = await star.count()
    stars.push({ name, count, pressed: count === 1 ? await star.getAttribute('aria-pressed') : null, expected: String(song?.isFavorite === true) })
  }
  const nested = list.cards.filter((c) => c.nested > 0)
  expectThat(
    id,
    listIds.length === 2 && stars.every((s) => s.count === 1 && s.pressed === s.expected) && nested.length === 0,
    `목록: 카드 ${listIds.length}개마다 별 버튼 — ${stars.map((s) => `"${s.name}" ${s.count}개, aria-pressed="${s.pressed}"(저장값 ${s.expected})`).join('; ')}; ` +
      `카드 링크 안의 컨트롤 ${nested.length ? fmt(nested) : '없음(별은 링크 밖 형제)'}`,
  )
  const expectedListButtons = [DATA_MANAGEMENT_NAME, FAVORITES_ONLY_NAME, ...stars.map((s) => s.name), ADD_SONG_NAME]
  expectThat(
    id,
    sameArray(buttonNames(list), expectedListButtons),
    `목록: 버튼 전체(문서 순서) ${fmt(buttonNames(list))} = 기대 ${fmt(expectedListButtons)}`,
  )
  expectUnrelatedUiAbsent(id, '목록', list)
  await shot(page, 'E3-list.png')

  // 뷰어(목록에서 샘플 1 열기)
  await page.getByRole('link', { name: new RegExp(SAMPLE1.title) }).click()
  await page.getByRole('main', { name: '가사' }).waitFor()
  const viewer = await inspectUi(page, PHASE4_WORDS)
  expectThat(
    id,
    viewer.hash === `#/song/${encodeURIComponent(SAMPLE1.id)}` &&
      sameArray(buttonNames(viewer).slice(0, VIEWER_BUTTONS.length), VIEWER_BUTTONS) &&
      viewer.buttons.length === VIEWER_BUTTONS.length + VIEWER_FOOTER_BUTTONS.length &&
      viewer.buttons.every((b) => b.visible) && viewer.inputs.length === 0,
    `뷰어(${viewer.hash}): 버튼(문서 순서) ${fmt(buttonNames(viewer))}, 모두 보임=${viewer.buttons.every((b) => b.visible)}, 입력 요소 ${viewer.inputs.length}개`,
  )
  const favorite = page.getByRole('button', { name: '즐겨찾기', exact: true })
  const favoritePressed = (await favorite.count()) === 1 ? await favorite.getAttribute('aria-pressed') : null
  const favoriteStored = String(songsById.get(SAMPLE1.id)?.isFavorite === true)
  expectThat(id, favoritePressed === favoriteStored, `뷰어: "즐겨찾기" aria-pressed="${favoritePressed}"(저장값 ${favoriteStored})`)
  const footer = page.locator('footer')
  for (const name of VIEWER_FOOTER_BUTTONS) {
    const control = footer.getByRole('button', { name, exact: true })
    const shown = (await control.count()) === 1 && await control.isVisible()
    expectThat(id, shown, `뷰어 하단 "${name}" 버튼 1개 보임=${shown}`)
  }
  expectUnrelatedUiAbsent(id, '뷰어', viewer, '4')
  await shot(page, 'E3-viewer.png')

  // 곡 수정 폼(뷰어에서) → 취소(변경 없음) → 뷰어 → 목록
  await page.getByRole('button', { name: '곡 수정', exact: true }).click()
  await page.getByRole('heading', { level: 1, name: '곡 수정', exact: true }).waitFor()
  await expectFormUi(id, page, '곡 수정 폼', `#/edit/${encodeURIComponent(SAMPLE1.id)}`)
  await shot(page, 'E3-edit-form.png')
  await page.getByRole('button', { name: '취소', exact: true }).click()
  await page.getByRole('main', { name: '가사' }).waitFor()
  const backToViewer = await inspectUi(page)
  expectThat(id, backToViewer.hash === viewer.hash, `곡 수정 폼 "취소"(변경 없음) → 뷰어 ${backToViewer.hash}`)
  await page.getByRole('button', { name: BACK_BUTTON_NAME, exact: true }).click()
  await waitForListScreen(page)

  // 곡 추가 폼(목록에서) → 취소(변경 없음) → 목록
  await page.getByRole('button', { name: ADD_SONG_NAME, exact: true }).click()
  await page.getByRole('heading', { level: 1, name: ADD_SONG_NAME, exact: true }).waitFor()
  await expectFormUi(id, page, '곡 추가 폼', '#/new')
  await shot(page, 'E3-new-form.png')
  await page.getByRole('button', { name: '취소', exact: true }).click()
  await waitForListScreen(page)
  const end = await readState(page)
  const writes = songKeyWrites(end.log.slice(start.log.length))
  expectThat(
    id,
    (end.hash === '' || end.hash === '#/') && sameArray(cardIds(end), listIds) && writes.length === 0 && end.raw === start.raw,
    `곡 추가 폼 "취소"(변경 없음) → 목록(주소 "${end.hash}", 카드 ${fmt(cardIds(end))}); E3 동안 곡 키 쓰기 ${writes.length}회, 저장 원문 유지=${end.raw === start.raw}`,
  )
}

// ───────────────────────── 미리보기 단계: 5, 6, 7, 8, 11, E2~E6, 9, 10, E7 ─────────────────────────

async function previewPhase(browser, chromium, precacheUrls) {
  let server
  try {
    server = await startServer('preview', 'preview')
  } catch (err) {
    expectThat('5', false, `npm run preview 기동 실패: ${errMsg(err)}`)
    for (const id of ['6', '7', '8', '9', '10', '11', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7']) {
      blocked(id, '[preview] 미리보기 서버를 띄우지 못해 실행하지 못함')
    }
    return
  }
  const profileDir = makeTempDir('karaoke-e2e-profile-')
  try {
    const body = server.firstResponse.body
    expectThat(
      '5',
      body.includes('<link rel="manifest"') && !body.includes('/src/main.tsx') && /\/assets\/index-[^"]+\.js/.test(body),
      `${server.command} → ${server.origin} 응답 200 (${secs(server.readyMs)}), 빌드된 index.html 제공(번들 스크립트·manifest 링크, /src 참조 없음)`,
    )
    const shared = createMonitor(server.origin)

    // 5 + 6(preview): 첫 방문 → 새로고침
    await guard('5', async () => {
      const context = await newMobileContext(browser)
      const page = await newPage(context, shared, 'preview-first')
      let loads = 0
      page.on('load', () => (loads += 1))
      shared.phase = 'preview-first'
      await page.goto(`${server.origin}/`)
      await waitForListScreen(page)
      const first = await readState(page)
      expectThat('5', first.cards.length === 2, `빌드 결과 목록 카드 ${first.cards.length}개: ${first.cards.map((c) => `"${c.text}"`).join(', ')}`)
      await guard('E1', () => checkMobileInstall(page))
      await shot(page, '05-preview-list.png')
      const errs = shared.errorsIn(['preview-first'])
      expectThat('5', errs.consoleErrors.length === 0 && errs.pageErrors.length === 0, `콘솔 에러·페이지 예외: ${describeErrors(errs)}`)
      await guard('6', () => checkFirstVisitAndReload(page, first, 'preview', () => loads))

      // E3: 목록 데이터 관리, 필수 UI와 뷰어 조작 바(목록 → 뷰어 → 곡 수정 폼 → 목록 → 곡 추가 폼 → 목록)
      await guard('E3', () => checkRequiredUi(page))
      await context.close()
    })

    // 7(preview 교차 확인): 빈 목록 저장값 → 새로고침 → 0곡, 샘플 재주입 없음
    await guard('7', async () => {
      const context = await newMobileContext(browser)
      const page = await newPage(context, shared, 'preview-empty')
      shared.phase = 'preview-empty'
      await page.goto(`${server.origin}/`)
      await waitForListScreen(page)
      await page.evaluate(([k, v]) => localStorage.setItem(k, v), [SONGS_KEY, EMPTY_STORE_RAW])
      await page.reload()
      await waitForListScreen(page)
      const s = await readState(page)
      expectThat(
        '7',
        s.cards.length === 0 && s.emptyText && songKeyWrites(s.log).length === 0 && s.raw === EMPTY_STORE_RAW,
        `[preview] 저장값 ${EMPTY_STORE_RAW} → 새로고침: 카드 ${s.cards.length}개, "${EMPTY_TEXT}" 표시=${s.emptyText}, 곡 키 쓰기 ${songKeyWrites(s.log).length}회`,
      )
      await expectDataManagement('7', '0곡 목록', page, true)
      const cta = page.getByRole('button', { name: FIRST_SONG_CTA, exact: true })
      const ctaVisible = (await cta.count()) === 1 && (await cta.isVisible())
      expectThat('7', ctaVisible && s.alert === null, `[preview] 0곡 화면: "${FIRST_SONG_CTA}" 버튼 보임=${ctaVisible}, 불러오기 문제 안내 ${s.alert === null ? '없음' : fmt(s.alert)}`)
      await shot(page, '07-preview-empty.png')
      if (ctaVisible) {
        // 등록 버튼이 실제로 곡 추가 폼을 여는지. 아무것도 입력하지 않고 취소하면 같은 0곡 화면으로 돌아오고 쓰기가 없어야 한다
        await cta.click()
        await page.getByRole('heading', { level: 1, name: ADD_SONG_NAME, exact: true }).waitFor()
        const form = await inspectUi(page)
        await page.getByRole('button', { name: '취소', exact: true }).click()
        await waitForListScreen(page)
        const after = await readState(page)
        const ctaAgain = await page.getByRole('button', { name: FIRST_SONG_CTA, exact: true }).isVisible()
        const writes = songKeyWrites(after.log)
        expectThat(
          '7',
          form.hash === '#/new' && form.h1s.includes(ADD_SONG_NAME) && form.inputs.some((i) => i.name === FORM_INPUTS[0]) &&
            after.cards.length === 0 && after.emptyText && ctaAgain && writes.length === 0 && after.raw === EMPTY_STORE_RAW,
          `[preview] "${FIRST_SONG_CTA}" → 곡 추가 폼(주소 ${form.hash}, 제목 ${fmt(form.h1s)}, 입력 ${fmt(form.inputs.map((i) => i.name))}) → "취소"(변경 없음) → ` +
            `0곡 화면(주소 "${after.hash}", 카드 ${after.cards.length}개, 등록 버튼 보임=${ctaAgain}), 곡 키 쓰기 ${writes.length}회, 저장값 유지=${after.raw === EMPTY_STORE_RAW}`,
        )
      }
      await context.close()
    })

    // 8(preview): 손상 데이터 → 새로고침, 뷰어 주소로 열기
    await guard('8', async () => {
      const context = await newMobileContext(browser)
      const page = await newPage(context, shared, 'preview-corrupt')
      shared.phase = 'preview-corrupt-setup'
      await page.goto(`${server.origin}/`)
      await waitForListScreen(page)
      for (const c of CORRUPT_CASES) {
        shared.phase = `preview-corrupt-${c.slug}`
        await page.evaluate(([k, v]) => localStorage.setItem(k, v), [SONGS_KEY, c.raw])
        await page.reload()
        await waitForListScreen(page)
        const s = await readState(page)
        const errs = shared.errorsIn([shared.phase])
        expectThat(
          '8',
          s.h1.includes(APP_NAME) && s.cards.length === 0 && errs.consoleErrors.length === 0 && errs.pageErrors.length === 0,
          `[preview ${c.label}] 화면 열림(카드 ${s.cards.length}개, 안내 "${s.alert ?? '없음'}"), 콘솔 에러·예외: ${describeErrors(errs)}`,
        )
        expectThat(
          '8',
          s.initialRaw === c.raw && s.raw === c.raw && songKeyWrites(s.log).length === 0,
          `[preview ${c.label}] 원본 바이트 그대로 보존=${s.raw === c.raw}, 로드 중 곡 키 쓰기 ${songKeyWrites(s.log).length}회(샘플 미주입)`,
        )
        await expectLoadProblemFirst('8', `[preview ${c.label}]`, page, 'corrupted')
        await shot(page, `08-preview-corrupted-${c.slug}.png`)
        // 손상 상태에서 곡 주소로 바로 열어도 화면이 열리고(손상 안내, 곡 액션 없음) 목록으로 돌아갈 수 있어야 한다
        await page.goto(`${server.origin}/#/song/${SAMPLE1.id}`)
        await page.getByRole('heading', { name: NOT_FOUND_TEXT }).waitFor()
        const missing = await inspectUi(page)
        expectThat(
          '8',
          (missing.alerts[0] ?? '').startsWith(LOAD_PROBLEM_TITLE) && onlyBackButtons(missing),
          `[preview ${c.label}] 곡 주소로 열기 → "${NOT_FOUND_TEXT}" + 손상 안내 ${fmt(`${(missing.alerts[0] ?? '없음').slice(0, 20)}…`)}, ` +
            `버튼 ${fmt(buttonNames(missing))}(목록 복귀만)`,
        )
        await page.getByRole('button', { name: BACK_BUTTON_NAME }).last().click()
        await waitForListScreen(page)
        const after = await readState(page)
        expectThat(
          '8',
          after.raw === c.raw && songKeyWrites(after.log).length === 0,
          `[preview ${c.label}] 뷰어 주소로 열기 → "${NOT_FOUND_TEXT}" 안내 → 목록 복귀, 원본 보존=${after.raw === c.raw}`,
        )
      }
      await context.close()
    })

    // E6: localStorage 읽기 예외
    await guard('E6', async () => {
      const context = await newMobileContext(browser)
      await context.addInitScript(() => {
        Storage.prototype.getItem = function () {
          throw new DOMException('E2E: 읽기 차단', 'SecurityError')
        }
      })
      const page = await newPage(context, shared, 'preview-read-error')
      shared.phase = 'preview-read-error'
      await page.goto(`${server.origin}/`)
      await waitForListScreen(page)
      const s = await page.evaluate(() => ({
        h1: document.querySelector('h1')?.textContent.trim(),
        alert: document.querySelector('[role="alert"]')?.innerText.replace(/\s+/g, ' ').trim() ?? null,
        cards: document.querySelectorAll('a[href^="#/song/"]').length,
        writes: window.__e2e.log.length,
      }))
      const errs = shared.errorsIn(['preview-read-error'])
      expectThat(
        'E6',
        s.h1 === APP_NAME && s.cards === 0 && s.writes === 0 && errs.pageErrors.length === 0,
        `화면 열림(제목 "${s.h1}", 안내 "${s.alert ?? '없음'}"), 카드 ${s.cards}개, localStorage 쓰기 ${s.writes}회, 페이지 예외: ${describeErrors(errs)}`,
      )
      await expectLoadProblemFirst('E6', '[getItem 예외]', page, 'unavailable')
      await shot(page, 'E6-read-error.png')
      await context.close()
    })

    // 11: 뷰어 계산 스타일, 긴 가사 스크롤 후 뒤로 버튼
    await guard('11', async () => {
      const context = await newMobileContext(browser)
      const page = await newPage(context, shared, 'preview-viewer')
      shared.phase = 'preview-viewer'
      await page.goto(`${server.origin}/`)
      await waitForListScreen(page)
      const v = await openSongFromList(page, SAMPLE1)
      expectThat(
        '11',
        v.fontSize === '22px' && v.whiteSpace === 'pre-wrap',
        `샘플 1 가사 <${v.tag}> 계산 스타일: font-size ${v.fontSize}, white-space ${v.whiteSpace}, overflow-wrap ${v.overflowWrap}, word-break ${v.wordBreak}; 본문 영역 overflow-y ${v.mainOverflowY}`,
      )
      expectThat('11', v.text === SAMPLE1.lyrics && v.plainLines, `가사 본문이 일반 텍스트로 원문(빈 줄 포함 ${SAMPLE1.lyrics.split('\n').length}줄)과 정확히 같음`)
      await shot(page, '11-viewer-sample1.png')
      await backViaHeader(page, 2)

      // 긴 가사 곡을 저장소 형식대로 추가한다. 여기서는 뷰어 스타일·스크롤만 보므로 곡 추가 폼을 거치지 않고
      // localStorage에 직접 넣는다(폼으로 등록하는 실제 UI 흐름은 Phase 2 E2E가 맡는다)
      const now = Date.now()
      const longLines = []
      for (let i = 1; i <= 60; i += 1) longLines.push(`長い歌詞の${i}行目を歌う`, `나가이 카시노 ${i}교메오 우타우`, '')
      longLines.push(`공백없는긴문자열${'あ'.repeat(80)}${'A'.repeat(160)}`, 'E2E 마지막 줄')
      const longSong = {
        id: 'e2e-long-song',
        title: 'E2E 긴 가사',
        artist: '',
        lyrics: longLines.join('\n'),
        isFavorite: false,
        createdAt: now,
        updatedAt: now,
      }
      await page.evaluate(
        ([k, song]) => {
          const store = JSON.parse(localStorage.getItem(k))
          store.songs.push(song)
          localStorage.setItem(k, JSON.stringify(store))
        },
        [SONGS_KEY, longSong],
      )
      await page.reload()
      await waitForListScreen(page)
      await page.getByRole('link', { name: /E2E 긴 가사/ }).click()
      const main = page.getByRole('main', { name: '가사' })
      await main.waitFor()
      const box = await main.boundingBox()
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      let wheelScrolls = 0
      for (let i = 0; i < 60; i += 1) {
        const before = await main.evaluate((el) => el.scrollTop)
        await page.mouse.wheel(0, 900)
        await sleep(60)
        const after = await main.evaluate((el) => el.scrollTop)
        if (after > before) wheelScrolls += 1
        else if (i > 0) break
      }
      let method = `마우스 휠 ${wheelScrolls}회`
      if (wheelScrolls === 0) {
        await main.evaluate((el) => (el.scrollTop = el.scrollHeight))
        method = '마우스 휠이 스크롤하지 않아 scrollTop 직접 설정'
      }
      const m = await page.evaluate((backName) => {
        const main = document.querySelector('main[aria-label="가사"]')
        const lyric = main.querySelector('p.lyrics-text > .lyric-line:last-child')
        if (lyric?.textContent !== 'E2E 마지막 줄') throw new Error('마지막 가사 줄 불일치')
        const range = document.createRange()
        range.selectNodeContents(lyric)
        const lastLine = range.getBoundingClientRect()
        const mainRect = main.getBoundingClientRect()
        const bottom = Math.min(mainRect.bottom, document.querySelector('footer').getBoundingClientRect().top)
        // 헤더에는 목록 복귀·즐겨찾기·수정·삭제 버튼이 있다. 첫 버튼이 아니라 이름이 '목록으로 돌아가기'인 버튼을 집는다
        const measure = (el) => {
          const r = el.getBoundingClientRect()
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
          return {
            name: el.getAttribute('aria-label') || el.textContent.trim(),
            top: Math.round(r.top),
            bottom: Math.round(r.bottom),
            width: Math.round(r.width),
            height: Math.round(r.height),
            hit: hit !== null && el.contains(hit),
          }
        }
        const headerButtons = Array.from(document.querySelectorAll('header button'), measure)
        const backs = headerButtons.filter((b) => b.name === backName)
        const button = backs[0] ?? { top: -1, bottom: -1, width: 0, height: 0, hit: false }
        return {
          scrollTop: Math.round(main.scrollTop),
          scrollHeight: main.scrollHeight,
          clientHeight: main.clientHeight,
          atBottom: main.scrollTop + main.clientHeight >= main.scrollHeight - 2,
          lastLineVisible: lastLine.height > 0 && lastLine.top >= mainRect.top && lastLine.bottom <= bottom,
          lastLineTop: Math.round(lastLine.top),
          mainBottom: Math.round(bottom),
          docScrollY: window.scrollY,
          docScrollable: document.scrollingElement.scrollHeight > window.innerHeight + 1,
          horizontalOverflow: main.scrollWidth > main.clientWidth || document.documentElement.scrollWidth > window.innerWidth,
          backCount: backs.length,
          button,
          headerButtons,
        }
      }, BACK_BUTTON_NAME)
      expectThat(
        '11',
        m.scrollTop > 0 && m.atBottom && m.lastLineVisible && m.docScrollY === 0 && !m.docScrollable,
        `긴 가사(${longLines.length}줄) 본문 스크롤(${method}): scrollTop ${m.scrollTop}/${m.scrollHeight - m.clientHeight}, 끝 도달=${m.atBottom}, ` +
          `마지막 줄 보임=${m.lastLineVisible}(top ${m.lastLineTop} ≤ 본문 하단 ${m.mainBottom}), 문서 스크롤 ${m.docScrollY}·문서 넘침=${m.docScrollable}`,
      )
      expectThat('11', !m.horizontalOverflow, `공백 없는 긴 문자열 줄바꿈: 가로 넘침=${m.horizontalOverflow}`)
      const usable = (b) => b.hit && b.top >= 0 && b.bottom <= MOBILE.viewport.height && b.width >= 44 && b.height >= 44
      expectThat(
        '11',
        m.backCount === 1 && usable(m.button),
        `스크롤 후 헤더의 "${BACK_BUTTON_NAME}" 버튼 ${m.backCount}개: 화면 안(y ${m.button.top}~${m.button.bottom}, ${m.button.width}x${m.button.height}px), 가려지지 않음=${m.button.hit}`,
      )
      expectThat(
        '11',
        m.headerButtons.length > 0 && m.headerButtons.every(usable),
        `스크롤 후 헤더 버튼 ${m.headerButtons.length}개 모두 화면 안·44px 이상·가려지지 않음: ` +
          m.headerButtons.map((b) => `"${b.name}" y ${b.top}~${b.bottom} ${b.width}x${b.height}px 가려지지 않음=${b.hit}`).join('; '),
      )
      await shot(page, '11-long-song-scrolled.png')
      const back = await backViaHeader(page, 3)
      expectThat('11', back.ok, `스크롤한 상태에서 "${BACK_BUTTON_NAME}" 버튼 클릭 → 목록(카드 ${back.state.cards.length}개, 주소 "${back.state.hash}")`)
      await shot(page, '11-after-back.png')
      const errs = shared.errorsIn(['preview-viewer'])
      expectThat('11', errs.consoleErrors.length === 0 && errs.pageErrors.length === 0, `콘솔 에러·페이지 예외: ${describeErrors(errs)}`)
      await context.close()
    })

    // E2: 잘못된 곡 ID 주소
    await guard('E2', async () => {
      const context = await newMobileContext(browser)
      const page = await newPage(context, shared, 'preview-invalid-id')
      shared.phase = 'preview-invalid-id'
      // 없는 곡 뷰어: 곡이 없으므로 즐겨찾기·수정·삭제 없이 목록 복귀 버튼만, 저장소는 정상이라 불러오기 문제 안내도 없다
      const describeMissing = (ui) => `버튼 ${fmt(buttonNames(ui))}, 알림 ${ui.alerts.length}개`
      await page.goto(`${server.origin}/#/song/no-such-song`)
      await page.getByRole('heading', { name: NOT_FOUND_TEXT }).waitFor()
      await shot(page, 'E2-invalid-id.png')
      const missing1 = await inspectUi(page)
      await page.getByRole('button', { name: BACK_BUTTON_NAME, exact: true }).first().click()
      await waitForListScreen(page)
      const s1 = await readState(page)
      expectThat(
        'E2',
        onlyBackButtons(missing1) && missing1.alerts.length === 0 && s1.cards.length === 2 && s1.hash === '#/',
        `#/song/no-such-song → "${NOT_FOUND_TEXT}"(${describeMissing(missing1)}) → 헤더 버튼 → 목록(주소 "${s1.hash}", 카드 ${s1.cards.length}개)`,
      )
      await page.goto(`${server.origin}/#/song/%E0%A4%A`)
      await page.getByRole('heading', { name: NOT_FOUND_TEXT }).waitFor()
      const missing2 = await inspectUi(page)
      await page.getByRole('button', { name: BACK_BUTTON_NAME, exact: true }).last().click()
      await waitForListScreen(page)
      const s2 = await readState(page)
      expectThat(
        'E2',
        onlyBackButtons(missing2) && missing2.alerts.length === 0 && s2.cards.length === 2,
        `잘못 인코딩된 주소(#/song/%E0%A4%A) → 안내(${describeMissing(missing2)}) → 본문 버튼 → 목록(카드 ${s2.cards.length}개)`,
      )
      const errs = shared.errorsIn(['preview-invalid-id'])
      expectThat('E2', errs.consoleErrors.length === 0 && errs.pageErrors.length === 0, `콘솔 에러·페이지 예외: ${describeErrors(errs)}`)
      await context.close()
    })

    // E4: 레이아웃·색상
    await guard('E4', async () => {
      for (const [label, options] of [['모바일 390', MOBILE], ['데스크톱 1280', DESKTOP]]) {
        const context = await browser.newContext(options)
        shared.phase = 'preview-layout'
        const page = await newPage(context, shared, `preview-layout-${label}`)
        await page.goto(`${server.origin}/`)
        await waitForListScreen(page)
        const l = await page.evaluate(() => {
          const root = document.getElementById('root').firstElementChild
          const r = root.getBoundingClientRect()
          const body = getComputedStyle(document.body)
          return {
            classes: root.className,
            left: Math.round(r.left),
            width: Math.round(r.width),
            height: Math.round(r.height),
            innerWidth: window.innerWidth,
            innerHeight: window.innerHeight,
            bg: body.backgroundColor,
            color: body.color,
            hScroll: document.documentElement.scrollWidth > window.innerWidth,
          }
        })
        const tokens = ['w-full', 'max-w-md', 'mx-auto', 'min-h-dvh'].filter((t) => l.classes.split(/\s+/).includes(t))
        const expectedWidth = Math.min(l.innerWidth, 448)
        expectThat(
          'E4',
          tokens.length === 4 && l.width === expectedWidth && Math.abs(l.left - (l.innerWidth - expectedWidth) / 2) <= 1 &&
            l.height >= l.innerHeight && l.bg === 'rgb(15, 15, 18)' && l.color === 'rgb(245, 245, 247)' && !l.hScroll,
          `${label}: 루트 클래스 ${fmt(tokens)}, 폭 ${l.width}px·왼쪽 ${l.left}px(창 ${l.innerWidth}px), 높이 ${l.height}px, 배경 ${l.bg}, 글자 ${l.color}, 가로 스크롤=${l.hScroll}`,
        )
        if (label.startsWith('데스크톱')) await shot(page, 'E4-desktop-list.png')
        await context.close()
      }
    })

    // E5: 키보드 조작. Phase 1은 'Tab을 최대 10번 눌러 카드에 닿으면 통과, 뷰어에서 Shift+Tab 한 번이면 뒤로 버튼'이었다.
    // 현재 화면에는 카드 앞(데이터 관리·검색창·즐겨찾기만 보기)과 가사 앞(헤더 버튼 네 개)에 컨트롤이 늘어, 거치는 순서를 그대로 단언한다
    await guard('E5', async () => {
      const context = await newMobileContext(browser)
      try {
        const page = await newPage(context, shared, 'preview-keyboard')
        shared.phase = 'preview-keyboard'
        await page.goto(`${server.origin}/`)
        await waitForListScreen(page)
        const firstCardId = (await readState(page)).cards[0]?.id ?? null
        const describeStop = (a) => (a.cardId !== null ? `카드 ${a.cardId}` : a.name ? `"${a.name}"` : `<${a.tag}>`)

        // 목록: 문서 처음에서 Tab → 데이터 관리 → 곡 검색 → 즐겨찾기만 보기 → 첫 카드
        const stops = []
        let focusedId = null
        for (let i = 0; i < MAX_TAB_PRESSES && focusedId === null; i += 1) {
          await page.keyboard.press('Tab')
          const { active } = await inspectUi(page)
          if (active.cardId !== null) focusedId = active.cardId
          else stops.push(active)
        }
        expectThat(
          'E5',
          focusedId !== null && focusedId === firstCardId && sameArray(stops.map((a) => a.name), LIST_TAB_STOPS),
          `목록 Tab 순서: ${[...stops.map(describeStop), focusedId !== null ? `카드 ${focusedId}` : `(${MAX_TAB_PRESSES}번 안에 카드 없음)`].join(' → ')} ` +
            `(기대: ${LIST_TAB_STOPS.map((n) => `"${n}"`).join(' → ')} → 첫 카드 ${firstCardId})`,
        )
        if (focusedId === null) {
          blocked('E5', `Tab ${MAX_TAB_PRESSES}번 안에 카드에 닿지 않아 이후 단계(Enter로 열기·Shift+Tab·복귀)를 실행하지 않음`)
          return
        }

        // Enter → 뷰어, 포커스는 가사 본문
        await page.keyboard.press('Enter')
        await page.getByRole('main', { name: '가사' }).waitFor()
        const opened = await inspectUi(page)
        expectThat(
          'E5',
          opened.hash === `#/song/${encodeURIComponent(focusedId)}` && opened.active.isLyrics,
          `Enter → 뷰어 ${opened.hash}, 포커스 ${describeStop(opened.active)}(가사 본문=${opened.active.isLyrics})`,
        )

        // 가사 본문에서 Shift+Tab → 곡 삭제 → 곡 수정 → 즐겨찾기 → 목록으로 돌아가기
        const backStops = []
        for (let i = 0; i < VIEWER_SHIFT_TAB_STOPS.length; i += 1) {
          await page.keyboard.press('Shift+Tab')
          backStops.push((await inspectUi(page)).active)
        }
        expectThat(
          'E5',
          sameArray(backStops.map((a) => a.name), VIEWER_SHIFT_TAB_STOPS),
          `뷰어 가사 본문에서 Shift+Tab ${backStops.length}회: ${backStops.map(describeStop).join(' → ')} ` +
            `(기대: ${VIEWER_SHIFT_TAB_STOPS.map((n) => `"${n}"`).join(' → ')})`,
        )
        // 다른 버튼(곡 삭제 등)에서 Enter를 누르지 않도록, 포커스가 '목록으로 돌아가기'에 있을 때만 누른다
        const last = backStops.at(-1)
        if (last?.name !== BACK_BUTTON_NAME) {
          blocked('E5', `포커스가 "${BACK_BUTTON_NAME}"가 아니라 ${last ? describeStop(last) : '(없음)'}에 있어 Enter 복귀 단계를 실행하지 않음`)
          return
        }

        // Enter → 목록, 열었던 카드로 포커스 복귀
        await page.keyboard.press('Enter')
        await waitForListScreen(page)
        const returned = await inspectUi(page)
        expectThat(
          'E5',
          (returned.hash === '' || returned.hash === '#/') && returned.active.cardId === focusedId,
          `"${BACK_BUTTON_NAME}"에서 Enter → 목록(주소 "${returned.hash}"), 포커스 복귀 ${describeStop(returned.active)}(기대 카드 ${focusedId})`,
        )
      } finally {
        await context.close()
      }
    })

    // E7 준비: 유지되는 브라우저 프로필에서 온라인 첫 방문(서비스 워커 설치) 후 닫는다.
    // clientsClaim을 쓰지 않으므로 첫 방문 페이지는 제어되지 않는다. 9번과 같이 그때만 온라인에서 한 번 새로고침해 제어를 확인한다
    let profileReady = false
    await guard('E7', async () => {
      const context = await chromium.launchPersistentContext(profileDir, MOBILE)
      try {
        const page = context.pages()[0] ?? (await context.newPage())
        await page.goto(`${server.origin}/`)
        await waitForListScreen(page)
        let sw = await waitForServiceWorker(page)
        const controlledOnFirstVisit = sw.controlled
        if (!sw.controlled) {
          await page.reload()
          await waitForListScreen(page)
          sw = await waitForServiceWorker(page)
        }
        profileReady = sw.controlled
        expectThat(
          'E7',
          sw.controlled,
          `준비: 유지 프로필에서 온라인 첫 방문 → 서비스 워커 ${sw.state}, 제어=${sw.controlled}` +
            `${controlledOnFirstVisit ? ' (첫 방문에서 바로)' : ' (첫 방문은 제어 없음 → 온라인 새로고침 1회 후)'}`,
        )
      } finally {
        await context.close()
      }
    })

    // 9·10: 오프라인 흐름(마지막에 preview 서버를 종료한다)
    await guard('9', () => offlineFlow(browser, server, precacheUrls))

    // E7: 서버가 꺼진 상태에서 같은 프로필로 브라우저를 다시 띄워 오프라인으로 앱을 연다
    await guard('E7', async () => {
      if (!profileReady) throw new Error('준비 단계에서 서비스 워커 제어를 확인하지 못함')
      await stopServer(server)
      const context = await chromium.launchPersistentContext(profileDir, { ...MOBILE, offline: true })
      try {
        const monitor = createMonitor(server.origin)
        const page = context.pages()[0] ?? (await context.newPage())
        monitor.attach(page, 'relaunch')
        monitor.phase = 'relaunch'
        const res = await page.goto(`${server.origin}/`)
        await waitForListScreen(page)
        const s = await readState(page)
        expectThat('E7', s.cards.length === 2, `서버 종료 + 오프라인 + 브라우저 재실행 → 목록 카드 ${s.cards.length}개(응답 ${res?.status()}, 서비스 워커 응답=${res?.fromServiceWorker()})`)
        await roundTrip('E7', page, SAMPLE2, 'header', { prefix: '재실행 후 ' })
        const errs = monitor.errorsIn(['relaunch'])
        const external = monitor.requests.filter((r) => r.external)
        expectThat('E7', errs.consoleErrors.length === 0 && errs.pageErrors.length === 0 && external.length === 0, `재실행 중 외부 요청 ${external.length}건, 콘솔 에러·예외: ${describeErrors(errs)}`)
        await shot(page, 'E7-relaunch-offline.png')
      } finally {
        await context.close()
      }
    })
  } finally {
    const stopped = await stopServer(server)
    expectThat('E8', !stopped.portOpen && stopped.remaining.length === 0, `preview 서버 종료: 포트 ${server.port} 열림=${stopped.portOpen}, 남은 프로세스 ${fmt(stopped.remaining)}`)
    removeTempDir(profileDir)
  }
}

/** navigator.serviceWorker.ready를 기다리고, 현재 페이지가 제어되는지 확인한다(최대 timeoutMs) */
async function waitForServiceWorker(page, timeoutMs = 20_000) {
  const sw = await page.evaluate(async (timeoutMs) => {
    if (!('serviceWorker' in navigator)) return { supported: false }
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ])
    return { supported: true, ready: reg !== null, scope: reg?.scope, state: reg?.active?.state ?? '없음', script: reg?.active?.scriptURL }
  }, timeoutMs)
  const controlled = await page
    .waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 5000 })
    .then(() => true, () => false)
  return { ...sw, controlled }
}

async function offlineFlow(browser, server, precacheUrls) {
  const context = await newMobileContext(browser)
  const monitor = createMonitor(server.origin)
  const page = await newPage(context, monitor, 'offline-main')
  // 10번 오프라인 집계까지 도달했는지. 중간에 멈추면 10번은 '미검증'으로 남긴다(온라인 참고값만으로 통과 처리하지 않음)
  let offlineTallied = false
  try {
    // 온라인 첫 방문 → 서비스 워커 활성화·제어 확인
    monitor.phase = 'online'
    await page.goto(`${server.origin}/`)
    await waitForListScreen(page)
    let sw = await waitForServiceWorker(page)
    expectThat('9', sw.ready && sw.state === 'activated', `온라인 첫 방문: navigator.serviceWorker.ready → 상태 ${sw.state}, scope ${sw.scope}, 스크립트 ${sw.script}`)
    let reloadedOnline = false
    if (!sw.controlled) {
      reloadedOnline = true
      await page.reload()
      await waitForListScreen(page)
      sw = await waitForServiceWorker(page)
    }
    expectThat('9', sw.controlled, `현재 페이지 제어(controller): ${sw.controlled ? '있음' : '없음'}${reloadedOnline ? ' — 온라인 새로고침 1회 후' : ' — 첫 방문에서 바로'}`)

    const cached = await page.evaluate(async () => {
      const out = {}
      for (const name of await caches.keys()) {
        const cache = await caches.open(name)
        out[name] = (await cache.keys()).map((req) => new URL(req.url).pathname.replace(/^\//, ''))
      }
      return out
    })
    const cachedPaths = Object.values(cached).flat()
    const notCached = (precacheUrls ?? []).filter((u) => !cachedPaths.includes(u))
    expectThat(
      '9',
      precacheUrls?.length > 0 && notCached.length === 0,
      `Cache Storage ${fmt(Object.keys(cached))}: ${cachedPaths.length}개 항목, sw.js precache 목록 중 미저장 ${notCached.length}개${notCached.length ? `(${notCached.join(', ')})` : ''}`,
    )
    const onlineExternal = monitor.requests.filter((r) => r.external)
    expectThat('10', onlineExternal.length === 0, `(참고) 온라인 첫 방문 중 외부 요청 ${onlineExternal.length}건${onlineExternal.length ? `: ${onlineExternal.map((r) => r.url).join(', ')}` : ''}`)

    // 오프라인 전환. 네트워크가 실제로 막혔는지 캐시에 없는 주소로 한 번 확인한다(이 요청은 10번 집계에서 뺀다)
    await context.setOffline(true)
    monitor.phase = 'offline-probe'
    const probe = await page.evaluate(async () => {
      try {
        const res = await fetch(`/__e2e-offline-probe?${Date.now()}`, { cache: 'no-store' })
        return `응답 ${res.status}`
      } catch (err) {
        return `실패(${err.name})`
      }
    })
    const onLine = await page.evaluate(() => navigator.onLine)
    expectThat('9', !onLine && probe.startsWith('실패'), `context.setOffline(true): navigator.onLine=${onLine}, 캐시에 없는 주소 fetch → ${probe} (오프라인 에뮬레이션 유효)`)

    // 일반 새로고침 → 목록 → 두 곡 열람·뒤로가기
    monitor.phase = 'offline'
    const reloadRes = await page.reload()
    await waitForListScreen(page)
    const list = await readState(page)
    expectThat(
      '9',
      list.cards.length === 2 && reloadRes?.fromServiceWorker() === true,
      `오프라인 일반 새로고침(page.reload): 응답 ${reloadRes?.status()}, 서비스 워커 응답=${reloadRes?.fromServiceWorker()}, 목록 카드 ${list.cards.length}개 ${fmt(cardIds(list))}`,
    )
    await shot(page, '09-offline-list.png')
    await roundTrip('9', page, SAMPLE1, 'header', { prefix: '[오프라인] ', screenshot: '09-offline-song1.png' })
    await roundTrip('9', page, SAMPLE2, 'browser', { prefix: '[오프라인] ', screenshot: '09-offline-song2.png' })
    await roundTrip('9', page, SAMPLE1, 'browser', { prefix: '[오프라인] ' })
    await roundTrip('9', page, SAMPLE2, 'header', { prefix: '[오프라인] ' })

    // 오프라인에서 새 탭으로 곡 주소를 바로 열기(앱을 다시 여는 경우)
    const tab = await newPage(context, monitor, 'offline-tab')
    await tab.goto(`${server.origin}/#/song/${SAMPLE2.id}`)
    await tab.getByRole('main', { name: '가사' }).waitFor()
    const tv = await readViewer(tab, SAMPLE2.marker)
    const tabBack = await backViaHeader(tab, 2)
    expectThat('9', viewerMatches(tv, SAMPLE2) && tabBack.ok, `[오프라인] 새 탭에서 곡 주소 바로 열기 → ${describeViewer(tv)} → 헤더 뒤로 → 목록(카드 ${tabBack.state.cards.length}개)`)
    await tab.close()

    // 교차 확인: preview 서버 프로세스를 종료한 상태에서도 새로고침되는지
    const stopped = await stopServer(server)
    const direct = await httpGet(`${server.origin}/`).then((r) => `응답 ${r.status}`, (e) => `연결 실패(${e.code})`)
    expectThat('9', !stopped.portOpen && direct.startsWith('연결 실패'), `preview 서버 종료: 포트 닫힘=${!stopped.portOpen}, 남은 프로세스 ${stopped.remaining.length}개, Node에서 직접 요청 → ${direct}`)
    monitor.phase = 'killed-offline'
    const r1 = await page.reload()
    await waitForListScreen(page)
    const k1 = await readState(page)
    expectThat('9', k1.cards.length === 2, `[서버 종료·오프라인] 새로고침 → 목록 카드 ${k1.cards.length}개(서비스 워커 응답=${r1?.fromServiceWorker()})`)
    await roundTrip('9', page, SAMPLE1, 'header', { prefix: '[서버 종료·오프라인] ' })
    await context.setOffline(false)
    monitor.phase = 'killed-online'
    const r2 = await page.reload()
    await waitForListScreen(page)
    const k2 = await readState(page)
    expectThat('9', k2.cards.length === 2, `[서버 종료·온라인] 새로고침 → 목록 카드 ${k2.cards.length}개(서비스 워커 응답=${r2?.fromServiceWorker()})`)
    await roundTrip('9', page, SAMPLE2, 'browser', { prefix: '[서버 종료·온라인] ' })
    await shot(page, '09-server-killed-list.png')

    // 10: 오프라인 이후 요청·콘솔 집계
    const phases = ['offline', 'killed-offline', 'killed-online']
    const inPhases = (e) => phases.includes(e.phase)
    const external = monitor.requests.filter((r) => inPhases(r) && r.external)
    const errs = monitor.errorsIn(phases)
    const failed = monitor.failed.filter(inPhases)
    const notFromSW = monitor.responses.filter((r) => inPhases(r) && !r.fromSW && !r.url.startsWith('data:'))
    const total = monitor.requests.filter(inPhases).length
    expectThat('10', external.length === 0, `오프라인 전환 이후 요청 ${total}건 중 외부(다른 origin) 요청 ${external.length}건${external.length ? `: ${external.map((r) => r.url).join(', ')}` : ''}`)
    expectThat('10', errs.consoleErrors.length === 0 && errs.pageErrors.length === 0, `오프라인 전환 이후 콘솔 에러 ${errs.consoleErrors.length}건, 페이지 예외 ${errs.pageErrors.length}건: ${describeErrors(errs)}`)
    expectThat(
      '10',
      failed.length === 0 && notFromSW.length === 0,
      `실패한 요청 ${failed.length}건${failed.length ? ` (${failed.map((f) => `${f.url} ${f.error}`).join(', ')})` : ''}, 서비스 워커를 거치지 않은 응답 ${notFromSW.length}건` +
        `${notFromSW.length ? ` (${notFromSW.map((r) => r.url).join(', ')})` : ''}`,
    )
    const probeNoise = monitor.console.filter((e) => e.phase === 'offline-probe').length
    info('10', `콘솔 경고 ${errs.consoleWarnings.length}건, 오프라인 확인용 probe 요청이 남긴 콘솔 메시지 ${probeNoise}건(집계 제외)`)
    offlineTallied = true
  } finally {
    if (!offlineTallied) blocked('10', '오프라인 흐름(9번)이 중간에 멈춰 오프라인 중 요청·콘솔을 집계하지 못함')
    await context.close()
  }
}

// ───────────────────────── 실행 ─────────────────────────

function printSummary() {
  console.log('\n══════════ E2E 검증 결과 ══════════')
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

async function main() {
  const startedAt = new Date()
  // 이전 실행의 결과 JSON을 먼저 지운다. 결과 JSON은 끝까지 실행했을 때만 쓰고 중단 신호 처리기는 쓰지 않으므로, 지우지 않으면
  // 중단된 실행 뒤에도 지난 실행의 결과가 남아 이번 결과로 읽힐 수 있다
  if (RESULTS_JSON) rmSync(RESULTS_JSON, { force: true })
  mkdirSync(SHOTS_DIR, { recursive: true })
  // 이전 실행의 스크린샷(이 스크립트가 만든 이름 형식)만 지운다
  for (const name of readdirSync(SHOTS_DIR)) {
    if (/^(\d\d|E\d)-[\w-]+\.png$/.test(name)) rmSync(path.join(SHOTS_DIR, name))
  }
  console.log(`노래방 가사 PWA E2E 검증 — 저장소 ${ROOT}, 스크린샷 ${SHOTS_DIR}`)

  let playwright
  try {
    playwright = loadPlaywright()
  } catch (err) {
    console.error(err.message)
    process.exitCode = 1
    return
  }
  const { chromium } = playwright

  console.log('\n▶ 1. npm install')
  await guard('1', checkInstall)

  let browser
  try {
    browser = await chromium.launch()
    console.log(`\n▶ 2·6·7·8. 개발 서버 (Chromium ${browser.version()})`)
    // 단계 밖에서 난 예외(서버·브라우저 문제 등)는 그 단계의 대표 항목에 실패로 기록하고 계속한다
    await guard('2', () => devPhase(browser))

    console.log('\n▶ 3. npx vitest run')
    await guard('3', checkUnitTests)

    console.log('\n▶ 4. npm run build')
    let buildOk = false
    await guard('4', async () => {
      buildOk = await checkBuild()
    })
    let precacheUrls = null
    if (buildOk) {
      await guard('E1', async () => {
        precacheUrls = checkDistArtifacts()
      })
      console.log('\n▶ 5·6·7·8·9·10·11. 미리보기 서버')
      await guard('5', () => previewPhase(browser, chromium, precacheUrls))
    } else {
      for (const id of ['5', '6', '7', '8', '9', '10', '11', 'E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7']) {
        blocked(id, '빌드 결과가 없어 미리보기 단계를 실행하지 못함')
      }
    }
  } finally {
    if (browser) await browser.close().catch(() => {})
    for (const server of startedServers) await stopServer(server)
    killAllSync()
    try {
      removeTempDir(CHILD_TMP)
    } catch (err) {
      console.error(`임시 디렉터리를 지우지 못함(${CHILD_TMP}): ${errMsg(err)}`)
    }
  }

  printSummary()
  const failed = [...checks.values()].filter((c) => statusOf(c) === '실패')
  if (RESULTS_JSON) {
    const json = {
      startedAt: startedAt.toISOString(),
      finishedAt: new Date().toISOString(),
      root: ROOT,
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

main().catch((err) => {
  console.error(`검증 스크립트 오류: ${err?.stack ?? err}`)
  killAllSync()
  process.exitCode = 1
})
