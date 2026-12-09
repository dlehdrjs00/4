#!/usr/bin/env node
/**
 * 노래방 가사 PWA · Phase 2 브라우저(E2E) 검증 스크립트
 * 곡 등록·수정·삭제, 검색, 즐겨찾기를 실제 화면 조작(클릭·탭·키보드·브라우저 뒤로가기·새로고침·오프라인)으로 확인한다.
 *
 * 실행: npm run verify:phase2   (= node scripts/verify-phase2.mjs [옵션])
 *
 * 흐름
 * 1. Vite JS API로 운영 빌드를 이 스크립트가 만든 OS 임시 디렉터리에 만든다(저장소 dist/는 쓰지도 읽지도 않는다).
 *    빌드하는 동안 TMPDIR·TMP·TEMP도 그 임시 디렉터리로 돌려, workbox-build가 남기는 임시 파일까지 함께 지운다.
 * 2. Node http로 정적 서버를 127.0.0.1의 빈 포트에 직접 띄운다. P09는 별도 서버를 띄웠다가 꺼서 오프라인을 교차 확인한다.
 * 3. 헤드리스 Chromium(390x844 모바일 에뮬레이션·터치, deviceScaleFactor 1)에서 항목마다 새 브라우저 컨텍스트(새 프로필)로
 *    실제 화면을 조작한다. 항목마다 통과/실패/미검증과 관찰값을 출력하고, 실패가 하나라도 있으면 종료 코드 1로 끝난다.
 *
 * 항목(Phase 2 지시서 5절 3항, QA 판정표 3절 01~09를 그대로 옮김)
 *   B    운영 빌드(임시 디렉터리)·정적 서버
 *   P01  이전 데이터: 승인 버전 형식({initialized:true,songs:[...]})의 사용자 곡 3개(별 켠 곡, CRLF·들여쓰기 가사 곡,
 *        번호 없는 곡)와 설정 {fontSize:28,showOriginal:false,autoStyleLyrics:true} → 기존 ID·별·가사·설정 원문 유지,
 *        샘플 미혼입, 뷰어 글자 28px. 새 프로필 → 샘플 2곡. 전부 삭제한 프로필 → 0곡 + '첫 번째 곡 등록하기'
 *   P02  등록·수정: '곡 추가' → 가수 없이 TJ 00123·금영 00541·들여쓰기·빈 줄·일한 혼합 가사 저장 → 새 ID 뷰어·새로고침·저장값
 *        원문 일치. 가수·번호를 채워 저장 → 다시 지워 저장(가수 '', 번호 속성 없음), 같은 ID·createdAt·별 유지, updatedAt 증가.
 *        CRLF 가사 곡의 제목만 수정 → 가사 원문 유지. 신규·수정 폼 연속 제출(저장 더블클릭·같은 자리 빠른 두 번 탭·Enter 3회)
 *        → 신규 1건·쓰기 1회, 그리고 두 번째 입력이 바뀐 화면(뷰어)의 같은 자리 버튼을 누르지 않음(대화상자·별 변화 없음)
 *   P03  검증·이탈: 제목만 비움·가사만 공백·둘 다 비움·보이지 않는 문자만(U+200B·U+3164) → 필드 오류·첫 오류 포커스·쓰기 0회.
 *        일본어·이모지 저장. 신규·수정 × 앱 '취소'·브라우저 뒤로가기 × '머무르기'·'나가기'(+ 거절 뒤 재시도).
 *        원래 값으로 되돌린 폼·저장 성공 뒤 경고 없음, 저장 뒤 뒤로가기로 폼 재진입 없음, 직접 연 #/new·#/edit/<id> 취소
 *   P04  검색·별: QA 2절 데이터(A~D, 가사에 '반딧불')로 검색 예시를 실제 입력으로 재현(카드 순서), X·필터 초기화, 검색 중 쓰기 0회.
 *        카드 별 터치·키보드(Tab 뒤 Enter·Space) → URL 불변·즉시 정렬. 뷰어 별 → 가사 scrollTop 유지.
 *        즐겨찾기만 보기 중 별 끄기 → 카드 빠짐. 목록 복귀·새로고침 뒤 저장된 별과 일치. 동률(updatedAt 같음) → 저장 순서
 *   P05  삭제·빈 상태: 삭제 대화상자 취소·Esc → 같은 뷰어·쓰기 0회, 확인 → 그 곡만 삭제·목록. 마지막 곡까지 삭제 → 새로고침
 *        → '첫 번째 곡 등록하기' → #/new. 필터 결과 0건 → '필터 초기화' → 전체
 *   P06  쓰기 실패·재시도: 곡 키 쓰기만 예외인 동안 신규·수정·별(목록·뷰어)·삭제 → 안내(role=alert)·저장 원문·초안·별·카드·화면 유지,
 *        해제 뒤 같은 입력으로 재시도 → 한 번만 반영. 열린 수정 폼의 곡을 저장값에서 지운 뒤 저장 → not-found 안내·새 곡 없음
 *   P07  손상 잠금: 깨진 JSON·'정상 곡 + 공백 제목 곡'·'정상 곡 + 공백 가사 곡' 원문 → 목록·직접 주소(#/song·#/new·#/edit)의
 *        손상 안내, 0곡 화면·CTA·검색·곡 추가 없음(주소마다 새 탭). 정상 상태로 화면을 연 뒤 손상 3종 × 동작 5종(신규 저장·수정 저장·
 *        뷰어 별·뷰어 삭제·목록 별) 주입 → 손상 안내·쓰기 0회·원문 ===. 손상 화면과 실제 0곡 화면 구분
 *   P08  이동·접근성: 검색·필터 중 뷰어·폼 왕복 뒤 유지, 직접 연 신규·수정·뷰어 주소 취소·복귀, 없는 ID(#/song/x·#/edit/x),
 *        320x568 배치(검색 바 고정, TJ·금영 한 줄, 저장 버튼, 마지막 카드), 키보드만으로 카드·별·수정·삭제·목록 복귀,
 *        화면을 바꾸는 버튼(뷰어 '곡 수정', 수정 폼 '취소', 삭제·이탈 대화상자의 확인)을 더블클릭·빠른 두 번 탭 → 두 번째 입력이
 *        바뀐 화면의 같은 자리 컨트롤을 누르지 않음(판정표 문구를 넘어선 보강 점검), 높이를 줄인 화면(390x400, 가상 키보드 근사)의 저장 버튼
 *   P09  오프라인 회귀: 온라인 첫 방문(서비스 워커 activated, 제어되지 않으면 온라인 새로고침 1회) → 오프라인 전환·서버 종료
 *        → 실제 UI로 신규 저장 → 새로고침 → 수정 → 새로고침 → 별 → 새로고침 → 검색 → 삭제 → 새로고침(단계마다 저장값·화면 확인).
 *        A/B 업데이트(열람 중 업데이트 대기·창을 닫은 뒤 오프라인 재실행)는 npm run verify:update가 맡는다(정보로만 출력)
 *   N    모든 단계: 외부 요청 0건, 콘솔 에러 0건(의도한 쓰기 실패·손상 주입 구간은 따로 표시), 잡히지 않은 예외 0건,
 *        앱이 띄우는 alert·confirm 0건
 *   R    실기기·설치본(Android Chrome·iOS Safari 홈 화면): 이 환경에서 확인할 수 없어 미검증으로 남긴다
 *   C    정리: 서버 포트 닫힘·브라우저 종료·임시 디렉터리 삭제
 *
 * 고정 데이터·실패 주입·계측은 이 스크립트 안에서만 한다(앱 코드에는 테스트용 훅이 없다).
 * - 고정 데이터: browser.newContext({ storageState })로 앱이 처음 열리기 전에 localStorage에 넣는다.
 *   화면을 연 뒤의 손상·삭제 주입은 아래 계측을 거치지 않는 원래 setItem(window.__p2.rawSet)으로 한다.
 * - 실패 주입: Storage.prototype.setItem을 감싸, 스위치(window.__p2.failSongWrites)가 켜진 동안 곡 키(karaoke.songs.v1)
 *   쓰기에서만 QuotaExceededError를 던진다. 읽기와 다른 키는 그대로다.
 * - 계측: localStorage setItem·removeItem·clear 호출(키·값·주입 실패 여부), HTMLDialogElement.prototype.showModal 호출 수,
 *   문서에 전달된 click(버튼 이름·event.detail·그때 주소), beforeunload 대화상자 수(Playwright dialog 이벤트. 수락해 이동을
 *   이어 간다). 기록은 문서 단위라 새로고침하면 비워진다.
 *
 * 전제 조건: scripts/verify-e2e.mjs·verify-sw-update.mjs와 같다. Node 20 이상, 프로젝트 의존성 설치(npm ci), 전역 Playwright와
 * 미리 설치된 Chromium(이 스크립트는 `playwright install`을 실행하지 않는다). 외부 네트워크는 필요 없다. 전체 약 1분 30초 걸린다.
 * - 브라우저 뒤로가기는 page.goBack()(CDP 히스토리 이동 = 브라우저 주도 이동)으로, 주소 직접 입력은 page.goto()로 대신한다.
 *   실제 휴대폰의 시스템 뒤로가기·스와이프 제스처, 화면 키보드는 이 환경에서 재현하지 못한다(390x400 뷰포트는 근사).
 * - 끝나면(실패·Ctrl+C 포함) 브라우저·서버를 닫고 임시 디렉터리(빌드)를 지운다. 스크린샷 디렉터리는 남긴다.
 *
 * 옵션
 *   --only=P02,P04  지정한 항목만 실행한다(나머지 P 항목은 미검증으로 남는다)
 * 환경 변수
 *   E2E_SHOTS_DIR     스크린샷 디렉터리(기본: <OS 임시 디렉터리>/karaoke-phase2-shots). deviceScaleFactor 1
 *   E2E_RESULTS_JSON  결과를 JSON으로도 저장할 파일 경로(선택)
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
const ALL_SCENARIOS = ['P01', 'P02', 'P03', 'P04', 'P05', 'P06', 'P07', 'P08', 'P09']
const ONLY = (() => {
  const arg = ARGS.find((a) => a.startsWith('--only='))
  return arg ? arg.slice('--only='.length).split(',').map((s) => s.trim().toUpperCase()).filter(Boolean) : null
})()
const SHOTS_DIR = path.resolve(process.env.E2E_SHOTS_DIR || path.join(os.tmpdir(), 'karaoke-phase2-shots'))
const RESULTS_JSON = process.env.E2E_RESULTS_JSON ? path.resolve(process.env.E2E_RESULTS_JSON) : null

/** 앱의 저장 키(src/storage/songStorage.ts의 SONGS_STORAGE_KEY·SETTINGS_STORAGE_KEY와 같아야 한다) */
const SONGS_KEY = 'karaoke.songs.v1'
const SETTINGS_KEY = 'karaoke.settings.v1'
/** 목록 제목(src/documentTitle.ts의 APP_NAME) */
const APP_NAME = '노래방 가사'
const EMPTY_STORE_RAW = '{"initialized":true,"songs":[]}'

// 화면 문구·접근 가능한 이름(팀 설계 계약 D와 같아야 한다)
const T = {
  empty: '저장된 곡이 없어요',
  firstCta: '첫 번째 곡 등록하기',
  noMatch: '일치하는 곡이 없습니다',
  resetFilter: '필터 초기화',
  addSong: '곡 추가',
  search: '곡 검색',
  clearSearch: '검색어 지우기',
  favoritesOnly: '즐겨찾기만 보기',
  back: '목록으로 돌아가기',
  favorite: '즐겨찾기',
  edit: '곡 수정',
  delete: '곡 삭제',
  deleteConfirm: '이 곡을 삭제할까요? 삭제 후에는 복구할 수 없습니다.',
  deleteOk: '삭제',
  leaveConfirm: '작성 중인 내용이 사라집니다. 나가시겠습니까?',
  stay: '머무르기',
  leave: '나가기',
  save: '저장',
  cancel: '취소',
  newHeading: '곡 추가',
  editHeading: '곡 수정',
  titleError: '곡 제목을 입력해 주세요.',
  lyricsError: '가사를 입력해 주세요.',
  notFound: '곡을 찾을 수 없어요',
  loadProblem: '저장된 곡을 불러오지 못했어요',
}
/** 폼 필드 레이블 */
const LABELS = { title: '곡 제목', artist: '가수', tj: 'TJ 번호', ky: '금영(KY) 번호', lyrics: '가사' }
/** 저장소가 돌려주는 실패 안내(src/storage/songStorage.ts의 FAILURE_MESSAGES). 화면 안내가 이 문구를 재사용하는지 본다 */
const STORAGE_MESSAGE = {
  'write-failed': '저장 공간이 부족하거나 저장하지 못했어요.',
  'not-found': '곡을 찾을 수 없어요.',
  corrupted: '저장된 곡 데이터가 손상돼 변경 내용을 저장하지 않았어요.',
}
const starName = (title) => `${title.trim()} 즐겨찾기`
const songHash = (id) => `#/song/${encodeURIComponent(id)}`
const editHash = (id) => `#/edit/${encodeURIComponent(id)}`
/** 목록 주소. 첫 로드 항목은 해시가 비어 있고, 앱이 바꾼 목록 주소는 '#/'다 */
const isListHash = (hash) => hash === '' || hash === '#' || hash === '#/'

/** 휴대폰 화면(390x844, deviceScaleFactor 1, 터치). verify-e2e.mjs와 같다 */
const MOBILE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
  locale: 'ko-KR',
}

// ───────────────────────── 고정 데이터 ─────────────────────────

/**
 * P01·P02·P03·P06: 승인 버전(46c686b) 형식으로 저장돼 있던 사용자 곡 3개. 별 켠 곡, CRLF·들여쓰기·탭 가사 곡,
 * 번호 없는 곡(ID에 공백·'/'·'#'·한글이 들어가 주소 인코딩도 확인한다). 저장 순서와 표시 순서가 다르다.
 */
const LEGACY_SONGS = [
  {
    id: 'legacy-0001-fav',
    title: '별빛 정류장',
    artist: 'Haru',
    tjNumber: '00777',
    kyNumber: '01234',
    lyrics: '星の停留所で\n호시노 테이류우조데\n\n반짝이는 밤',
    isFavorite: true,
    createdAt: 1735689600000,
    updatedAt: 1735689605000,
  },
  {
    id: 'legacy-0002-crlf',
    title: '줄바꿈 원문',
    artist: '미오',
    tjNumber: '12345',
    lyrics: '  夜の街を歩く\r\n  요루노 마치오 아루쿠\r\n\r\n\t들여쓴 줄  \r\n마지막 줄 ',
    isFavorite: false,
    createdAt: 1735689601000,
    updatedAt: 1735689602000,
  },
  {
    id: 'legacy 0003/번호#없음',
    title: '번호 없는 곡',
    artist: '',
    lyrics: '번호가 없어요\n  둘째 줄',
    isFavorite: false,
    createdAt: 1735689603000,
    updatedAt: 1735689604000,
  },
]
const LEGACY_SONGS_RAW = JSON.stringify({ initialized: true, songs: LEGACY_SONGS })
const LEGACY_SETTINGS_RAW = JSON.stringify({ fontSize: 28, showOriginal: false, autoStyleLyrics: true })
/** 즐겨찾기 먼저, 각 그룹은 updatedAt 내림차순 */
const LEGACY_ORDER = ['legacy-0001-fav', 'legacy 0003/번호#없음', 'legacy-0002-crlf']

/** 첫 실행 때 앱이 넣는 샘플 두 곡(src/data/sampleSongs.ts) */
const SAMPLES = [
  { id: 'sample-paper-moon-walk', title: '종이달 산책' },
  { id: 'sample-blue-umbrella', title: '파란 우산' },
]

/** P04·P08: QA 판정표 2절 데이터. 저장 배열 순서 A, B, C, D. 모든 가사에 검색 제외를 확인할 '반딧불'이 있다 */
function qaSong(id, title, artist, tjNumber, kyNumber, isFavorite, updatedAt, lyrics) {
  return {
    id,
    title,
    artist,
    ...(tjNumber ? { tjNumber } : {}),
    ...(kyNumber ? { kyNumber } : {}),
    lyrics,
    isFavorite,
    createdAt: 10,
    updatedAt,
  }
}
const D_LONG_LINES = Array.from({ length: 120 }, (_, i) =>
  i % 2 === 0 ? `${i + 1}行目 夜明けの道を歩く` : `${i + 1}번째 줄 요아케노 미치오 아루쿠`,
)
const QA_SONGS = [
  qaSong('A', '유리별', 'Haru', '00123', '53001', true, 100, '유리 같은 밤\n반딧불이 날아요'),
  qaSong('B', 'Glass Moon', '하루', '10020', '00541', false, 400, 'glass night\n반딧불 하나'),
  qaSong('C', '종이별', 'Haru', '', '72009', true, 300, '종이 접는 밤\n반딧불 둘'),
  // D의 가사(120줄 넘음)에는 다른 곡의 검색어(별·moon·Haru·0012·0054)를 넣었다. 가사가 검색 대상이면 D가 결과에 끼어든다
  qaSong('D', '새벽길', '미오', '81128', '', false, 200, ['별빛 moon Haru 0012 0054 반딧불', ...D_LONG_LINES].join('\n')),
]
const QA_RAW = JSON.stringify({ initialized: true, songs: QA_SONGS })
const qaTitle = (id) => QA_SONGS.find((s) => s.id === id).title
/** QA 2절 마지막 행: C와 A의 수정 시각을 같게 하면 원래 상대 순서 A, C */
const QA_TIE_RAW = JSON.stringify({
  initialized: true,
  songs: QA_SONGS.map((s) => (s.id === 'A' || s.id === 'C' ? { ...s, updatedAt: 300 } : s)),
})
/** P08 좁은 화면: 목록이 스크롤되도록 곡을 더 넣는다 */
const LAYOUT_RAW = JSON.stringify({
  initialized: true,
  songs: [
    ...QA_SONGS,
    ...Array.from({ length: 10 }, (_, i) =>
      qaSong(`E${String(i + 1).padStart(2, '0')}`, `추가 곡 ${i + 1}`, '테스트', `9000${i}`, '', false, 50 + i, `추가 곡 ${i + 1} 가사\n둘째 줄`),
    ),
  ],
})

/** P02: 폼으로 등록하는 곡(가수 없음, 선행 0 번호, 들여쓰기·연속 빈 줄·일한 혼합·앞뒤 공백·끝 줄바꿈) */
const NEW_SONG = {
  title: '夜に駆ける 요루니 카케루',
  tj: '00123',
  ky: '00541',
  lyrics:
    '  沈むように溶けてゆくように\n  시즈무 요오니 토케테 유쿠 요오니\n\n\n二人だけの空が広がる夜に\n후타리다케노 소라가 히로가루 요루니  \n',
}
/** P03: 일본어·이모지가 든 유효 입력 */
const EMOJI_SONG = { title: '夜明け 🎤 새벽', lyrics: '朝が来る 🌅\n아사가 쿠루 ✨\n\n  들여쓴 줄 🎶' }
/** P09: 오프라인에서 등록·수정하는 곡 */
const OFFLINE_SONG = { title: '오프라인 등록 곡', tj: '04321', lyrics: 'オフライン\n오후라인\n\n  비행기 모드에서 저장' }
const OFFLINE_EDIT = { title: '오프라인 수정 곡', lyrics: 'オフライン 修正\n오후라인 슈우세이' }

/** P07: 정상 곡 두 개와 손상 원문 세 가지(원문을 문자열 그대로 보존해야 한다) */
const P07_OK = { id: 'p07-ok', title: '정상 곡', artist: '', lyrics: '정상 가사', isFavorite: false, createdAt: 1, updatedAt: 1 }
const P07_OK2 = { id: 'p07-ok2', title: '정상 곡 둘', artist: '하루', tjNumber: '01111', lyrics: '정상 가사 둘', isFavorite: true, createdAt: 2, updatedAt: 2 }
const P07_NORMAL_RAW = JSON.stringify({ initialized: true, songs: [P07_OK, P07_OK2] })
const CORRUPT_CASES = [
  { slug: 'syntax', label: '깨진 JSON', raw: '{"initialized":true,"songs":[{"id":"p07-ok","title":"정상 곡"' },
  {
    slug: 'blank-title',
    label: '정상 곡 + 공백 제목 곡',
    raw: JSON.stringify({ initialized: true, songs: [P07_OK, { ...P07_OK2, title: ' \u{3000}\t' }] }),
  },
  {
    slug: 'blank-lyrics',
    label: '정상 곡 + 공백 가사 곡',
    raw: JSON.stringify({ initialized: true, songs: [P07_OK, { ...P07_OK2, lyrics: '\n \u{200B}\n' }] }),
  },
]
const corruptCase = (slug) => CORRUPT_CASES.find((c) => c.slug === slug)

/**
 * 모든 문서에 앱보다 먼저 넣는 계측·실패 주입 스크립트(window.__p2).
 * - writes: localStorage setItem·removeItem·clear 호출. failed는 주입한 예외로 실패한 호출이다
 * - failSongWrites: true인 동안 곡 키 setItem만 QuotaExceededError로 실패시킨다(읽기·다른 키는 그대로)
 * - rawSet: 기록·주입을 거치지 않는 원래 setItem(화면을 연 뒤 저장값을 바꾸는 시험 준비용)
 * - showModal: HTMLDialogElement.prototype.showModal 호출(대화상자 문구)
 * - clicks: 문서에 전달된 click 이벤트(눌린 버튼·링크 이름, event.detail, 그때 주소). 연속 제출 증거용
 * - reset(): 기록을 비운다(시험할 동작 직전에 부른다)
 */
const INIT_SCRIPT = `(() => {
  const SONGS_KEY = ${JSON.stringify(SONGS_KEY)};
  const t = { writes: [], showModal: [], failSongWrites: false };
  const proto = Storage.prototype;
  const set = proto.setItem, remove = proto.removeItem, clear = proto.clear;
  const isLocal = (s) => { try { return s === window.localStorage; } catch { return false; } };
  proto.setItem = function (k, v) {
    if (isLocal(this)) {
      const key = String(k);
      const failed = key === SONGS_KEY && t.failSongWrites;
      t.writes.push({ op: 'setItem', key, value: String(v), failed });
      if (failed) throw new DOMException('verify-phase2: 의도한 쓰기 실패', 'QuotaExceededError');
    }
    return set.call(this, k, v);
  };
  proto.removeItem = function (k) {
    if (isLocal(this)) t.writes.push({ op: 'removeItem', key: String(k), failed: false });
    return remove.call(this, k);
  };
  proto.clear = function () {
    if (isLocal(this)) t.writes.push({ op: 'clear', key: null, failed: false });
    return clear.call(this);
  };
  t.rawSet = (k, v) => set.call(window.localStorage, k, v);
  t.clicks = [];
  window.addEventListener('click', (e) => {
    const el = e.target instanceof Element ? e.target.closest('button, a') : null;
    const name = el ? (el.getAttribute('aria-label') || el.textContent.replace(/\\s+/g, ' ').trim().slice(0, 20)) : String(e.target && e.target.nodeName);
    t.clicks.push({ name, detail: e.detail, hash: location.hash });
  }, true);
  t.reset = () => { t.writes.length = 0; t.showModal.length = 0; t.clicks.length = 0; };
  if (typeof HTMLDialogElement !== 'undefined') {
    const showModal = HTMLDialogElement.prototype.showModal;
    HTMLDialogElement.prototype.showModal = function (...args) {
      t.showModal.push(String(this.textContent).replace(/\\s+/g, ' ').trim());
      return showModal.apply(this, args);
    };
  }
  Object.defineProperty(window, '__p2', { value: t });
})();`

// ───────────────────────── 결과 기록 ─────────────────────────

/** @type {Map<string, {id: string, name: string, parts: {ok: boolean|null|'blocked', text: string}[]}>} */
const checks = new Map()
const screenshots = []

function defineCheck(id, name) {
  checks.set(id, { id, name, parts: [] })
}
defineCheck('B', '운영 빌드(Vite JS API, OS 임시 디렉터리)·Node 정적 서버')
defineCheck('P01', '이전 데이터: 승인 버전 사용자 곡·설정 원문 유지(ID·별·가사·설정, 샘플 미혼입, 뷰어 28px) / 새 프로필 샘플 2곡 / 전부 삭제한 프로필 0곡')
defineCheck('P02', '등록·수정: 폼 등록 → 새 ID 뷰어·새로고침·저장값 원문, 채움→지움 수정(ID·createdAt·별 유지, updatedAt 증가), CRLF 원문 보존, 연속 제출 1건')
defineCheck('P03', '검증·이탈: 필수값 오류(쓰기 0회)·일본어·이모지 저장, 신규·수정 × 취소·브라우저 뒤로 × 머무르기·나가기, 거절 뒤 재시도, 원복·저장 뒤 경고 없음, 직접 연 폼 취소')
defineCheck('P04', '검색·별: QA 2절 검색 예시(실제 입력), X·필터 초기화, 검색 중 쓰기 0회, 카드 별 터치·키보드(URL 불변·즉시 정렬), 뷰어 별 스크롤 유지, 즐겨찾기만 보기에서 끄기, 복귀·새로고침 일치, 동률')
defineCheck('P05', '삭제·빈 상태: 삭제 취소·Esc(쓰기 0회)·확인(그 곡만), 마지막 곡 삭제 → 새로고침 0곡 CTA → #/new, 필터 결과 0건 → 필터 초기화')
defineCheck('P06', '쓰기 실패·재시도: 곡 키 쓰기 예외 중 신규·수정·별(목록·뷰어)·삭제 안내와 원문·화면 유지, 해제 뒤 재시도 1회 반영, 사라진 곡 수정 → not-found·새 곡 없음')
defineCheck('P07', '손상 잠금: 깨진 JSON·공백 제목·공백 가사 → 목록·직접 주소 손상 안내(0곡·CTA·검색·곡 추가 없음), 연 뒤 손상 주입 → 저장·별·삭제 실패·원문 ===, 0곡 화면과 구분')
defineCheck('P08', '이동·접근성: 검색·필터 유지 왕복, 직접 연 주소 취소·복귀, 없는 ID, 320x568 배치, 키보드만으로 카드·별·수정·삭제·목록 복귀, 낮은 화면(390x400) 저장 버튼')
defineCheck('P09', '오프라인 회귀: 온라인 준비 → 오프라인·서버 종료 → 실제 UI로 신규·수정·별·검색·삭제와 단계별 새로고침')
defineCheck('N', '모든 단계: 외부 요청 0건, 콘솔 에러 0건(주입 구간 제외)·잡히지 않은 예외 0건, 앱이 띄운 alert·confirm 0건')
defineCheck('R', '실기기·홈 화면 설치본(Android Chrome·iOS Safari): 저장 직후 앱 전환·재실행·강제 종료')
defineCheck('C', '정리: 서버 포트 닫힘·브라우저 종료·임시 디렉터리 삭제')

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
async function guard(id, fn, label = null) {
  try {
    const value = await fn()
    return value === undefined ? true : value
  } catch (err) {
    addPart(id, false, `${label ? `[${label}] ` : ''}예외: ${errMsg(err)}`)
    return false
  }
}

// ───────────────────────── 공통 도구 ─────────────────────────

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const fmt = (value) => JSON.stringify(value)
const short = (text, n = 28) => (text === null || text === undefined ? String(text) : fmt(text.length > n ? `${text.slice(0, n)}…` : text))
const secs = (ms) => `${(ms / 1000).toFixed(1)}s`
const stripAnsi = (text) => text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
const sameArray = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i])

function errMsg(err) {
  return stripAnsi(String(err?.message ?? err))
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 4)
    .join(' | ')
}

function parseStore(raw) {
  try {
    const value = JSON.parse(raw)
    return value && typeof value === 'object' && Array.isArray(value.songs) ? value : null
  } catch {
    return null
  }
}
const songsOf = (raw) => parseStore(raw)?.songs ?? []
const idsOf = (raw) => songsOf(raw).map((s) => s.id)
const findSong = (raw, id) => songsOf(raw).find((s) => s.id === id) ?? null

/** 목록 표시 순서(스크립트가 따로 계산하는 기대값): 즐겨찾기 먼저, 각 그룹은 updatedAt 내림차순, 동률은 저장 순서 */
function expectedOrder(songs) {
  return songs
    .map((song, index) => ({ song, index }))
    .sort(
      (a, b) =>
        (a.song.isFavorite === b.song.isFavorite ? 0 : a.song.isFavorite ? -1 : 1) ||
        b.song.updatedAt - a.song.updatedAt ||
        a.index - b.index,
    )
    .map(({ song }) => song.id)
}

/** 곡 키 setItem 호출(성공·주입 실패 모두) / 성공한 호출 / 주입으로 실패한 호출 */
const songSets = (s) => (s.writes ?? []).filter((w) => w.op === 'setItem' && w.key === SONGS_KEY)
const okSets = (s) => songSets(s).filter((w) => !w.failed)
const failedSets = (s) => songSets(s).filter((w) => w.failed)
/** 곡 키에 영향을 주는 모든 쓰기 호출(setItem·removeItem·clear) */
const songTouches = (s) => (s.writes ?? []).filter((w) => w.key === SONGS_KEY || w.op === 'clear')
const describeWrites = (s) => `곡 키 setItem ${songSets(s).length}회(성공 ${okSets(s).length}, 주입 실패 ${failedSets(s).length})`
/** 기록된 click 순서: 이름(detail, 그때 화면) */
const describeClicks = (s) =>
  s.clicks.length === 0
    ? 'click 없음'
    : s.clicks.map((c) => `'${c.name}'(detail ${c.detail}, ${c.hash.startsWith('#/song/') ? '뷰어' : c.hash.startsWith('#/edit/') ? '수정 폼' : c.hash === '#/new' ? '신규 폼' : c.hash || '목록'})`).join(' → ')

/** CSS 속성 선택자 값(큰따옴표 안)에 넣을 수 있게 이스케이프한다 */
const attr = (value) => value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
const cardSelector = (id) => `a[data-song-id="${attr(id)}"]`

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

function listFiles(dir, prefix = '') {
  return readdirSync(dir).flatMap((name) => {
    const rel = prefix ? `${prefix}/${name}` : name
    return statSync(path.join(dir, name)).isDirectory() ? listFiles(path.join(dir, name), rel) : [rel]
  })
}

// ───────────────────────── 임시 디렉터리·정리 ─────────────────────────

/** 빌드와 workbox 임시 파일을 담는 임시 디렉터리. 어떤 식으로 끝나든 지운다 */
let TMP_ROOT = null
const servers = []
const openContexts = new Set()
let browser = null

function removeTempSync() {
  if (TMP_ROOT && existsSync(TMP_ROOT)) rmSync(TMP_ROOT, { recursive: true, force: true })
}
process.on('exit', removeTempSync)
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.once(signal, () => {
    console.error(`\n${signal} 수신: 브라우저·서버를 닫고 임시 디렉터리를 지웁니다`)
    const closing = [
      ...[...openContexts].map((c) => c.close().catch(() => {})),
      browser ? browser.close().catch(() => {}) : null,
      ...servers.map((s) => s.stop()),
    ]
    Promise.race([Promise.all(closing), sleep(5000)]).finally(() => process.exit(130))
  })
}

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

// ───────────────────────── 빌드·정적 서버 ─────────────────────────

/** 저장소 설정 파일 그대로 임시 디렉터리에 운영 빌드를 만든다 */
async function buildApp(outDir) {
  const { build } = await import('vite')
  const started = Date.now()
  await build({
    root: ROOT,
    configFile: path.join(ROOT, 'vite.config.ts'),
    build: { outDir, emptyOutDir: true },
    logLevel: 'warn',
  })
  const files = listFiles(outDir)
  const sw = readFileSync(path.join(outDir, 'sw.js'), 'utf8')
  return {
    ms: Date.now() - started,
    files,
    js: files.filter((f) => f.endsWith('.js') && f.startsWith('assets/')),
    precacheEntries: (sw.match(/\{url:"[^"]+"/g) ?? []).length,
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json; charset=utf-8',
}

/** 127.0.0.1의 빈 포트에 정적 서버를 띄운다. '/'는 index.html, 모든 응답은 Cache-Control: no-cache */
async function startStaticServer(label, root) {
  const port = await getFreePort()
  const sockets = new Set()
  const state = { label, port, origin: `http://${HOST}:${port}`, root, log: [], stopped: null }
  const server = http.createServer(async (req, res) => {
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
    state.log.push({ method: req.method, path: pathname, status: body ? 200 : 404 })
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

// ───────────────────────── 브라우저 도구 ─────────────────────────

/**
 * 모든 컨텍스트의 요청(페이지·서비스 워커)과 페이지 콘솔·예외·대화상자를 단계(phase)별로 모은다.
 * injecting은 의도한 쓰기 실패를 주입하고 있는 구간이다(그 구간의 콘솔 에러는 따로 센다).
 */
const monitor = {
  phase: 'init',
  injecting: false,
  origins: new Set(),
  requests: [],
  failedRequests: [],
  console: [],
  pageErrors: [],
  dialogs: [],
  attachContext(context) {
    context.on('request', (req) =>
      monitor.requests.push({ phase: monitor.phase, url: req.url(), fromServiceWorker: Boolean(req.serviceWorker?.()) }),
    )
    context.on('requestfailed', (req) =>
      monitor.failedRequests.push({ phase: monitor.phase, url: req.url(), error: req.failure()?.errorText ?? '' }),
    )
    context.on('page', (page) => monitor.attachPage(page))
  },
  attachPage(page) {
    page.__p2dialogs = []
    page.on('console', (msg) => {
      if (msg.type() === 'error' || msg.type() === 'warning') {
        monitor.console.push({ phase: monitor.phase, injecting: monitor.injecting, type: msg.type(), text: msg.text() })
      }
    })
    page.on('pageerror', (err) =>
      monitor.pageErrors.push({ phase: monitor.phase, injecting: monitor.injecting, text: String(err?.message ?? err) }),
    )
    page.on('dialog', async (dialog) => {
      const entry = { phase: monitor.phase, type: dialog.type(), message: dialog.message() }
      monitor.dialogs.push(entry)
      page.__p2dialogs.push(entry)
      // beforeunload는 수락해 이동을 이어 간다(브라우저 기본 확인이 떴다는 사실만 센다). 앱은 다른 대화상자를 띄우지 않아야 한다
      if (dialog.type() === 'beforeunload') await dialog.accept().catch(() => {})
      else await dialog.dismiss().catch(() => {})
    })
  },
}
const beforeUnloadCount = (page) => page.__p2dialogs.filter((d) => d.type === 'beforeunload').length

function isExternal(url) {
  if (/^(data|blob|about|chrome|chrome-extension|devtools):/.test(url)) return false
  try {
    return !monitor.origins.has(new URL(url).origin)
  } catch {
    return true
  }
}

/**
 * 새 브라우저 컨텍스트(새 프로필). songsRaw·settingsRaw를 주면 앱이 처음 열리기 전에 localStorage에 원문 그대로 넣는다.
 */
async function openContext(origin, { songsRaw, settingsRaw, viewport } = {}) {
  const localStorage = []
  if (songsRaw !== undefined) localStorage.push({ name: SONGS_KEY, value: songsRaw })
  if (settingsRaw !== undefined) localStorage.push({ name: SETTINGS_KEY, value: settingsRaw })
  const context = await browser.newContext({
    ...MOBILE,
    ...(viewport ? { viewport } : {}),
    ...(localStorage.length > 0 ? { storageState: { cookies: [], origins: [{ origin, localStorage }] } } : {}),
  })
  openContexts.add(context)
  context.on('close', () => openContexts.delete(context))
  context.setDefaultTimeout(10_000)
  context.setDefaultNavigationTimeout(30_000)
  await context.addInitScript(INIT_SCRIPT)
  monitor.attachContext(context)
  return context
}

/** 컨텍스트 하나·탭 하나로 fn을 실행하고 컨텍스트를 닫는다 */
async function withPage(origin, options, fn) {
  const context = await openContext(origin, options)
  try {
    const page = await context.newPage()
    return await fn(page, context)
  } finally {
    await context.close().catch(() => {})
  }
}

async function shot(page, name) {
  const file = path.join(SHOTS_DIR, name)
  await page.screenshot({ path: file })
  screenshots.push(file)
  return file
}

/** 화면·저장값·계측을 한 번에 읽는다 */
async function readScreen(page) {
  return page.evaluate(
    ({ songsKey, settingsKey, labels }) => {
      const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
      const nameOf = (el) => {
        if (!el) return null
        const aria = el.getAttribute('aria-label')
        if (aria) return aria
        const labelledBy = el.getAttribute('aria-labelledby')
        if (labelledBy) {
          return clean(labelledBy.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' '))
        }
        if (el.id) {
          const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`)
          if (label) return clean(label.textContent)
        }
        return clean(el.textContent)
      }
      const active = document.activeElement
      const activeInfo =
        !active || active === document.body || active === document.documentElement
          ? { tag: 'body', name: null, songId: null, inDialog: false }
          : {
              tag: active.tagName.toLowerCase(),
              name: nameOf(active),
              songId: active.dataset?.songId ?? null,
              inDialog: active.closest('dialog') !== null,
            }
      const fieldOf = (labelText) => {
        const label = Array.from(document.querySelectorAll('label')).find((l) => clean(l.textContent) === labelText)
        const el = label?.control ?? null
        if (!el) return null
        const ids = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean)
        return {
          tag: el.tagName.toLowerCase(),
          type: el.getAttribute('type'),
          inputMode: el.getAttribute('inputmode'),
          value: el.value,
          invalid: el.getAttribute('aria-invalid'),
          required: el.getAttribute('aria-required'),
          describedBy: ids.length > 0 ? ids.map((id) => clean(document.getElementById(id)?.textContent)).join(' | ') : null,
          focused: active === el,
        }
      }
      const fields = {}
      for (const [key, labelText] of Object.entries(labels)) fields[key] = fieldOf(labelText)
      const cards = Array.from(document.querySelectorAll('a[data-song-id]')).map((a) => {
        const star = Array.from(a.parentElement?.children ?? []).find((el) => el !== a && el.tagName === 'BUTTON') ?? null
        return {
          id: a.dataset.songId,
          href: a.getAttribute('href'),
          text: clean(a.innerText),
          starName: star?.getAttribute('aria-label') ?? null,
          pressed: star?.getAttribute('aria-pressed') ?? null,
          nestedInteractive: a.querySelector('button, a, input, [role="button"]') !== null,
        }
      })
      const search = document.querySelector('input[type="search"]')
      const buttons = Array.from(document.querySelectorAll('button')).filter((b) => !b.closest('dialog'))
      const favoritesOnly = buttons.find((b) => clean(b.textContent) === '즐겨찾기만 보기') ?? null
      const dialog = document.querySelector('dialog[open]')
      const main = document.querySelector('main[aria-label="가사"]')
      let viewer = null
      if (main) {
        const holder = Array.from(main.querySelectorAll('*')).filter((el) => el.textContent === main.textContent).at(-1) ?? main
        const style = getComputedStyle(holder)
        viewer = {
          text: main.textContent,
          fontSize: style.fontSize,
          whiteSpace: style.whiteSpace,
          plain: holder.children.length === 0,
          tabIndex: main.tabIndex,
          scrollTop: Math.round(main.scrollTop),
          scrollMax: main.scrollHeight - main.clientHeight,
          mark: main.__p2mark ?? null,
        }
      }
      const t = window.__p2 ?? null
      let raw = null
      let settingsRaw = null
      try {
        raw = localStorage.getItem(songsKey)
        settingsRaw = localStorage.getItem(settingsKey)
      } catch (err) {
        raw = `(읽기 실패: ${err})`
      }
      return {
        hash: location.hash,
        state: history.state,
        length: history.length,
        title: document.title,
        h1s: Array.from(document.querySelectorAll('h1')).map((h) => clean(h.textContent)),
        firstH1InHeader: document.querySelector('h1')?.closest('header') != null,
        headerH1: clean(document.querySelector('header h1')?.textContent) || null,
        text: clean(document.body.innerText),
        cards,
        search: search ? { value: search.value, name: nameOf(search), focused: active === search } : null,
        favoritesOnly: favoritesOnly?.getAttribute('aria-pressed') ?? null,
        buttons: buttons.map((b) => nameOf(b)),
        headerButtons: Array.from(document.querySelectorAll('header button')).map((b) => ({
          name: nameOf(b),
          pressed: b.getAttribute('aria-pressed'),
        })),
        alerts: Array.from(document.querySelectorAll('[role="alert"]')).map((a) => clean(a.innerText)),
        dialog: dialog
          ? {
              role: dialog.getAttribute('role'),
              modal: dialog.getAttribute('aria-modal'),
              name: nameOf(dialog),
              buttons: Array.from(dialog.querySelectorAll('button')).map((b) => clean(b.textContent)),
            }
          : null,
        openDialogs: document.querySelectorAll('dialog[open]').length,
        form: document.querySelector('form') !== null,
        inputs: document.querySelectorAll('input, textarea, select').length,
        fields,
        viewer,
        active: activeInfo,
        raw,
        settingsRaw,
        writes: t ? t.writes.map((w) => ({ ...w })) : [],
        showModal: t ? t.showModal.length : null,
        showModalTexts: t ? t.showModal.slice() : [],
        clicks: t ? t.clicks.map((c) => ({ ...c })) : [],
      }
    },
    { songsKey: SONGS_KEY, settingsKey: SETTINGS_KEY, labels: LABELS },
  )
}

/** 지금 포커스된 요소(이름·카드 ID·aria-pressed) */
async function activeInfo(page) {
  return page.evaluate(() => {
    const el = document.activeElement
    if (!el || el === document.body || el === document.documentElement) return { tag: 'body', name: null, songId: null, pressed: null, inDialog: false }
    const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
    let name = el.getAttribute('aria-label')
    if (!name && el.id) name = clean(document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent) || null
    if (!name) name = clean(el.textContent).slice(0, 40)
    return {
      tag: el.tagName.toLowerCase(),
      name,
      songId: el.dataset?.songId ?? null,
      pressed: el.getAttribute('aria-pressed'),
      inDialog: el.closest('dialog') !== null,
    }
  })
}
const describeActive = (a) => (a.tag === 'body' ? 'BODY' : `${a.tag}${a.songId !== null ? `[카드 ${a.songId}]` : ''} "${a.name}"`)

/** 조건이 참이 될 때까지 기다린 뒤, 렌더 직후 효과(effect: 포커스 이동 등)가 끝나도록 잠시 더 기다린다 */
async function waitFor(page, fn, arg, timeout = 10_000) {
  await page.waitForFunction(fn, arg, { timeout })
  await sleep(150)
}
/** 목록 화면(첫 h1이 header 안의 앱 이름 + 카드·빈 목록·결과 없음·안내 중 하나) */
async function waitList(page, timeout = 10_000) {
  await waitFor(
    page,
    ({ appName, empty, noMatch }) => {
      const h1 = document.querySelector('h1')
      if (!h1 || h1.textContent.trim() !== appName || !h1.closest('header')) return false
      const text = document.body.innerText
      return (
        document.querySelector('a[data-song-id]') !== null ||
        text.includes(empty) ||
        text.includes(noMatch) ||
        document.querySelector('[role="alert"]') !== null
      )
    },
    { appName: APP_NAME, empty: T.empty, noMatch: T.noMatch },
    timeout,
  )
}
/** 그 곡의 뷰어(주소 + 가사 본문, 폼 없음) */
async function waitViewer(page, id, timeout = 10_000) {
  await waitFor(
    page,
    (hash) => location.hash === hash && document.querySelector('main[aria-label="가사"]') !== null && document.querySelector('form') === null,
    songHash(id),
    timeout,
  )
}
/** 곡 추가·수정 폼(헤더 h1 + form) */
async function waitForm(page, heading) {
  await waitFor(page, (h) => document.querySelector('header h1')?.textContent.trim() === h && document.querySelector('form') !== null, heading)
}
async function waitHash(page, hash) {
  await waitFor(page, (h) => location.hash === h, hash)
}
/** 열린 대화상자(이름 = aria-labelledby 문구) */
async function waitDialog(page, name) {
  await waitFor(
    page,
    (n) => {
      const d = document.querySelector('dialog[open]')
      const id = d?.getAttribute('aria-labelledby')
      return Boolean(d && id && document.getElementById(id)?.textContent.trim() === n)
    },
    name,
  )
}
async function waitNoDialog(page) {
  await waitFor(page, () => document.querySelector('dialog[open]') === null)
}
async function waitAlert(page, includes) {
  await waitFor(page, (text) => Array.from(document.querySelectorAll('[role="alert"]')).some((a) => a.innerText.includes(text)), includes)
}

const button = (page, name) => page.getByRole('button', { name, exact: true })
const field = (page, key) => page.getByLabel(LABELS[key], { exact: true })
const dialogButton = (page, name) => page.locator('dialog[open]').getByRole('button', { name, exact: true })

async function resetCounters(page) {
  await page.evaluate(() => window.__p2.reset())
}
async function setFailSongWrites(page, on) {
  monitor.injecting = on
  await page.evaluate((value) => {
    window.__p2.failSongWrites = value
  }, on)
}
/** 기록·실패 주입을 거치지 않고 곡 키 원문을 바꾼다(화면을 연 뒤 손상·삭제 상태를 만드는 시험 준비) */
async function injectSongsRaw(page, raw) {
  await page.evaluate(([key, value]) => window.__p2.rawSet(key, value), [SONGS_KEY, raw])
}
async function fillForm(page, values) {
  for (const key of Object.keys(LABELS)) {
    if (values[key] !== undefined) await field(page, key).fill(values[key])
  }
}
const formValues = (s) => Object.fromEntries(Object.entries(s.fields).map(([k, f]) => [k, f?.value ?? null]))
/** 목록 카드를 눌러 그 곡의 뷰어를 연다 */
async function openCard(page, id) {
  await page.locator(cardSelector(id)).click()
  await waitViewer(page, id)
}
async function openNewFromList(page) {
  await button(page, T.addSong).click()
  await waitForm(page, T.newHeading)
}
async function openEditFromViewer(page) {
  await button(page, T.edit).click()
  await waitForm(page, T.editHeading)
}
/** 뷰어 헤더의 '목록으로 돌아가기' */
async function backToList(page) {
  await page.locator('header').getByRole('button', { name: T.back, exact: true }).click()
  await waitList(page)
}
/** 브라우저 뒤로가기(CDP 히스토리 이동). 막힌 이동은 앱이 곧바로 되돌리므로 결과는 호출한 쪽이 기다린다 */
async function browserBack(page) {
  await page.goBack({ waitUntil: 'commit', timeout: 5000 }).catch(() => null)
}
/** 검색어를 실제 입력(한 글자씩)으로 넣는다. 빈 문자열이면 지우기만 한다 */
async function typeQuery(page, query) {
  const box = page.getByRole('searchbox', { name: T.search })
  await box.fill('')
  if (query !== '') await box.pressSequentially(query, { delay: 15 })
  await sleep(150)
}
/** 열려 있는 대화상자가 있으면 Esc로 닫는다(앞 단계가 남긴 대화상자 정리) */
async function closeStrayDialog(page) {
  if ((await page.locator('dialog[open]').count()) > 0) {
    await page.keyboard.press('Escape')
    await waitNoDialog(page).catch(() => {})
  }
}
/** Tab(또는 Shift+Tab)을 눌러 조건에 맞는 요소에 포커스가 갈 때까지 이동한다(고정 횟수에 기대지 않는다) */
async function tabTo(page, matches, { shift = false, max = 40 } = {}) {
  const seen = []
  for (let i = 0; i < max; i += 1) {
    await page.keyboard.press(shift ? 'Shift+Tab' : 'Tab')
    const a = await activeInfo(page)
    seen.push(describeActive(a))
    if (matches(a)) return { ok: true, presses: i + 1, seen, active: a }
  }
  return { ok: false, presses: max, seen, active: null }
}
/** 요소 가운데 좌표에서 실제로 눌리는 요소가 그 요소(또는 그 안)인지와 위치 */
async function hitTest(locator) {
  return locator.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const x = r.left + r.width / 2
    const y = r.top + r.height / 2
    const hit = document.elementFromPoint(x, y)
    return {
      hitSelf: hit === el || el.contains(hit),
      hit: hit ? `${hit.tagName.toLowerCase()}${hit.getAttribute('aria-label') ? `[${hit.getAttribute('aria-label')}]` : ''}` : null,
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
      left: Math.round(r.left),
      right: Math.round(r.right),
      width: Math.round(r.width),
      height: Math.round(r.height),
      viewportW: window.innerWidth,
      viewportH: window.innerHeight,
    }
  })
}
/** 요소 위치(모달 대화상자가 열려 접근성 트리에서 빠진 요소도 읽는다) */
async function rectOf(locator) {
  return locator.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) }
  })
}
const rectText = (r) => `x ${r.left}~${r.right}·y ${r.top}~${r.bottom}`
const inViewport = (r) => r.top >= 0 && r.left >= 0 && r.bottom <= r.viewportH && r.right <= r.viewportW
const noHorizontalOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

/** 목록의 별·순서가 저장값과 같은지(별 = 저장된 isFavorite, 순서 = 스크립트가 따로 계산한 표시 순서) */
function listMatchesStore(s) {
  const songs = songsOf(s.raw)
  const order = expectedOrder(songs)
  const starsOk = s.cards.every((c) => c.pressed === String(songs.find((x) => x.id === c.id)?.isFavorite))
  return { ok: sameArray(s.cards.map((c) => c.id), order) && starsOk, order, starsOk }
}
const cardIds = (s) => s.cards.map((c) => c.id)
const pressedOf = (s, id) => s.cards.find((c) => c.id === id)?.pressed ?? null
const headerPressed = (s) => s.headerButtons.find((b) => b.name === T.favorite)?.pressed ?? null

// ───────────────────────── P01 이전 데이터 ─────────────────────────

async function scenarioP01(origin) {
  const id = 'P01'
  monitor.phase = 'P01-legacy'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: LEGACY_SONGS_RAW, settingsRaw: LEGACY_SETTINGS_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        let s = await readScreen(page)
        expectThat(
          id,
          s.firstH1InHeader && s.h1s[0] === APP_NAME && sameArray(cardIds(s), LEGACY_ORDER),
          `승인 버전 프로필로 새 빌드 열기 → 첫 h1 "${s.h1s[0]}"(header 안=${s.firstH1InHeader}), 카드 ${fmt(cardIds(s))}` +
            `(기대: 즐겨찾기 먼저·updatedAt 내림차순 ${fmt(LEGACY_ORDER)}), 샘플 카드 ${s.cards.filter((c) => c.id.startsWith('sample-')).length}개`,
        )
        expectThat(
          id,
          s.cards.every((c) => c.pressed === String(LEGACY_SONGS.find((x) => x.id === c.id)?.isFavorite)) &&
            s.cards.every((c) => c.href === songHash(c.id) && !c.nestedInteractive),
          `별 ${fmt(s.cards.map((c) => `${c.id}:${c.pressed}`))}(저장값 isFavorite와 같음), 카드 href = #/song/<encodeURIComponent(id)>, 링크 안 버튼 없음`,
        )
        const fresh = s.writes.length === 0 && s.raw === LEGACY_SONGS_RAW && s.settingsRaw === LEGACY_SETTINGS_RAW
        expectThat(
          id,
          fresh,
          `목록을 연 뒤 localStorage 쓰기 ${s.writes.length}회, 곡 키 원문 그대로=${s.raw === LEGACY_SONGS_RAW}, 설정 키 원문 그대로=${s.settingsRaw === LEGACY_SETTINGS_RAW}`,
        )
        await shot(page, 'P01-1-legacy-list.png')

        for (const song of LEGACY_SONGS) {
          await openCard(page, song.id)
          const v = await readScreen(page)
          expectThat(
            id,
            v.headerH1 === song.title.trim() &&
              v.viewer?.text === song.lyrics &&
              v.viewer?.plain &&
              v.viewer?.fontSize === '28px' &&
              v.viewer?.whiteSpace === 'pre-wrap' &&
              headerPressed(v) === String(song.isFavorite) &&
              v.title === `${song.title.trim()} - ${APP_NAME}`,
            `뷰어 ${v.hash}: 제목 "${v.headerH1}", 가사 원문과 같음=${v.viewer?.text === song.lyrics}` +
              `${song.lyrics.includes('\r\n') ? '(CRLF 포함)' : ''}, 글자 ${v.viewer?.fontSize}(설정 28px), white-space ${v.viewer?.whiteSpace}, ` +
              `헤더 '즐겨찾기' aria-pressed ${headerPressed(v)}, 문서 제목 "${v.title}"`,
          )
          if (song.id === LEGACY_SONGS[1].id) await shot(page, 'P01-2-legacy-crlf-viewer-28px.png')
          await backToList(page)
        }
        await page.reload()
        await waitList(page)
        s = await readScreen(page)
        expectThat(
          id,
          s.raw === LEGACY_SONGS_RAW && s.settingsRaw === LEGACY_SETTINGS_RAW && s.writes.length === 0 && sameArray(cardIds(s), LEGACY_ORDER),
          `세 곡을 열고 돌아와 새로고침한 뒤: 곡 키 원문 ===${s.raw === LEGACY_SONGS_RAW}, 설정 키 원문 ===${s.settingsRaw === LEGACY_SETTINGS_RAW}, ` +
            `이번 문서 쓰기 ${s.writes.length}회, 카드 ${fmt(cardIds(s))}`,
        )
      }),
    '승인 버전 프로필',
  )

  monitor.phase = 'P01-new-profile'
  await guard(
    id,
    () =>
      withPage(origin, {}, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        const s = await readScreen(page)
        const store = parseStore(s.raw)
        expectThat(
          id,
          sameArray(cardIds(s), SAMPLES.map((x) => x.id)) &&
            store?.initialized === true &&
            sameArray(idsOf(s.raw), SAMPLES.map((x) => x.id)) &&
            okSets(s).length === 1,
          `새 프로필 → 카드 ${fmt(cardIds(s))}, 저장값 initialized=${store?.initialized}·ID ${fmt(idsOf(s.raw))}, 첫 실행 기록 ${describeWrites(s)}`,
        )
      }),
    '새 프로필',
  )

  monitor.phase = 'P01-emptied'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: EMPTY_STORE_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        const s = await readScreen(page)
        expectThat(
          id,
          s.cards.length === 0 &&
            s.text.includes(T.empty) &&
            s.buttons.includes(T.firstCta) &&
            s.alerts.length === 0 &&
            s.search === null &&
            !s.buttons.includes(T.addSong) &&
            s.raw === EMPTY_STORE_RAW &&
            s.writes.length === 0,
          `전부 삭제한 프로필(${EMPTY_STORE_RAW}) → 카드 ${s.cards.length}개, '${T.empty}' ${s.text.includes(T.empty)}, ` +
            `'${T.firstCta}' ${s.buttons.includes(T.firstCta)}, 안내(alert) ${s.alerts.length}개, 검색창 ${s.search !== null}, ` +
            `곡 추가 버튼 ${s.buttons.includes(T.addSong)}, 샘플 재주입 없음(원문 그대로=${s.raw === EMPTY_STORE_RAW}, 쓰기 ${s.writes.length}회)`,
        )
        await shot(page, 'P01-3-emptied-profile.png')
      }),
    '전부 삭제한 프로필',
  )
}

// ───────────────────────── P02 등록·수정 ─────────────────────────

async function scenarioP02(origin) {
  const id = 'P02'
  monitor.phase = 'P02'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: LEGACY_SONGS_RAW, settingsRaw: LEGACY_SETTINGS_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)

        // 1. 등록
        await openNewFromList(page)
        let s = await readScreen(page)
        const f = s.fields
        expectThat(
          id,
          s.hash === '#/new' &&
            s.state?.fromList === true &&
            s.title === `${T.newHeading} - ${APP_NAME}` &&
            f.title?.tag === 'input' &&
            f.artist?.tag === 'input' &&
            f.tj?.type === 'text' &&
            f.tj?.inputMode === 'numeric' &&
            f.ky?.type === 'text' &&
            f.ky?.inputMode === 'numeric' &&
            f.lyrics?.tag === 'textarea',
          `'${T.addSong}' → ${s.hash}(history.state ${fmt(s.state)}), 문서 제목 "${s.title}", 레이블 5개 ` +
            `${fmt(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v ? `${v.tag}${v.type ? `:${v.type}` : ''}${v.inputMode ? `/${v.inputMode}` : ''}` : null])))}`,
        )
        const before = songsOf(s.raw)
        const lengthAtForm = s.length
        await resetCounters(page)
        await fillForm(page, { title: NEW_SONG.title, tj: NEW_SONG.tj, ky: NEW_SONG.ky, lyrics: NEW_SONG.lyrics })
        s = await readScreen(page)
        expectThat(
          id,
          s.fields.lyrics.value === NEW_SONG.lyrics && s.fields.tj.value === '00123' && songTouches(s).length === 0,
          `입력(가수 비움, TJ "${s.fields.tj.value}", 금영 "${s.fields.ky.value}", 가사 ${NEW_SONG.lyrics.split('\n').length}줄) 동안 ${describeWrites(s)}`,
        )
        await shot(page, 'P02-1-new-form-filled.png')
        await button(page, T.save).click()
        await waitFor(page, () => location.hash.startsWith('#/song/') && document.querySelector('main[aria-label="가사"]') !== null)
        s = await readScreen(page)
        const after = songsOf(s.raw)
        const created = after.filter((x) => !before.some((b) => b.id === x.id))
        const song = created[0] ?? null
        expectThat(
          id,
          created.length === 1 &&
            after.length === before.length + 1 &&
            song.title === NEW_SONG.title &&
            song.artist === '' &&
            song.tjNumber === '00123' &&
            song.kyNumber === '00541' &&
            song.lyrics === NEW_SONG.lyrics &&
            song.isFavorite === false &&
            song.createdAt === song.updatedAt &&
            okSets(s).length === 1,
          `저장 → 새 곡 ${created.length}개(곡 수 ${before.length} → ${after.length}), ${describeWrites(s)}, 저장값 ` +
            `${song ? fmt({ ...song, lyrics: `${song.lyrics === NEW_SONG.lyrics ? '입력과 같음' : '다름'}(${song.lyrics.length}자)` }) : '없음'}`,
        )
        if (!song) return
        expectThat(
          id,
          before.every((b) => fmt(after.find((a) => a.id === b.id)) === fmt(b)),
          `기존 곡 ${before.length}개의 저장값 그대로(필드 단위 비교)`,
        )
        expectThat(
          id,
          s.hash === songHash(song.id) &&
            s.headerH1 === NEW_SONG.title.trim() &&
            s.viewer?.text === NEW_SONG.lyrics &&
            s.state?.fromList === true &&
            s.length === lengthAtForm,
          `저장 직후 뷰어 ${s.hash}(반환된 새 ID), 제목 "${s.headerH1}", 가사 원문과 같음=${s.viewer?.text === NEW_SONG.lyrics}, ` +
            `history.state ${fmt(s.state)}, history.length ${lengthAtForm} → ${s.length}(폼 항목을 뷰어로 바꿈)`,
        )
        await shot(page, 'P02-2-viewer-after-save.png')
        // 참고 관찰(판정 아님): 들여쓴 긴 일본어 첫 줄이 화면에서 어떻게 줄바꿈되는지(앞 공백과 첫 글자의 줄 위치)
        const firstLine = await page.evaluate(() => {
          const main = document.querySelector('main[aria-label="가사"]')
          const node = document.createTreeWalker(main, NodeFilter.SHOW_TEXT).nextNode()
          if (!node) return null
          const lead = node.data.match(/^[ \t]*/)[0].length
          const box = (start, end) => {
            const range = document.createRange()
            range.setStart(node, start)
            range.setEnd(node, end)
            const r = range.getClientRects()[0]
            return r ? { top: Math.round(r.top), left: Math.round(r.left) } : null
          }
          return { lead, space: lead > 0 ? box(0, 1) : null, first: box(lead, lead + 1), textLeft: Math.round(node.parentElement.getBoundingClientRect().left) }
        })
        if (firstLine?.space && firstLine.first) {
          info(
            id,
            `참고(판정 아님): 들여쓴 긴 일본어 첫 줄 ${short(NEW_SONG.lyrics.split('\n')[0], 16)}(앞 공백 ${firstLine.lead}개, 글자 ${s.viewer?.fontSize}) — ` +
              `앞 공백 top ${firstLine.space.top}, 첫 글자 top ${firstLine.first.top}·left ${firstLine.first.left}(본문 왼쪽 ${firstLine.textLeft}) → ` +
              `${firstLine.first.top > firstLine.space.top ? '공백만 있는 빈 줄 뒤에 들여쓰기 없이 표시됨' : '같은 줄에 들여쓰기 유지'}`,
          )
        }
        const rawAfterSave = s.raw
        await page.reload()
        await waitViewer(page, song.id)
        s = await readScreen(page)
        expectThat(
          id,
          s.viewer?.text === NEW_SONG.lyrics && s.headerH1 === NEW_SONG.title.trim() && s.raw === rawAfterSave && s.writes.length === 0,
          `새로고침 → 같은 뷰어, 가사 원문과 같음=${s.viewer?.text === NEW_SONG.lyrics}, 저장값 문자열 그대로=${s.raw === rawAfterSave}, 쓰기 ${s.writes.length}회`,
        )
        await browserBack(page)
        await waitList(page)
        s = await readScreen(page)
        expectThat(
          id,
          isListHash(s.hash) && !s.form && s.cards.some((c) => c.id === song.id),
          `뷰어에서 브라우저 뒤로가기 → 목록(주소 "${s.hash}", 폼 ${s.form}), 새 곡 카드 있음=${s.cards.some((c) => c.id === song.id)}`,
        )

        // 2. 수정: 별 켜기 → 가수·번호 채우기 → 다시 지우기
        await openCard(page, song.id)
        await resetCounters(page)
        await button(page, T.favorite).click()
        await waitFor(page, () => document.querySelector('header button[aria-pressed="true"]') !== null)
        s = await readScreen(page)
        const starred = findSong(s.raw, song.id)
        expectThat(
          id,
          starred?.isFavorite === true && starred.updatedAt > song.updatedAt && okSets(s).length === 1,
          `뷰어 '즐겨찾기' → 저장값 isFavorite ${starred?.isFavorite}, updatedAt ${song.updatedAt} → ${starred?.updatedAt}`,
        )
        await openEditFromViewer(page)
        s = await readScreen(page)
        expectThat(
          id,
          s.hash === editHash(song.id) &&
            s.state?.fromViewer === true &&
            s.title === `${T.editHeading} - ${APP_NAME}` &&
            s.fields.title.value === NEW_SONG.title &&
            s.fields.artist.value === '' &&
            s.fields.tj.value === '00123' &&
            s.fields.ky.value === '00541' &&
            s.fields.lyrics.value === NEW_SONG.lyrics,
          `'곡 수정' → ${s.hash}(history.state ${fmt(s.state)}), 문서 제목 "${s.title}", 저장값으로 채움 ${fmt({ ...formValues(s), lyrics: s.fields.lyrics.value === NEW_SONG.lyrics ? '저장값과 같음' : '다름' })}`,
        )
        await resetCounters(page)
        await fillForm(page, { artist: 'Haru', tj: '11111', ky: '022222' })
        await button(page, T.save).click()
        await waitViewer(page, song.id)
        s = await readScreen(page)
        const filled = findSong(s.raw, song.id)
        expectThat(
          id,
          filled?.artist === 'Haru' &&
            filled.tjNumber === '11111' &&
            filled.kyNumber === '022222' &&
            filled.title === NEW_SONG.title &&
            filled.lyrics === NEW_SONG.lyrics &&
            filled.createdAt === song.createdAt &&
            filled.isFavorite === true &&
            filled.updatedAt > starred.updatedAt &&
            okSets(s).length === 1 &&
            songsOf(s.raw).length === after.length,
          `가수·번호 채워 저장 → ${fmt({ ...filled, lyrics: '(그대로)' })}, ${describeWrites(s)}, 곡 수 ${songsOf(s.raw).length}`,
        )
        expectThat(
          id,
          s.hash === songHash(song.id) && s.state?.fromList === true && s.headerH1 === NEW_SONG.title.trim() && !s.form,
          `수정 저장 뒤 원래 뷰어 항목으로 돌아옴: ${s.hash} "${s.headerH1}", history.state ${fmt(s.state)}(목록에서 연 뷰어 항목)`,
        )
        await openEditFromViewer(page)
        await resetCounters(page)
        await fillForm(page, { artist: '', tj: '', ky: '' })
        await button(page, T.save).click()
        await waitViewer(page, song.id)
        s = await readScreen(page)
        const cleared = findSong(s.raw, song.id)
        expectThat(
          id,
          cleared?.artist === '' &&
            !('tjNumber' in cleared) &&
            !('kyNumber' in cleared) &&
            cleared.id === song.id &&
            cleared.createdAt === song.createdAt &&
            cleared.isFavorite === true &&
            cleared.updatedAt > filled.updatedAt &&
            cleared.title === NEW_SONG.title &&
            cleared.lyrics === NEW_SONG.lyrics &&
            songsOf(s.raw).length === after.length &&
            okSets(s).length === 1,
          `다시 지워 저장 → 가수 ${fmt(cleared?.artist)}, tjNumber 속성 ${cleared ? 'tjNumber' in cleared : '?'}, kyNumber 속성 ${cleared ? 'kyNumber' in cleared : '?'}, ` +
            `같은 ID·createdAt ${cleared?.createdAt === song.createdAt}, 별 ${cleared?.isFavorite}, updatedAt ${filled.updatedAt} → ${cleared?.updatedAt}, 곡 수 ${songsOf(s.raw).length}`,
        )
        await browserBack(page)
        await waitList(page)
        s = await readScreen(page)
        expectThat(
          id,
          isListHash(s.hash) && !s.form && s.openDialogs === 0,
          `수정 저장 뒤 브라우저 뒤로가기 → 목록(주소 "${s.hash}"), 방금 제출한 폼으로 재진입 없음(폼 ${s.form}, 대화상자 ${s.openDialogs}개)`,
        )

        // 3. CRLF 가사 곡의 제목만 수정 → 가사 원문(CRLF) 그대로
        const crlf = LEGACY_SONGS[1]
        await openCard(page, crlf.id)
        await openEditFromViewer(page)
        s = await readScreen(page)
        const shownLyrics = s.fields.lyrics.value
        await resetCounters(page)
        await fillForm(page, { title: `${crlf.title} (제목만 수정)` })
        await button(page, T.save).click()
        await waitViewer(page, crlf.id)
        s = await readScreen(page)
        const crlfSaved = findSong(s.raw, crlf.id)
        expectThat(
          id,
          crlfSaved?.lyrics === crlf.lyrics &&
            crlfSaved.title === `${crlf.title} (제목만 수정)` &&
            s.raw.includes(JSON.stringify(crlf.lyrics)) &&
            s.viewer?.text === crlf.lyrics &&
            okSets(s).length === 1,
          `CRLF 가사 곡 제목만 수정: 폼의 가사(textarea는 LF로 표시) ${shownLyrics === crlf.lyrics.replace(/\r\n/g, '\n') ? 'LF 표시' : '예상과 다름'}, ` +
            `저장 가사 원문(CRLF ${crlf.lyrics.split('\r\n').length - 1}개) 그대로=${crlfSaved?.lyrics === crlf.lyrics}, 저장 JSON에 원문 이스케이프 그대로=${s.raw.includes(JSON.stringify(crlf.lyrics))}, ` +
            `제목 "${crlfSaved?.title}", 뷰어 가사 원문과 같음=${s.viewer?.text === crlf.lyrics}`,
        )
        await backToList(page)

        // 4. 연속 제출: 저장 버튼 더블클릭 / 빠른 두 번 탭 / 제목에서 Enter 연타 → 신규 1건
        const rapid = [
          { key: 'dblclick', label: '저장 버튼 더블클릭', title: '연속 제출 더블클릭' },
          { key: 'tap', label: '저장 버튼 빠른 두 번 탭', title: '연속 제출 두 번 탭' },
          { key: 'enter', label: '제목 입력에서 Enter 3회 연타', title: '연속 제출 Enter' },
        ]
        for (const r of rapid) {
          await openNewFromList(page)
          await fillForm(page, { title: r.title, lyrics: `${r.title} 가사\n둘째 줄` })
          s = await readScreen(page)
          const ids0 = idsOf(s.raw)
          const saveRect = await rectOf(button(page, T.save))
          await resetCounters(page)
          await rapidSubmit(page, r.key)
          await waitFor(page, () => location.hash.startsWith('#/song/') && document.querySelector('main[aria-label="가사"]') !== null)
          await sleep(300)
          s = await readScreen(page)
          const added = songsOf(s.raw).filter((x) => !ids0.includes(x.id))
          expectThat(
            id,
            added.length === 1 && added[0].title === r.title && okSets(s).length === 1 && s.hash === songHash(added[0].id),
            `${r.label} → 새 곡 ${added.length}건, ${describeWrites(s)}, 화면 ${s.hash}`,
          )
          const deleteRect = await rectOf(page.locator('header button[aria-label="곡 삭제"]'))
          expectThat(
            id,
            s.openDialogs === 0 && s.showModal === 0 && added[0]?.isFavorite === false && headerPressed(s) === 'false',
            `${r.label} 뒤 새 곡 뷰어에 의도하지 않은 동작 없음: 열린 대화상자 ${s.openDialogs}개(showModal ${s.showModal}회${s.showModalTexts.length ? `: ${short(s.showModalTexts[0], 40)}` : ''}), ` +
              `새 곡 별 ${added[0]?.isFavorite}, 헤더 '즐겨찾기' aria-pressed ${headerPressed(s)}, click 순서 ${describeClicks(s)} ` +
              `(폼 '${T.save}' ${rectText(saveRect)}, 뷰어 '${T.delete}' ${rectText(deleteRect)})`,
          )
          if (s.openDialogs > 0) await shot(page, `P02-3-rapid-${r.key}-stray-dialog.png`)
          await closeStrayDialog(page)
          await backToList(page)
        }

        // 5. 수정 폼 연속 제출(저장 뒤 history.back()으로 원래 뷰어에 돌아가는 동안 다시 제출되지 않음)
        for (const r of rapid) {
          await openCard(page, song.id)
          await openEditFromViewer(page)
          const newTitle = `${NEW_SONG.title} ${r.key}`
          await fillForm(page, { title: newTitle })
          s = await readScreen(page)
          const count0 = songsOf(s.raw).length
          const fav0 = findSong(s.raw, song.id)?.isFavorite
          const saveRect = await rectOf(button(page, T.save))
          await resetCounters(page)
          await rapidSubmit(page, r.key)
          await waitViewer(page, song.id)
          await sleep(300)
          s = await readScreen(page)
          const deleteRect = await rectOf(page.locator('header button[aria-label="곡 삭제"]'))
          expectThat(
            id,
            okSets(s).length === 1 && findSong(s.raw, song.id)?.title === newTitle && songsOf(s.raw).length === count0,
            `수정 폼 ${r.label} → ${describeWrites(s)}, 같은 곡 제목 반영=${findSong(s.raw, song.id)?.title === newTitle}, 곡 수 ${count0} → ${songsOf(s.raw).length}(새 곡 없음)`,
          )
          expectThat(
            id,
            s.openDialogs === 0 && s.showModal === 0 && findSong(s.raw, song.id)?.isFavorite === fav0 && headerPressed(s) === String(fav0),
            `수정 폼 ${r.label} 뒤 뷰어에 의도하지 않은 동작 없음: 열린 대화상자 ${s.openDialogs}개(showModal ${s.showModal}회${s.showModalTexts.length ? `: ${short(s.showModalTexts[0], 40)}` : ''}), ` +
              `별 ${fav0} → ${findSong(s.raw, song.id)?.isFavorite}, click 순서 ${describeClicks(s)} (폼 '${T.save}' ${rectText(saveRect)}, 뷰어 '${T.delete}' ${rectText(deleteRect)})`,
          )
          if (s.openDialogs > 0) await shot(page, `P02-4-edit-rapid-${r.key}-stray-dialog.png`)
          await closeStrayDialog(page)
          await backToList(page)
        }
      }),
    '등록·수정',
  )
}

/** 저장을 연속으로 제출한다: 저장 버튼 더블클릭 / 같은 자리 빠른 두 번 탭 / 제목 입력에서 Enter 3회 */
async function rapidSubmit(page, key) {
  if (key === 'enter') {
    await field(page, 'title').focus()
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
  } else {
    await doubleActivate(page, button(page, T.save), key)
  }
}

/** 요소 가운데를 빠르게 두 번 누른다: 'dblclick'은 마우스 더블클릭, 'tap'은 같은 자리 터치 두 번 */
async function doubleActivate(page, locator, kind) {
  if (kind === 'dblclick') {
    await locator.dblclick()
    return
  }
  const box = await locator.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.touchscreen.tap(x, y)
  await page.touchscreen.tap(x, y)
}
/** 두 번째 click까지 문서에 전달되기를 잠시 기다린다(전달되지 않아도 넘어간다) */
async function settleClicks(page, count = 2) {
  await page.waitForFunction((n) => window.__p2.clicks.length >= n, count, { timeout: 2000 }).catch(() => {})
  await sleep(300)
}

// ───────────────────────── P03 검증·이탈 ─────────────────────────

async function scenarioP03(origin) {
  const id = 'P03'
  const target = LEGACY_SONGS[0]

  // 1. 필수값 검사와 유효 입력(일본어·이모지)
  monitor.phase = 'P03-validate'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: LEGACY_SONGS_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        await openNewFromList(page)
        const baseRaw = (await readScreen(page)).raw
        await resetCounters(page)
        const cases = [
          { label: '제목만 비움', title: '', lyrics: '가사 한 줄', errors: ['title'], focus: 'title' },
          { label: '가사만 공백', title: '제목 있음', lyrics: '   \n\t  \n', errors: ['lyrics'], focus: 'lyrics' },
          { label: '둘 다 비움', title: '', lyrics: '', errors: ['title', 'lyrics'], focus: 'title' },
          {
            label: '보이지 않는 문자만(제목 U+200B·U+3164, 가사 U+3164·U+200B)',
            title: '\u{200B}\u{3164}',
            lyrics: '\u{3164}\n\u{200B}',
            errors: ['title', 'lyrics'],
            focus: 'title',
          },
          { label: '가사만 보이지 않는 문자(U+200B)', title: '제목 있음', lyrics: '\u{200B}', errors: ['lyrics'], focus: 'lyrics' },
        ]
        for (const c of cases) {
          await fillForm(page, { title: c.title, artist: '', tj: '', ky: '', lyrics: c.lyrics })
          await button(page, T.save).click()
          await sleep(250)
          const s = await readScreen(page)
          const want = { title: c.errors.includes('title'), lyrics: c.errors.includes('lyrics') }
          const fieldOk = (key, message) =>
            want[key]
              ? s.fields[key].invalid === 'true' && s.fields[key].describedBy === message
              : s.fields[key].invalid !== 'true' && !s.text.includes(message)
          const ok =
            fieldOk('title', T.titleError) &&
            fieldOk('lyrics', T.lyricsError) &&
            s.fields[c.focus].focused &&
            s.hash === '#/new' &&
            s.form &&
            songTouches(s).length === 0 &&
            s.raw === baseRaw &&
            s.fields.title.value === c.title &&
            s.fields.lyrics.value === c.lyrics
          expectThat(
            id,
            ok,
            `${c.label} → 제목 aria-invalid ${s.fields.title.invalid}·설명 ${fmt(s.fields.title.describedBy)}, 가사 aria-invalid ${s.fields.lyrics.invalid}·설명 ${fmt(s.fields.lyrics.describedBy)}, ` +
              `포커스 ${describeActive(s.active)}, 주소 ${s.hash}, 입력값 그대로=${s.fields.title.value === c.title && s.fields.lyrics.value === c.lyrics}, ${describeWrites(s)}, 원문 그대로=${s.raw === baseRaw}`,
          )
          if (c.errors.length === 2 && c.title === '') await shot(page, 'P03-1-required-errors.png')
        }
        // 오류를 고친 뒤 일본어·이모지 입력 저장
        await fillForm(page, { title: EMOJI_SONG.title, lyrics: EMOJI_SONG.lyrics })
        await resetCounters(page)
        await button(page, T.save).click()
        await waitFor(page, () => location.hash.startsWith('#/song/') && document.querySelector('main[aria-label="가사"]') !== null)
        const s = await readScreen(page)
        const added = songsOf(s.raw).filter((x) => !LEGACY_SONGS.some((l) => l.id === x.id))
        expectThat(
          id,
          added.length === 1 &&
            added[0].title === EMOJI_SONG.title &&
            added[0].lyrics === EMOJI_SONG.lyrics &&
            s.viewer?.text === EMOJI_SONG.lyrics &&
            s.headerH1 === EMOJI_SONG.title &&
            okSets(s).length === 1,
          `일본어·이모지 유효 입력 → 저장 ${added.length}건(제목 ${fmt(added[0]?.title)}, 가사 원문과 같음=${added[0]?.lyrics === EMOJI_SONG.lyrics}), 뷰어 ${s.hash}, ${describeWrites(s)}`,
        )
      }),
    '필수값',
  )

  // 2. 이탈 확인: 신규·수정 × 앱 '취소'·브라우저 뒤로가기 × '머무르기'·'나가기'
  monitor.phase = 'P03-leave'
  const context = await openContext(origin, { songsRaw: LEGACY_SONGS_RAW })
  try {
    for (const mode of ['new', 'edit']) {
      for (const via of ['app', 'browser']) {
        for (const choice of ['stay', 'leave']) {
          const label = `${mode === 'new' ? '신규' : '수정'}·${via === 'app' ? "앱 '취소'" : '브라우저 뒤로가기'}·${choice === 'stay' ? T.stay : T.leave}`
          const page = await context.newPage()
          await guard(
            id,
            async () => {
              await page.goto(`${origin}/`)
              await waitList(page)
              if (mode === 'new') {
                await openNewFromList(page)
                await fillForm(page, { title: '이탈 확인 초안', lyrics: '초안 가사\n  들여쓴 줄' })
              } else {
                await openCard(page, target.id)
                await openEditFromViewer(page)
                await fillForm(page, { title: `${target.title} 고침`, artist: '' })
              }
              await resetCounters(page)
              const dirty = await readScreen(page)
              const bu0 = beforeUnloadCount(page)
              if (via === 'app') await button(page, T.cancel).click()
              else await browserBack(page)
              await waitDialog(page, T.leaveConfirm)
              await waitHash(page, dirty.hash)
              let s = await readScreen(page)
              const focus = await activeInfo(page)
              expectThat(
                id,
                s.dialog?.role === 'alertdialog' &&
                  s.dialog.modal === 'true' &&
                  sameArray(s.dialog.buttons, [T.stay, T.leave]) &&
                  s.openDialogs === 1 &&
                  s.showModal === 1 &&
                  focus.inDialog &&
                  focus.name === T.stay &&
                  s.hash === dirty.hash &&
                  s.form &&
                  beforeUnloadCount(page) === bu0,
                `[${label}] 대화상자 ${s.openDialogs}개(showModal ${s.showModal}회, role ${s.dialog?.role}, aria-modal ${s.dialog?.modal}, 이름 "${s.dialog?.name}", 버튼 ${fmt(s.dialog?.buttons)}), ` +
                  `처음 포커스 ${describeActive(focus)}, 주소 ${s.hash}(이동 전 ${dirty.hash}), 폼 유지 ${s.form}, 브라우저 기본 확인(beforeunload) ${beforeUnloadCount(page) - bu0}회`,
              )
              if (mode === 'new' && via === 'browser' && choice === 'stay') await shot(page, 'P03-2-leave-dialog-browser-back.png')
              if (choice === 'stay') {
                await dialogButton(page, T.stay).click()
                await waitNoDialog(page)
                s = await readScreen(page)
                expectThat(
                  id,
                  s.hash === dirty.hash &&
                    s.state?.idx === dirty.state?.idx &&
                    s.length === dirty.length &&
                    s.form &&
                    fmt(formValues(s)) === fmt(formValues(dirty)) &&
                    s.showModal === 1 &&
                    songTouches(s).length === 0,
                  `[${label}] 머무르기 → 같은 주소 ${s.hash}(history idx ${s.state?.idx}, length ${dirty.length} → ${s.length}), 초안 그대로=${fmt(formValues(s)) === fmt(formValues(dirty))}, ` +
                    `대화상자 ${s.showModal}회만, ${describeWrites(s)}`,
                )
                if (via === 'browser') {
                  // 거절 뒤 다시 뒤로가기: 다시 묻고, 이번에는 나가기
                  await browserBack(page)
                  await waitDialog(page, T.leaveConfirm)
                  await waitHash(page, dirty.hash)
                  s = await readScreen(page)
                  const again = s.showModal === 2 && s.openDialogs === 1 && s.hash === dirty.hash
                  await dialogButton(page, T.leave).click()
                  await waitLeaveDestination(page, mode, target)
                  const out = await readScreen(page)
                  expectThat(
                    id,
                    again &&
                      leaveDestinationOk(out, mode, target) &&
                      songTouches(out).length === 0 &&
                      out.raw === dirty.raw &&
                      out.showModal === 2 &&
                      beforeUnloadCount(page) === bu0,
                    `[${label}] 거절 뒤 다시 뒤로가기 → 다시 물음(showModal 누적 ${s.showModal}회, 주소 ${s.hash}) → 나가기 → ${describeDestination(out)}, ` +
                      `${describeWrites(out)}, 나간 뒤 대화상자 추가 ${out.showModal - 2}회, beforeunload ${beforeUnloadCount(page) - bu0}회`,
                  )
                }
              } else {
                await dialogButton(page, T.leave).click()
                await waitLeaveDestination(page, mode, target)
                s = await readScreen(page)
                expectThat(
                  id,
                  leaveDestinationOk(s, mode, target) &&
                    songTouches(s).length === 0 &&
                    s.raw === dirty.raw &&
                    s.openDialogs === 0 &&
                    s.showModal === 1 &&
                    beforeUnloadCount(page) === bu0,
                  `[${label}] 나가기 → ${describeDestination(s)}, 저장 원문 그대로=${s.raw === dirty.raw}, ${describeWrites(s)}, 대화상자 ${s.showModal}회(다시 묻지 않음), beforeunload ${beforeUnloadCount(page) - bu0}회`,
                )
              }
            },
            label,
          )
          await page.close().catch(() => {})
        }
      }
    }

    // 3. 원래 값으로 되돌린 폼은 묻지 않음(앱 취소·브라우저 뒤로가기·새로고침), 변경 중 새로고침은 브라우저 기본 확인
    monitor.phase = 'P03-revert'
    const page = await context.newPage()
    await guard(
      id,
      async () => {
        await page.goto(`${origin}/`)
        await waitList(page)
        await openNewFromList(page)
        await fillForm(page, { title: '잠깐 입력', lyrics: '잠깐' })
        await fillForm(page, { title: '', lyrics: '' })
        await resetCounters(page)
        let bu0 = beforeUnloadCount(page)
        await page.reload()
        await waitForm(page, T.newHeading)
        let s = await readScreen(page)
        expectThat(id, beforeUnloadCount(page) === bu0, `신규 폼에 입력했다가 지움 → 새로고침: beforeunload 대화상자 ${beforeUnloadCount(page) - bu0}회`)
        await fillForm(page, { title: '되돌릴 제목' })
        await fillForm(page, { title: '' })
        await button(page, T.cancel).click()
        await waitList(page)
        s = await readScreen(page)
        expectThat(
          id,
          isListHash(s.hash) && s.showModal === 0 && s.openDialogs === 0,
          `신규 폼 입력 후 원래 값(빈 값)으로 되돌림 → '취소' → 바로 목록(주소 "${s.hash}"), 대화상자 ${s.showModal}회`,
        )
        await openCard(page, target.id)
        await openEditFromViewer(page)
        await resetCounters(page)
        await fillForm(page, { title: `${target.title}!!`, artist: '바뀐 가수' })
        await fillForm(page, { title: target.title, artist: target.artist })
        await browserBack(page)
        await waitViewer(page, target.id)
        s = await readScreen(page)
        expectThat(
          id,
          s.showModal === 0 && s.openDialogs === 0 && s.headerH1 === target.title && songTouches(s).length === 0,
          `수정 폼 제목·가수를 바꿨다가 원래 값으로 되돌림 → 브라우저 뒤로가기 → 바로 뷰어 ${s.hash}, 대화상자 ${s.showModal}회, ${describeWrites(s)}`,
        )
        await openEditFromViewer(page)
        await fillForm(page, { title: `${target.title} 변경 중` })
        bu0 = beforeUnloadCount(page)
        await page.reload()
        await waitForm(page, T.editHeading)
        s = await readScreen(page)
        expectThat(
          id,
          beforeUnloadCount(page) === bu0 + 1 && s.fields.title.value === target.title && s.raw === LEGACY_SONGS_RAW,
          `수정 폼 변경 중 새로고침(문서를 떠나는 이동) → 브라우저 기본 확인(beforeunload) ${beforeUnloadCount(page) - bu0}회 → 수락 → 저장 없이 다시 열림(제목 "${s.fields.title.value}")`,
        )
      },
      '원복·beforeunload',
    )
    await page.close().catch(() => {})

    // 4. 저장 성공 뒤에는 경고 없음, 저장 뒤 뒤로가기로 폼에 다시 들어가지 않음
    monitor.phase = 'P03-after-save'
    const page2 = await context.newPage()
    await guard(
      id,
      async () => {
        await page2.goto(`${origin}/`)
        await waitList(page2)
        await openNewFromList(page2)
        await fillForm(page2, { title: '저장 뒤 경고 없음', lyrics: '저장 뒤 경고 없음 가사' })
        await resetCounters(page2)
        await button(page2, T.save).click()
        await waitFor(page2, () => location.hash.startsWith('#/song/') && document.querySelector('main[aria-label="가사"]') !== null)
        let bu0 = beforeUnloadCount(page2)
        await browserBack(page2)
        await waitList(page2)
        let s = await readScreen(page2)
        expectThat(
          id,
          isListHash(s.hash) && !s.form && s.showModal === 0 && beforeUnloadCount(page2) === bu0,
          `신규 저장 성공 → 뷰어 → 브라우저 뒤로가기 → 목록(주소 "${s.hash}", 폼 재진입 없음), 대화상자 ${s.showModal}회, beforeunload ${beforeUnloadCount(page2) - bu0}회`,
        )
        await openCard(page2, target.id)
        await openEditFromViewer(page2)
        await fillForm(page2, { lyrics: `${target.lyrics}\n추가한 줄` })
        await resetCounters(page2)
        await button(page2, T.save).click()
        await waitViewer(page2, target.id)
        bu0 = beforeUnloadCount(page2)
        await page2.reload()
        await waitViewer(page2, target.id)
        s = await readScreen(page2)
        const reloadQuiet = beforeUnloadCount(page2) === bu0
        await browserBack(page2)
        await waitList(page2)
        s = await readScreen(page2)
        expectThat(
          id,
          reloadQuiet && isListHash(s.hash) && !s.form && s.showModal === 0 && findSong(s.raw, target.id)?.lyrics === `${target.lyrics}\n추가한 줄`,
          `수정 저장 성공 → 원래 뷰어 → 새로고침(beforeunload ${reloadQuiet ? '0회' : '있음'}) → 브라우저 뒤로가기 → 목록(주소 "${s.hash}", 폼 ${s.form}), 대화상자 ${s.showModal}회`,
        )
      },
      '저장 뒤',
    )
    await page2.close().catch(() => {})

    // 5. 직접 연 #/new·#/edit/<id>에서 앱 '취소'
    monitor.phase = 'P03-direct'
    for (const mode of ['new', 'edit']) {
      for (const dirtyForm of [false, true]) {
        const label = `직접 연 ${mode === 'new' ? '#/new' : `#/edit/${target.id}`}·${dirtyForm ? '변경 후 취소 → 나가기' : '변경 없이 취소'}`
        const page3 = await context.newPage()
        await guard(
          id,
          async () => {
            await page3.goto(`${origin}/${mode === 'new' ? '#/new' : editHash(target.id)}`)
            await waitForm(page3, mode === 'new' ? T.newHeading : T.editHeading)
            if (dirtyForm) await fillForm(page3, { title: '직접 연 폼 초안' })
            await resetCounters(page3)
            const before = await readScreen(page3)
            await button(page3, T.cancel).click()
            if (dirtyForm) {
              await waitDialog(page3, T.leaveConfirm)
              await dialogButton(page3, T.leave).click()
            }
            await waitLeaveDestination(page3, mode, target)
            const s = await readScreen(page3)
            const hashOk = mode === 'new' ? s.hash === '#/' : s.hash === songHash(target.id)
            expectThat(
              id,
              leaveDestinationOk(s, mode, target) && hashOk && s.length === before.length && s.showModal === (dirtyForm ? 1 : 0) && songTouches(s).length === 0,
              `[${label}] → ${describeDestination(s)}, history.length ${before.length} → ${s.length}(현재 항목을 바꿈), 대화상자 ${s.showModal}회, ${describeWrites(s)}`,
            )
          },
          label,
        )
        await page3.close().catch(() => {})
      }
    }
  } finally {
    await context.close().catch(() => {})
  }
}

/** 저장 없이 떠난 뒤의 목적지: 신규는 목록, 수정은 원래 뷰어 */
async function waitLeaveDestination(page, mode, target) {
  if (mode === 'new') await waitList(page)
  else await waitViewer(page, target.id)
}
/** 신규는 목록, 수정은 그 곡의 뷰어(지금 저장된 제목·가사를 그대로 보여 줌) */
function leaveDestinationOk(s, mode, target) {
  if (mode === 'new') return isListHash(s.hash) && !s.form && s.h1s[0] === APP_NAME
  const stored = findSong(s.raw, target.id)
  return s.hash === songHash(target.id) && !s.form && stored !== null && s.headerH1 === stored.title.trim() && s.viewer?.text === stored.lyrics
}
const describeDestination = (s) => (s.form ? `폼 그대로(${s.hash})` : s.viewer ? `뷰어 ${s.hash} "${s.headerH1}"` : `목록(주소 "${s.hash}")`)

// ───────────────────────── P04 검색·별 ─────────────────────────

async function scenarioP04(origin) {
  const id = 'P04'
  monitor.phase = 'P04'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: QA_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        let s = await readScreen(page)
        expectThat(
          id,
          sameArray(cardIds(s), ['C', 'A', 'B', 'D']) && s.search?.name === T.search && s.favoritesOnly === 'false',
          `초기 목록 ${fmt(cardIds(s))}(기대 C, A, B, D), 검색 입력 이름 "${s.search?.name}", '${T.favoritesOnly}' aria-pressed ${s.favoritesOnly}`,
        )
        const searchbox = page.getByRole('searchbox', { name: T.search })
        expectThat(id, (await searchbox.count()) === 1, `role searchbox '${T.search}' ${await searchbox.count()}개`)
        await resetCounters(page)
        const hash0 = s.hash
        const length0 = s.length

        // 1. QA 2절 검색 예시(실제 입력)
        const examples = [
          { query: '   ', expect: ['C', 'A', 'B', 'D'], note: '공백뿐' },
          { query: ' 별 ', expect: ['C', 'A'], note: '제목' },
          { query: 'hARu', expect: ['C', 'A'], note: '가수(대소문자 무시)' },
          { query: 'moon', expect: ['B'], note: '제목' },
          { query: '0012', expect: ['A'], note: 'TJ(선행 0)' },
          { query: '0054', expect: ['B'], note: '금영(선행 0)' },
          { query: '반딧불', expect: [], note: '가사에만 있음' },
        ]
        for (const ex of examples) {
          await typeQuery(page, ex.query)
          s = await readScreen(page)
          const noMatchOk = ex.expect.length > 0 || (s.text.includes(T.noMatch) && s.buttons.includes(T.resetFilter))
          expectThat(
            id,
            sameArray(cardIds(s), ex.expect) && s.search.value === ex.query && noMatchOk && s.buttons.includes(T.clearSearch),
            `검색 ${fmt(ex.query)}(${ex.note}) → ${fmt(cardIds(s))}(기대 ${fmt(ex.expect)}), 입력창 원문 유지=${s.search.value === ex.query}` +
              `${ex.expect.length === 0 ? `, '${T.noMatch}' ${s.text.includes(T.noMatch)}·'${T.resetFilter}' ${s.buttons.includes(T.resetFilter)}` : ''}, '${T.clearSearch}' 버튼 ${s.buttons.includes(T.clearSearch)}`,
          )
          if (ex.query === '반딧불') await shot(page, 'P04-1-search-lyrics-only-no-match.png')
        }

        // 2. moon + 즐겨찾기만 보기 → 0건 → X(검색어만 지움) / 다시 0건 → 필터 초기화(둘 다 해제)
        await typeQuery(page, 'moon')
        await button(page, T.favoritesOnly).click()
        await sleep(150)
        s = await readScreen(page)
        expectThat(
          id,
          s.cards.length === 0 && s.text.includes(T.noMatch) && s.favoritesOnly === 'true',
          `'moon' + '${T.favoritesOnly}' → 카드 ${s.cards.length}개, '${T.noMatch}' ${s.text.includes(T.noMatch)}, 토글 aria-pressed ${s.favoritesOnly}`,
        )
        await shot(page, 'P04-2-moon-favorites-only.png')
        await button(page, T.clearSearch).click()
        await sleep(150)
        s = await readScreen(page)
        expectThat(
          id,
          s.search.value === '' && s.search.focused && s.favoritesOnly === 'true' && sameArray(cardIds(s), ['C', 'A']) && !s.buttons.includes(T.clearSearch),
          `X('${T.clearSearch}') → 검색어 ${fmt(s.search.value)}, 입력창 포커스 ${s.search.focused}, 즐겨찾기만 보기 유지 ${s.favoritesOnly}, 카드 ${fmt(cardIds(s))}(기대 C, A), X 버튼 사라짐 ${!s.buttons.includes(T.clearSearch)}`,
        )
        await typeQuery(page, 'moon')
        s = await readScreen(page)
        const zeroAgain = s.cards.length === 0 && s.favoritesOnly === 'true'
        await button(page, T.resetFilter).click()
        await sleep(150)
        s = await readScreen(page)
        expectThat(
          id,
          zeroAgain && s.search.value === '' && s.favoritesOnly === 'false' && sameArray(cardIds(s), ['C', 'A', 'B', 'D']),
          `다시 'moon' + 즐겨찾기만 보기(0건=${zeroAgain}) → '${T.resetFilter}' → 검색어 ${fmt(s.search.value)}, 토글 ${s.favoritesOnly}, 카드 ${fmt(cardIds(s))}(기대 C, A, B, D)`,
        )
        expectThat(
          id,
          songTouches(s).length === 0 && s.raw === QA_RAW && s.hash === hash0 && s.length === length0,
          `검색·필터 조작 중 곡 키 쓰기 ${songTouches(s).length}회, 저장 원문 그대로=${s.raw === QA_RAW}, 주소 "${s.hash}"·history.length ${s.length} 그대로`,
        )

        // 3. 카드 별: 터치(tap) → URL 불변, 즉시 정렬
        await resetCounters(page)
        await page.getByRole('button', { name: starName(qaTitle('B')), exact: true }).tap()
        await waitFor(page, () => document.querySelector('a[data-song-id="B"]')?.parentElement?.querySelector('button[aria-pressed="true"]') != null)
        s = await readScreen(page)
        let match = listMatchesStore(s)
        expectThat(
          id,
          pressedOf(s, 'B') === 'true' &&
            findSong(s.raw, 'B')?.isFavorite === true &&
            match.ok &&
            cardIds(s)[0] === 'B' &&
            s.hash === hash0 &&
            s.length === length0 &&
            s.viewer === null &&
            okSets(s).length === 1,
          `'${starName(qaTitle('B'))}' 터치 → aria-pressed ${pressedOf(s, 'B')}, 저장값 isFavorite ${findSong(s.raw, 'B')?.isFavorite}, 카드 ${fmt(cardIds(s))}(저장값 기준 기대 ${fmt(match.order)}), ` +
            `주소 "${s.hash}"·history.length ${s.length} 그대로, 뷰어 열림 ${s.viewer !== null}, ${describeWrites(s)}`,
        )

        // 4. 카드 별: 키보드(Tab으로 포커스 → Enter 켬 → Space 끔)
        await page.locator('header h1').click()
        const tab = await tabTo(page, (a) => a.name === starName(qaTitle('D')))
        await resetCounters(page)
        await page.keyboard.press('Enter')
        await waitFor(page, () => document.querySelector('a[data-song-id="D"]')?.parentElement?.querySelector('button[aria-pressed="true"]') != null)
        s = await readScreen(page)
        match = listMatchesStore(s)
        const afterEnter = { ok: pressedOf(s, 'D') === 'true' && match.ok && cardIds(s)[0] === 'D', order: cardIds(s), focus: describeActive(s.active) }
        await page.keyboard.press('Space')
        await waitFor(page, () => document.querySelector('a[data-song-id="D"]')?.parentElement?.querySelector('button[aria-pressed="false"]') != null)
        s = await readScreen(page)
        match = listMatchesStore(s)
        expectThat(
          id,
          tab.ok &&
            afterEnter.ok &&
            pressedOf(s, 'D') === 'false' &&
            findSong(s.raw, 'D')?.isFavorite === false &&
            match.ok &&
            s.hash === hash0 &&
            s.length === length0 &&
            s.viewer === null &&
            okSets(s).length === 2,
          `Tab ${tab.presses}회로 '${starName(qaTitle('D'))}' 포커스 → Enter → 켬·맨 앞 ${fmt(afterEnter.order)}(포커스 ${afterEnter.focus}) → Space → 끔 ${fmt(cardIds(s))}(저장값 기준 ${fmt(match.order)}), ` +
            `주소·history.length 그대로, 뷰어 열림 ${s.viewer !== null}, ${describeWrites(s)}`,
        )

        // 5. 뷰어에서 별 → 같은 곡·가사 scrollTop 유지
        await openCard(page, 'D')
        await page.evaluate(() => {
          const main = document.querySelector('main[aria-label="가사"]')
          main.__p2mark = 'before-toggle'
          main.scrollTop = 600
        })
        await sleep(150)
        const v0 = await readScreen(page)
        await resetCounters(page)
        await button(page, T.favorite).click()
        await waitFor(page, () => document.querySelector('header button[aria-pressed="true"]') !== null)
        const v1 = await readScreen(page)
        expectThat(
          id,
          v0.viewer?.scrollTop === 600 &&
            v1.viewer?.scrollTop === 600 &&
            v1.viewer?.mark === 'before-toggle' &&
            v1.hash === v0.hash &&
            v1.length === v0.length &&
            headerPressed(v1) === 'true' &&
            findSong(v1.raw, 'D')?.isFavorite === true &&
            okSets(v1).length === 1,
          `뷰어 D 가사 scrollTop ${v0.viewer?.scrollTop}/${v0.viewer?.scrollMax} → '즐겨찾기' → scrollTop ${v1.viewer?.scrollTop}, 같은 가사 요소=${v1.viewer?.mark === 'before-toggle'}, ` +
            `주소 ${v1.hash} 그대로, aria-pressed ${headerPressed(v1)}, 저장값 ${findSong(v1.raw, 'D')?.isFavorite}`,
        )
        await shot(page, 'P04-3-viewer-favorite-scroll-kept.png')
        await backToList(page)
        s = await readScreen(page)
        match = listMatchesStore(s)
        expectThat(
          id,
          match.ok && pressedOf(s, 'D') === 'true',
          `목록 복귀 → 카드 ${fmt(cardIds(s))}·별 ${fmt(s.cards.map((c) => `${c.id}:${c.pressed}`))}, 저장값 기준 순서 ${fmt(match.order)}·별 일치=${match.starsOk}`,
        )

        // 6. 즐겨찾기만 보기 중 별 끄기 → 카드가 바로 빠짐
        await button(page, T.favoritesOnly).click()
        await sleep(150)
        s = await readScreen(page)
        const favoritesBefore = cardIds(s)
        await resetCounters(page)
        await page.getByRole('button', { name: starName(qaTitle('A')), exact: true }).click()
        await waitFor(page, () => document.querySelector('a[data-song-id="A"]') === null)
        s = await readScreen(page)
        expectThat(
          id,
          favoritesBefore.includes('A') &&
            !cardIds(s).includes('A') &&
            sameArray(cardIds(s), favoritesBefore.filter((x) => x !== 'A')) &&
            findSong(s.raw, 'A')?.isFavorite === false &&
            okSets(s).length === 1,
          `즐겨찾기만 보기 ${fmt(favoritesBefore)} → '${starName(qaTitle('A'))}' 끄기 → ${fmt(cardIds(s))}(A 빠짐), 저장값 A.isFavorite ${findSong(s.raw, 'A')?.isFavorite}`,
        )
        await button(page, T.favoritesOnly).click()
        await sleep(150)

        // 7. 새로고침 뒤 저장된 별과 일치
        await page.reload()
        await waitList(page)
        s = await readScreen(page)
        match = listMatchesStore(s)
        expectThat(
          id,
          match.ok && s.search.value === '' && s.favoritesOnly === 'false',
          `새로고침 → 카드 ${fmt(cardIds(s))}·별 ${fmt(s.cards.map((c) => `${c.id}:${c.pressed}`))}, 저장값 기준 순서 ${fmt(match.order)}·별 일치=${match.starsOk}, 검색·필터 초기화(저장하지 않음)`,
        )
      }),
    '검색·별',
  )

  monitor.phase = 'P04-tie'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: QA_TIE_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        const s = await readScreen(page)
        expectThat(id, sameArray(cardIds(s), ['A', 'C', 'B', 'D']), `C·A의 updatedAt을 300으로 같게 → ${fmt(cardIds(s))}(기대 A, C, B, D: 동률은 저장 순서)`)
      }),
    '동률',
  )
}

// ───────────────────────── P05 삭제·빈 상태 ─────────────────────────

async function scenarioP05(origin) {
  const id = 'P05'
  monitor.phase = 'P05'
  await guard(
    id,
    () =>
      withPage(origin, {}, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        let s = await readScreen(page)
        expectThat(id, sameArray(cardIds(s), SAMPLES.map((x) => x.id)), `새 프로필 샘플 ${fmt(cardIds(s))}`)
        const [first, second] = SAMPLES

        // 1. 삭제 취소(버튼·Esc) → 같은 뷰어·쓰기 0회
        await openCard(page, first.id)
        const v0 = await readScreen(page)
        await resetCounters(page)
        await button(page, T.delete).click()
        await waitDialog(page, T.deleteConfirm)
        s = await readScreen(page)
        const focus = await activeInfo(page)
        expectThat(
          id,
          s.dialog?.role === 'alertdialog' && s.dialog.modal === 'true' && sameArray(s.dialog.buttons, [T.cancel, T.deleteOk]) && focus.inDialog && focus.name === T.cancel,
          `'${T.delete}' → 대화상자 role ${s.dialog?.role}, aria-modal ${s.dialog?.modal}, 이름 "${s.dialog?.name}", 버튼 ${fmt(s.dialog?.buttons)}, 처음 포커스 ${describeActive(focus)}`,
        )
        await shot(page, 'P05-1-delete-dialog.png')
        await dialogButton(page, T.cancel).click()
        await waitNoDialog(page)
        s = await readScreen(page)
        const afterCancelFocus = await activeInfo(page)
        expectThat(
          id,
          s.hash === v0.hash && s.headerH1 === first.title && s.viewer !== null && songTouches(s).length === 0 && s.raw === v0.raw && afterCancelFocus.name === T.delete,
          `'${T.cancel}' → 같은 뷰어 ${s.hash} "${s.headerH1}", ${describeWrites(s)}, 원문 그대로=${s.raw === v0.raw}, 포커스 ${describeActive(afterCancelFocus)}`,
        )
        await button(page, T.delete).click()
        await waitDialog(page, T.deleteConfirm)
        await page.keyboard.press('Escape')
        await waitNoDialog(page)
        s = await readScreen(page)
        expectThat(
          id,
          s.hash === v0.hash && s.viewer !== null && songTouches(s).length === 0 && s.raw === v0.raw && s.showModal === 2,
          `다시 '${T.delete}' → Esc → 같은 뷰어 ${s.hash}, ${describeWrites(s)}, 원문 그대로=${s.raw === v0.raw}`,
        )

        // 2. 삭제 확인 → 그 곡만 사라지고 목록
        await button(page, T.delete).click()
        await waitDialog(page, T.deleteConfirm)
        await dialogButton(page, T.deleteOk).click()
        await waitList(page)
        s = await readScreen(page)
        expectThat(
          id,
          isListHash(s.hash) && sameArray(cardIds(s), [second.id]) && sameArray(idsOf(s.raw), [second.id]) && okSets(s).length === 1,
          `'${T.deleteOk}' → 목록(주소 "${s.hash}"), 카드 ${fmt(cardIds(s))}, 저장값 ID ${fmt(idsOf(s.raw))}, ${describeWrites(s)}`,
        )

        // 3. 필터 결과 0건 → 필터 초기화 → 전체
        await typeQuery(page, '없는 곡 zzz')
        s = await readScreen(page)
        const zero = s.cards.length === 0 && s.text.includes(T.noMatch) && s.buttons.includes(T.resetFilter)
        await shot(page, 'P05-2-filter-no-match.png')
        await button(page, T.resetFilter).click()
        await sleep(150)
        s = await readScreen(page)
        expectThat(
          id,
          zero && sameArray(cardIds(s), [second.id]) && s.search.value === '',
          `검색 '없는 곡 zzz' → 0건·'${T.noMatch}'·'${T.resetFilter}' 보임=${zero} → '${T.resetFilter}' → 카드 ${fmt(cardIds(s))}, 검색어 ${fmt(s.search.value)}`,
        )

        // 4. 마지막 곡 삭제 → 새로고침 → 0곡 CTA → #/new
        await openCard(page, second.id)
        await resetCounters(page)
        await button(page, T.delete).click()
        await waitDialog(page, T.deleteConfirm)
        await dialogButton(page, T.deleteOk).click()
        await waitList(page)
        s = await readScreen(page)
        const emptied = s.cards.length === 0 && s.text.includes(T.empty) && s.raw === EMPTY_STORE_RAW
        await page.reload()
        await waitList(page)
        s = await readScreen(page)
        expectThat(
          id,
          emptied &&
            s.cards.length === 0 &&
            s.text.includes(T.empty) &&
            s.buttons.includes(T.firstCta) &&
            s.alerts.length === 0 &&
            s.search === null &&
            !s.buttons.includes(T.addSong) &&
            s.raw === EMPTY_STORE_RAW &&
            s.writes.length === 0,
          `마지막 곡 삭제 → 0곡(저장값 ${s.raw}) → 새로고침 → '${T.empty}' ${s.text.includes(T.empty)}, '${T.firstCta}' ${s.buttons.includes(T.firstCta)}, ` +
            `안내 ${s.alerts.length}개, 검색창 ${s.search !== null}, 곡 추가 ${s.buttons.includes(T.addSong)}, 샘플 재주입 없음(쓰기 ${s.writes.length}회)`,
        )
        await shot(page, 'P05-3-empty-after-reload.png')
        await button(page, T.firstCta).click()
        await waitForm(page, T.newHeading)
        s = await readScreen(page)
        expectThat(id, s.hash === '#/new' && s.state?.fromList === true && s.form, `'${T.firstCta}' → ${s.hash}(history.state ${fmt(s.state)}), 폼 '${s.headerH1}'`)
      }),
    '삭제·빈 상태',
  )
}

// ───────────────────────── P06 쓰기 실패·재시도 ─────────────────────────

async function scenarioP06(origin) {
  const id = 'P06'
  monitor.phase = 'P06'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: LEGACY_SONGS_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        const writeFailed = STORAGE_MESSAGE['write-failed']

        // 1. 신규 저장 실패 → 재시도
        await openNewFromList(page)
        const draft = { title: '실패 후 재시도 곡', artist: '재시도', tj: '00999', lyrics: '재시도 가사\n  들여쓴 둘째 줄\n' }
        await fillForm(page, draft)
        let s0 = await readScreen(page)
        await resetCounters(page)
        await setFailSongWrites(page, true)
        await button(page, T.save).click()
        await waitAlert(page, writeFailed)
        let s = await readScreen(page)
        expectThat(
          id,
          s.alerts.length === 1 &&
            s.alerts[0].includes(writeFailed) &&
            s.raw === s0.raw &&
            s.hash === '#/new' &&
            s.form &&
            fmt(formValues(s)) === fmt(formValues(s0)) &&
            failedSets(s).length === 1 &&
            okSets(s).length === 0,
          `[신규] 쓰기 예외 → 안내 ${s.alerts.length}개 ${short(s.alerts[0], 70)}, 저장 원문 그대로=${s.raw === s0.raw}, 주소 ${s.hash}, 초안 그대로=${fmt(formValues(s)) === fmt(formValues(s0))}, ${describeWrites(s)}`,
        )
        await shot(page, 'P06-1-new-save-failed.png')
        await setFailSongWrites(page, false)
        await resetCounters(page)
        await button(page, T.save).click()
        await waitFor(page, () => location.hash.startsWith('#/song/') && document.querySelector('main[aria-label="가사"]') !== null)
        s = await readScreen(page)
        const created = songsOf(s.raw).filter((x) => x.title === draft.title)
        expectThat(
          id,
          created.length === 1 && created[0].lyrics === draft.lyrics && created[0].tjNumber === '00999' && okSets(s).length === 1 && songsOf(s.raw).length === LEGACY_SONGS.length + 1,
          `[신규] 실패 해제 → 같은 입력으로 재시도 → 새 곡 ${created.length}건(원문 일치=${created[0]?.lyrics === draft.lyrics}), ${describeWrites(s)}, 뷰어 ${s.hash}`,
        )
        const song = created[0]

        // 2. 수정 저장 실패 → 재시도
        await openEditFromViewer(page)
        await fillForm(page, { title: `${draft.title} 수정` })
        s0 = await readScreen(page)
        await resetCounters(page)
        await setFailSongWrites(page, true)
        await button(page, T.save).click()
        await waitAlert(page, writeFailed)
        s = await readScreen(page)
        expectThat(
          id,
          s.alerts.length === 1 &&
            s.raw === s0.raw &&
            s.hash === editHash(song.id) &&
            s.form &&
            fmt(formValues(s)) === fmt(formValues(s0)) &&
            failedSets(s).length === 1 &&
            okSets(s).length === 0,
          `[수정] 쓰기 예외 → 안내 ${short(s.alerts[0], 70)}, 저장 원문 그대로=${s.raw === s0.raw}, 주소 ${s.hash}, 초안 그대로, ${describeWrites(s)}`,
        )
        await setFailSongWrites(page, false)
        await resetCounters(page)
        await button(page, T.save).click()
        await waitViewer(page, song.id)
        s = await readScreen(page)
        const edited = findSong(s.raw, song.id)
        expectThat(
          id,
          edited?.title === `${draft.title} 수정` && edited.updatedAt > song.updatedAt && edited.createdAt === song.createdAt && okSets(s).length === 1 && songsOf(s.raw).length === LEGACY_SONGS.length + 1,
          `[수정] 재시도 → 제목 ${fmt(edited?.title)}, updatedAt ${song.updatedAt} → ${edited?.updatedAt}, ${describeWrites(s)}, 곡 수 그대로`,
        )

        // 3. 뷰어 별 실패 → 재시도
        s0 = await readScreen(page)
        await resetCounters(page)
        await setFailSongWrites(page, true)
        await button(page, T.favorite).click()
        await waitAlert(page, writeFailed)
        s = await readScreen(page)
        expectThat(
          id,
          s.alerts.length === 1 && headerPressed(s) === headerPressed(s0) && s.raw === s0.raw && s.hash === s0.hash && failedSets(s).length === 1,
          `[뷰어 별] 쓰기 예외 → 안내 ${short(s.alerts[0], 60)}, aria-pressed ${headerPressed(s0)} 그대로=${headerPressed(s) === headerPressed(s0)}, 원문 그대로=${s.raw === s0.raw}, 주소 그대로`,
        )
        await shot(page, 'P06-2-viewer-favorite-failed.png')
        await setFailSongWrites(page, false)
        await resetCounters(page)
        await button(page, T.favorite).click()
        await waitFor(page, () => document.querySelector('header button[aria-pressed="true"]') !== null)
        s = await readScreen(page)
        expectThat(
          id,
          findSong(s.raw, song.id)?.isFavorite === true && headerPressed(s) === 'true' && okSets(s).length === 1 && s.alerts.length === 0,
          `[뷰어 별] 재시도 → 저장값 isFavorite ${findSong(s.raw, song.id)?.isFavorite}(한 번만 반전), ${describeWrites(s)}, 안내 사라짐 ${s.alerts.length === 0}`,
        )

        // 4. 뷰어 삭제 실패 → 재시도
        s0 = await readScreen(page)
        await resetCounters(page)
        await setFailSongWrites(page, true)
        await button(page, T.delete).click()
        await waitDialog(page, T.deleteConfirm)
        await dialogButton(page, T.deleteOk).click()
        await waitAlert(page, writeFailed)
        s = await readScreen(page)
        expectThat(
          id,
          s.alerts.length === 1 && s.openDialogs === 0 && s.hash === s0.hash && s.viewer !== null && s.raw === s0.raw && failedSets(s).length === 1,
          `[삭제] 쓰기 예외 → 안내 ${short(s.alerts[0], 60)}, 대화상자 닫힘, 같은 뷰어 ${s.hash}, 곡 그대로(원문 ===${s.raw === s0.raw})`,
        )
        await setFailSongWrites(page, false)
        await resetCounters(page)
        await button(page, T.delete).click()
        await waitDialog(page, T.deleteConfirm)
        await dialogButton(page, T.deleteOk).click()
        await waitList(page)
        s = await readScreen(page)
        expectThat(
          id,
          findSong(s.raw, song.id) === null && songsOf(s.raw).length === LEGACY_SONGS.length && okSets(s).length === 1 && !cardIds(s).includes(song.id),
          `[삭제] 재시도 → 목록(주소 "${s.hash}"), 저장값에서 그 곡만 사라짐(곡 수 ${songsOf(s.raw).length}), ${describeWrites(s)}`,
        )

        // 5. 목록 카드 별 실패 → 재시도
        const crlf = LEGACY_SONGS[1]
        s0 = await readScreen(page)
        await resetCounters(page)
        await setFailSongWrites(page, true)
        await page.getByRole('button', { name: starName(crlf.title), exact: true }).click()
        await waitAlert(page, writeFailed)
        s = await readScreen(page)
        expectThat(
          id,
          s.alerts.length === 1 &&
            pressedOf(s, crlf.id) === pressedOf(s0, crlf.id) &&
            sameArray(cardIds(s), cardIds(s0)) &&
            s.raw === s0.raw &&
            s.hash === s0.hash &&
            failedSets(s).length === 1,
          `[목록 별] 쓰기 예외 → 안내 ${short(s.alerts[0], 60)}, 별 ${pressedOf(s0, crlf.id)} 그대로, 카드 순서 그대로 ${fmt(cardIds(s))}, 원문 그대로, 주소 그대로`,
        )
        await shot(page, 'P06-3-list-star-failed.png')
        await setFailSongWrites(page, false)
        await resetCounters(page)
        await page.getByRole('button', { name: starName(crlf.title), exact: true }).click()
        await waitFor(page, (cid) => {
          const card = Array.from(document.querySelectorAll('a[data-song-id]')).find((a) => a.dataset.songId === cid)
          return card?.parentElement?.querySelector('button[aria-pressed="true"]') != null
        }, crlf.id)
        s = await readScreen(page)
        expectThat(
          id,
          findSong(s.raw, crlf.id)?.isFavorite === true && okSets(s).length === 1 && listMatchesStore(s).ok,
          `[목록 별] 재시도 → 저장값 isFavorite ${findSong(s.raw, crlf.id)?.isFavorite}(한 번만 반전), ${describeWrites(s)}, 카드 ${fmt(cardIds(s))}`,
        )

        // 6. 열린 수정 폼의 곡이 저장값에서 사라짐 → not-found, 새 곡 없음
        const gone = LEGACY_SONGS[2]
        await openCard(page, gone.id)
        await openEditFromViewer(page)
        await fillForm(page, { title: '사라진 곡 수정 시도' })
        const removedRaw = await page.evaluate(
          ([key, songId]) => {
            const store = JSON.parse(localStorage.getItem(key))
            store.songs = store.songs.filter((x) => x.id !== songId)
            const raw = JSON.stringify(store)
            window.__p2.rawSet(key, raw)
            return raw
          },
          [SONGS_KEY, gone.id],
        )
        await resetCounters(page)
        await button(page, T.save).click()
        await waitAlert(page, STORAGE_MESSAGE['not-found'])
        s = await readScreen(page)
        expectThat(
          id,
          s.alerts.length === 1 &&
            s.raw === removedRaw &&
            !songsOf(s.raw).some((x) => x.title === '사라진 곡 수정 시도') &&
            s.hash === editHash(gone.id) &&
            s.form &&
            s.fields.title.value === '사라진 곡 수정 시도' &&
            songSets(s).length === 0,
          `[not-found] 열린 수정 폼의 곡을 저장값에서 지운 뒤 저장 → 안내 ${short(s.alerts[0], 90)}, 저장 원문 그대로(새 곡 없음, 곡 수 ${songsOf(s.raw).length}), ` +
            `주소 ${s.hash}, 초안 유지, ${describeWrites(s)}`,
        )
        await shot(page, 'P06-4-edit-not-found.png')
      }),
    '쓰기 실패',
  )
}

// ───────────────────────── P07 손상 잠금 ─────────────────────────

async function scenarioP07(origin) {
  const id = 'P07'
  // 1. 손상 원문으로 연 목록·직접 주소(주소마다 새 탭에서 문서를 처음 연다)
  for (const c of CORRUPT_CASES) {
    monitor.phase = `P07-${c.slug}`
    await guard(
      id,
      async () => {
        const context = await openContext(origin, { songsRaw: c.raw })
        try {
          const page = await context.newPage()
          await page.goto(`${origin}/`)
          await waitList(page)
          const s = await readScreen(page)
          expectThat(
            id,
            s.alerts.length >= 1 &&
              s.alerts[0].includes(T.loadProblem) &&
              s.cards.length === 0 &&
              !s.text.includes(T.empty) &&
              !s.text.includes(T.noMatch) &&
              !s.buttons.includes(T.firstCta) &&
              s.search === null &&
              !s.buttons.includes(T.addSong) &&
              s.raw === c.raw &&
              songTouches(s).length === 0,
            `[${c.label}] 목록 → 첫 안내 ${short(s.alerts[0], 50)}, 카드 ${s.cards.length}개, 0곡 문구 ${s.text.includes(T.empty)}, CTA ${s.buttons.includes(T.firstCta)}, ` +
              `검색창 ${s.search !== null}, 곡 추가 ${s.buttons.includes(T.addSong)}, 원문 ===${s.raw === c.raw}, 쓰기 ${songTouches(s).length}회`,
          )
          if (c.slug === 'syntax') await shot(page, 'P07-1-corrupted-list.png')
          await page.close()
          for (const target of [songHash(P07_OK.id), '#/new', editHash(P07_OK.id)]) {
            const direct = await context.newPage()
            await direct.goto(`${origin}/${target}`)
            await waitFor(direct, () => document.querySelector('[role="alert"]') !== null)
            const d = await readScreen(direct)
            const actionButtons = d.buttons.filter((b) => [T.favorite, T.edit, T.delete, T.save, T.cancel].includes(b))
            const problem = d.alerts.find((a) => a.includes(T.loadProblem)) ?? null
            expectThat(
              id,
              problem !== null &&
                d.hash === target &&
                !d.form &&
                d.inputs === 0 &&
                actionButtons.length === 0 &&
                d.buttons.includes(T.back) &&
                d.raw === c.raw &&
                songTouches(d).length === 0,
              `[${c.label}] 새 탭에서 직접 연 ${target} → 안내 ${short(problem ?? d.alerts[0], 40)}, 폼 ${d.form}·입력 ${d.inputs}개, ` +
                `쓰기 버튼 ${fmt(actionButtons)}, 버튼 ${fmt(d.buttons)}, 원문 ===${d.raw === c.raw}, 쓰기 ${songTouches(d).length}회`,
            )
            if (c.slug === 'blank-title' && target === '#/new') await shot(direct, 'P07-2-corrupted-direct-new.png')
            await direct.close()
          }
        } finally {
          await context.close().catch(() => {})
        }
      },
      c.label,
    )
  }

  // 2. 정상 상태로 연 화면에 손상 원문을 주입한 뒤 쓰기 시도(손상 3종 × 화면 동작 5종) → 쓰기 실패·원문 ===
  monitor.phase = 'P07-inject'
  const corruptedMessage = STORAGE_MESSAGE.corrupted
  const actions = [
    {
      key: 'new-save',
      label: '신규 폼 저장',
      async prepare(page) {
        await openNewFromList(page)
        await fillForm(page, { title: '손상 뒤 저장', lyrics: '손상 뒤 저장 가사' })
      },
      async act(page) {
        await button(page, T.save).click()
        await waitAlert(page, corruptedMessage)
      },
      verify: (s, before) => s.hash === '#/new' && s.form && fmt(formValues(s)) === fmt(formValues(before)),
      note: (s) => `주소 ${s.hash}, 초안 유지`,
    },
    {
      key: 'edit-save',
      label: '수정 폼 저장',
      async prepare(page) {
        await openCard(page, P07_OK.id)
        await openEditFromViewer(page)
        await fillForm(page, { title: '정상 곡 고침' })
      },
      async act(page) {
        await button(page, T.save).click()
        await waitAlert(page, corruptedMessage)
      },
      verify: (s, before) => s.hash === editHash(P07_OK.id) && s.form && fmt(formValues(s)) === fmt(formValues(before)),
      note: (s) => `주소 ${s.hash}, 초안 유지`,
    },
    {
      key: 'viewer-star',
      label: '뷰어 별',
      async prepare(page) {
        await openCard(page, P07_OK.id)
      },
      async act(page) {
        await button(page, T.favorite).click()
        await waitAlert(page, corruptedMessage)
      },
      verify: (s, before) => s.hash === before.hash && s.viewer !== null && headerPressed(s) === headerPressed(before),
      note: (s) => `같은 뷰어, aria-pressed ${headerPressed(s)} 그대로`,
    },
    {
      key: 'viewer-delete',
      label: '뷰어 삭제 확인',
      async prepare(page) {
        await openCard(page, P07_OK.id)
      },
      async act(page) {
        await button(page, T.delete).click()
        await waitDialog(page, T.deleteConfirm)
        await dialogButton(page, T.deleteOk).click()
        await waitFor(
          page,
          (m) => document.querySelector('dialog[open]') === null && Array.from(document.querySelectorAll('[role="alert"]')).some((a) => a.innerText.includes(m)),
          corruptedMessage,
        )
      },
      verify: (s, before) => s.hash === before.hash && s.viewer !== null && s.openDialogs === 0,
      note: (s) => `대화상자 닫힘, 같은 뷰어 ${s.hash}`,
    },
    {
      key: 'list-star',
      label: '목록 카드 별',
      async prepare() {},
      async act(page) {
        await page.getByRole('button', { name: starName(P07_OK.title), exact: true }).click()
        await waitAlert(page, corruptedMessage)
      },
      verify: (s, before) => isListHash(s.hash) && sameArray(cardIds(s), cardIds(before)) && pressedOf(s, P07_OK.id) === pressedOf(before, P07_OK.id),
      note: (s) => `별 ${pressedOf(s, P07_OK.id)} 그대로, 카드 순서 그대로 ${fmt(cardIds(s))}`,
    },
  ]
  await guard(
    id,
    async () => {
      const context = await openContext(origin, { songsRaw: P07_NORMAL_RAW })
      try {
        for (const c of CORRUPT_CASES) {
          for (const action of actions) {
            const label = `${action.label} ← ${c.label} 주입`
            const page = await context.newPage()
            await guard(
              id,
              async () => {
                // 앞 조합이 남긴 손상 원문을 정상으로 되돌리고 연다
                await page.goto(`${origin}/`)
                await injectSongsRaw(page, P07_NORMAL_RAW)
                await page.reload()
                await waitList(page)
                await action.prepare(page)
                const before = await readScreen(page)
                await injectSongsRaw(page, c.raw)
                await resetCounters(page)
                await action.act(page)
                const s = await readScreen(page)
                const alert = s.alerts.find((a) => a.includes(corruptedMessage)) ?? null
                expectThat(
                  id,
                  alert !== null && s.raw === c.raw && songTouches(s).length === 0 && action.verify(s, before),
                  `[${label}] 안내 ${short(alert, 46)}, 원문 ===${s.raw === c.raw}, ${describeWrites(s)}, ${action.note(s)}`,
                )
                if (c.slug === 'syntax' && action.key === 'new-save') await shot(page, 'P07-3-inject-new-form.png')
                if (c.slug === 'blank-lyrics' && action.key === 'viewer-delete') await shot(page, 'P07-4-inject-viewer-delete.png')
              },
              label,
            )
            await page.close().catch(() => {})
          }
        }

        // 3. 손상 화면과 실제 0곡 화면 구분(같은 탭에서 원문만 바꿔 새로고침)
        const page = await context.newPage()
        await page.goto(`${origin}/`)
        await injectSongsRaw(page, EMPTY_STORE_RAW)
        await page.reload()
        await waitList(page)
        const empty = await readScreen(page)
        const brokenRaw = corruptCase('syntax').raw
        await injectSongsRaw(page, brokenRaw)
        await page.reload()
        await waitList(page)
        const broken = await readScreen(page)
        expectThat(
          id,
          empty.text.includes(T.empty) &&
            empty.buttons.includes(T.firstCta) &&
            empty.alerts.length === 0 &&
            empty.raw === EMPTY_STORE_RAW &&
            !broken.text.includes(T.empty) &&
            !broken.buttons.includes(T.firstCta) &&
            broken.alerts[0]?.includes(T.loadProblem) === true &&
            broken.raw === brokenRaw,
          `실제 0곡(${EMPTY_STORE_RAW}): '${T.empty}' ${empty.text.includes(T.empty)}·CTA ${empty.buttons.includes(T.firstCta)}·안내 ${empty.alerts.length}개 / ` +
            `손상(깨진 JSON): '${T.empty}' ${broken.text.includes(T.empty)}·CTA ${broken.buttons.includes(T.firstCta)}·안내 ${short(broken.alerts[0], 30)}, 원문 ===${broken.raw === brokenRaw}`,
        )
        await page.close()
      } finally {
        await context.close().catch(() => {})
      }
    },
    '연 뒤 손상 주입',
  )
}

// ───────────────────────── P08 이동·접근성 ─────────────────────────

async function scenarioP08(origin) {
  const id = 'P08'

  // 1. 검색·필터 중 뷰어·폼 왕복 → 유지
  monitor.phase = 'P08-roundtrip'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: QA_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        await typeQuery(page, '별')
        await button(page, T.favoritesOnly).click()
        await sleep(150)
        let s = await readScreen(page)
        const filtered = cardIds(s)
        await openCard(page, 'C')
        await backToList(page)
        s = await readScreen(page)
        const viaHeader = s.search.value === '별' && s.favoritesOnly === 'true' && sameArray(cardIds(s), filtered) && s.active.songId === 'C'
        const headerNote = `검색어 ${fmt(s.search.value)}·토글 ${s.favoritesOnly}·카드 ${fmt(cardIds(s))}·포커스 ${describeActive(s.active)}`
        await openCard(page, 'A')
        await browserBack(page)
        await waitList(page)
        s = await readScreen(page)
        const viaBrowser = s.search.value === '별' && s.favoritesOnly === 'true' && sameArray(cardIds(s), filtered)
        const browserNote = `검색어 ${fmt(s.search.value)}·토글 ${s.favoritesOnly}·카드 ${fmt(cardIds(s))}`
        await openNewFromList(page)
        await button(page, T.cancel).click()
        await waitList(page)
        s = await readScreen(page)
        const viaForm = s.search.value === '별' && s.favoritesOnly === 'true' && sameArray(cardIds(s), filtered)
        expectThat(
          id,
          sameArray(filtered, ['C', 'A']) && viaHeader && viaBrowser && viaForm,
          `'별' + 즐겨찾기만 보기 ${fmt(filtered)} → 뷰어 → 헤더 복귀: ${headerNote} / 뷰어 → 브라우저 뒤로: ${browserNote} / ` +
            `'${T.addSong}' → '${T.cancel}': 검색어 ${fmt(s.search.value)}·토글 ${s.favoritesOnly}·카드 ${fmt(cardIds(s))}`,
        )
      }),
    '검색·필터 유지',
  )

  // 2. 직접 연 신규·수정·뷰어 주소에서 취소·복귀, 없는 ID
  monitor.phase = 'P08-direct'
  await guard(
    id,
    async () => {
      const context = await openContext(origin, { songsRaw: QA_RAW })
      try {
        const cases = [
          { open: '#/new', ready: (p) => waitForm(p, T.newHeading), act: (p) => button(p, T.cancel).click(), done: (p) => waitList(p), expectHash: '#/', label: "직접 연 #/new → '취소'" },
          { open: editHash('A'), ready: (p) => waitForm(p, T.editHeading), act: (p) => button(p, T.cancel).click(), done: (p) => waitViewer(p, 'A'), expectHash: songHash('A'), label: "직접 연 #/edit/A → '취소'" },
          { open: songHash('A'), ready: (p) => waitViewer(p, 'A'), act: (p) => backToList(p), done: (p) => waitList(p), expectHash: '#/', label: "직접 연 #/song/A → '목록으로 돌아가기'" },
        ]
        for (const c of cases) {
          const page = await context.newPage()
          await page.goto(`${origin}/${c.open}`)
          await c.ready(page)
          const before = await readScreen(page)
          await c.act(page)
          await c.done(page)
          const s = await readScreen(page)
          expectThat(
            id,
            s.hash === c.expectHash && s.length === before.length && s.showModal === 0,
            `${c.label} → 주소 ${s.hash}(기대 ${c.expectHash}), history.length ${before.length} → ${s.length}, 화면 ${describeDestination(s)}`,
          )
          await page.close()
        }
        // 없는 ID
        const page = await context.newPage()
        await page.goto(`${origin}/#/song/x`)
        await waitFor(page, (t) => document.body.innerText.includes(t), T.notFound)
        let s = await readScreen(page)
        const backButtons = s.buttons.filter((b) => b === T.back).length
        const noActions = ![T.favorite, T.edit, T.delete].some((b) => s.buttons.includes(b))
        await page.locator('main').getByRole('button', { name: T.back, exact: true }).click()
        await waitList(page)
        const out1 = await readScreen(page)
        expectThat(
          id,
          s.text.includes(T.notFound) && backButtons === 2 && noActions && s.viewer === null && out1.hash === '#/' && out1.cards.length === 4,
          `#/song/x → '${T.notFound}', '${T.back}' ${backButtons}개(헤더·본문), 즐겨찾기·수정·삭제 없음=${noActions} → 본문 버튼 → 목록(주소 ${out1.hash}, 카드 ${out1.cards.length}개)`,
        )
        await page.close()
        const page2 = await context.newPage()
        await page2.goto(`${origin}/#/edit/x`)
        await waitFor(page2, (t) => document.body.innerText.includes(t), T.notFound)
        s = await readScreen(page2)
        const formLess = !s.form && s.inputs === 0 && !s.buttons.includes(T.save)
        await shot(page2, 'P08-1-edit-missing-id.png')
        await button(page2, T.back).click()
        await waitList(page2)
        const out2 = await readScreen(page2)
        expectThat(
          id,
          s.text.includes(T.notFound) && formLess && s.buttons.includes(T.back) && out2.hash === '#/' && out2.cards.length === 4 && songTouches(out2).length === 0,
          `#/edit/x → '${T.notFound}', 폼·입력·저장 없음=${formLess}, 버튼 ${fmt(s.buttons)} → '${T.back}' → 목록(주소 ${out2.hash}, 카드 ${out2.cards.length}개), ${describeWrites(out2)}`,
        )
        await page2.close()
      } finally {
        await context.close().catch(() => {})
      }
    },
    '직접 주소·없는 ID',
  )

  // 3. 320x568 배치
  monitor.phase = 'P08-320'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: LAYOUT_RAW, viewport: { width: 320, height: 568 } }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        const searchbox = page.getByRole('searchbox', { name: T.search })
        const top0 = await hitTest(searchbox)
        await page.evaluate(() => window.scrollTo(0, 700))
        await sleep(200)
        const scrolled = await page.evaluate(() => Math.round(window.scrollY))
        const top1 = await hitTest(searchbox)
        expectThat(
          id,
          inViewport(top0) && top0.hitSelf && scrolled > 0 && inViewport(top1) && top1.hitSelf && (await noHorizontalOverflow(page)),
          `320x568 목록: 검색 바 y ${top0.top}~${top0.bottom}(보임·눌림=${top0.hitSelf}) → ${scrolled}px 스크롤 → y ${top1.top}~${top1.bottom}(보임=${inViewport(top1)}, 눌림=${top1.hitSelf}, 눌리는 요소 ${top1.hit}), 가로 넘침 없음`,
        )
        await shot(page, 'P08-2-list-320-scrolled.png')
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
        await sleep(200)
        const lastId = cardIds(await readScreen(page)).at(-1)
        const lastCard = page.locator(cardSelector(lastId))
        const lastBox = await hitTest(lastCard)
        const lastStar = await hitTest(page.locator(cardSelector(lastId)).locator('xpath=..').getByRole('button'))
        const addBox = await hitTest(button(page, T.addSong))
        const overlap = !(addBox.bottom <= lastBox.top || addBox.top >= lastBox.bottom || addBox.right <= lastBox.left || addBox.left >= lastBox.right)
        expectThat(
          id,
          inViewport(lastBox) && lastStar.hitSelf && !overlap && inViewport(addBox),
          `끝까지 스크롤: 마지막 카드(${lastId}) y ${lastBox.top}~${lastBox.bottom}, 별 눌림=${lastStar.hitSelf}(눌리는 요소 ${lastStar.hit}), '${T.addSong}' y ${addBox.top}~${addBox.bottom}, 겹침 ${overlap}`,
        )
        await shot(page, 'P08-3-list-320-bottom.png')
        await page.evaluate(() => window.scrollTo(0, 0))
        await openNewFromList(page)
        const tj = await hitTest(field(page, 'tj'))
        const ky = await hitTest(field(page, 'ky'))
        const save = await hitTest(button(page, T.save))
        expectThat(
          id,
          Math.abs(tj.top - ky.top) <= 1 && tj.right <= ky.left && ky.right <= 320 && inViewport(save) && save.hitSelf && (await noHorizontalOverflow(page)),
          `320x568 폼: TJ y ${tj.top}·x ${tj.left}~${tj.right}, 금영 y ${ky.top}·x ${ky.left}~${ky.right}(같은 줄=${Math.abs(tj.top - ky.top) <= 1}), ` +
            `'${T.save}' ${save.left},${save.top} ${save.width}x${save.height}(화면 안·눌림=${save.hitSelf}), 가로 넘침 없음`,
        )
        await shot(page, 'P08-4-form-320.png')
        await button(page, T.cancel).click()
        await waitList(page)
        await openCard(page, 'D')
        const headerBoxes = []
        for (const name of [T.back, T.favorite, T.edit, T.delete]) headerBoxes.push({ name, ...(await hitTest(button(page, name))) })
        const lyricsBox = await hitTest(page.getByRole('main', { name: '가사' }))
        expectThat(
          id,
          headerBoxes.every((b) => inViewport(b) && b.hitSelf && b.width >= 44 && b.height >= 44) && lyricsBox.height > 300 && (await noHorizontalOverflow(page)),
          `320x568 뷰어 헤더 ${headerBoxes.map((b) => `${b.name} ${b.left}~${b.right} ${b.width}x${b.height}`).join(', ')}, 가사 영역 높이 ${lyricsBox.height}px`,
        )
        await shot(page, 'P08-5-viewer-320.png')
      }),
    '320x568',
  )

  // 4. 키보드만으로 카드·별·수정·삭제·목록 복귀
  monitor.phase = 'P08-keyboard'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: QA_RAW }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        // 카드 링크(B) → Enter → 뷰어
        let t = await tabTo(page, (a) => a.songId === 'B')
        await page.keyboard.press('Enter')
        await waitViewer(page, 'B')
        let a = await activeInfo(page)
        expectThat(id, t.ok && a.name === '가사', `Tab ${t.presses}회로 카드 B 링크 → Enter → 뷰어 #/song/B, 포커스 ${describeActive(a)}`)
        // 헤더 Tab 순서(가사에서 Shift+Tab)
        const order = []
        for (let i = 0; i < 4; i += 1) {
          await page.keyboard.press('Shift+Tab')
          order.push((await activeInfo(page)).name)
        }
        const forward = []
        for (let i = 0; i < 4; i += 1) {
          await page.keyboard.press('Tab')
          forward.push((await activeInfo(page)).name)
        }
        expectThat(
          id,
          sameArray(order, [T.delete, T.edit, T.favorite, T.back]) && sameArray(forward, [T.favorite, T.edit, T.delete, '가사']),
          `뷰어 Tab 순서: 가사에서 Shift+Tab ${fmt(order)}, 다시 Tab ${fmt(forward)}`,
        )
        // 별(Enter)
        t = await tabTo(page, (x) => x.name === T.favorite, { shift: true })
        await resetCounters(page)
        await page.keyboard.press('Enter')
        await waitFor(page, () => document.querySelector('header button[aria-pressed="true"]') !== null)
        let s = await readScreen(page)
        expectThat(
          id,
          t.ok && headerPressed(s) === 'true' && findSong(s.raw, 'B')?.isFavorite === true && okSets(s).length === 1,
          `키보드 '${T.favorite}' Enter → aria-pressed ${headerPressed(s)}, 저장값 isFavorite ${findSong(s.raw, 'B')?.isFavorite}`,
        )
        // 수정(Enter) → 폼 → '취소'(Enter) → 뷰어
        t = await tabTo(page, (x) => x.name === T.edit)
        await page.keyboard.press('Enter')
        await waitForm(page, T.editHeading)
        a = await activeInfo(page)
        const formFocus = describeActive(a)
        const toCancel = await tabTo(page, (x) => x.name === T.cancel, { shift: true })
        await page.keyboard.press('Enter')
        await waitViewer(page, 'B')
        s = await readScreen(page)
        expectThat(
          id,
          t.ok && toCancel.ok && s.hash === songHash('B') && s.showModal === 0,
          `키보드 '${T.edit}' Enter → 폼(포커스 ${formFocus}) → Shift+Tab ${toCancel.presses}회 '${T.cancel}' → Enter → 뷰어 ${s.hash}(변경 없음이라 묻지 않음)`,
        )
        // 목록 복귀(Enter) → 카드 포커스 복귀
        t = await tabTo(page, (x) => x.name === T.back, { shift: true })
        await page.keyboard.press('Enter')
        await waitList(page)
        a = await activeInfo(page)
        expectThat(id, t.ok && a.songId === 'B', `키보드 '${T.back}' Enter → 목록, 포커스 ${describeActive(a)}(방금 본 카드)`)
        // 다시 B(Enter) → 삭제: Enter → 대화상자(포커스 '취소') → Esc → Enter → Tab '삭제' → Enter
        await page.keyboard.press('Enter')
        await waitViewer(page, 'B')
        t = await tabTo(page, (x) => x.name === T.delete, { shift: true })
        await resetCounters(page)
        await page.keyboard.press('Enter')
        await waitDialog(page, T.deleteConfirm)
        const dialogFocus = await activeInfo(page)
        await page.keyboard.press('Escape')
        await waitNoDialog(page)
        const afterEsc = await activeInfo(page)
        await page.keyboard.press('Enter')
        await waitDialog(page, T.deleteConfirm)
        await page.keyboard.press('Tab')
        const onDelete = await activeInfo(page)
        await page.keyboard.press('Enter')
        await waitList(page)
        s = await readScreen(page)
        expectThat(
          id,
          t.ok && dialogFocus.name === T.cancel && afterEsc.name === T.delete && onDelete.name === T.deleteOk && findSong(s.raw, 'B') === null && okSets(s).length === 1 && !cardIds(s).includes('B'),
          `키보드 '${T.delete}' Enter → 대화상자 포커스 ${describeActive(dialogFocus)} → Esc → 포커스 ${describeActive(afterEsc)} → Enter → Tab ${describeActive(onDelete)} → Enter → 목록, B 삭제(${describeWrites(s)})`,
        )
        // 목록 카드 별(Space)
        t = await tabTo(page, (x) => x.name === starName(qaTitle('C')))
        await resetCounters(page)
        await page.keyboard.press('Space')
        await waitFor(page, () => document.querySelector('a[data-song-id="C"]')?.parentElement?.querySelector('button[aria-pressed="false"]') != null)
        s = await readScreen(page)
        expectThat(
          id,
          t.ok && pressedOf(s, 'C') === 'false' && findSong(s.raw, 'C')?.isFavorite === false && isListHash(s.hash) && s.viewer === null && okSets(s).length === 1,
          `키보드 Tab ${t.presses}회 '${starName(qaTitle('C'))}' → Space → aria-pressed ${pressedOf(s, 'C')}, 저장값 ${findSong(s.raw, 'C')?.isFavorite}, 주소 "${s.hash}" 그대로, 뷰어 열림 ${s.viewer !== null}`,
        )
        await shot(page, 'P08-6-keyboard-list.png')
      }),
    '키보드',
  )

  // 5. 화면을 바꾸는 버튼을 빠르게 두 번 누름(더블클릭·더블 탭): 두 번째 입력이 바뀐 화면의 같은 자리에 의도하지 않은 동작을 일으키지 않음
  monitor.phase = 'P08-double'
  for (const kind of ['dblclick', 'tap']) {
    const how = kind === 'dblclick' ? '더블클릭' : '빠른 두 번 탭'
    await guard(
      id,
      () =>
        withPage(origin, { songsRaw: QA_RAW }, async (page) => {
          await page.goto(`${origin}/`)
          await waitList(page)

          // 뷰어 '곡 수정' → 수정 폼이 열린 채로 있어야 한다(두 번째 입력이 폼 '저장'을 누르면 변경 없이 저장된다)
          await openCard(page, 'A')
          let before = await readScreen(page)
          const editRect = await rectOf(button(page, T.edit))
          await resetCounters(page)
          await doubleActivate(page, button(page, T.edit), kind)
          await settleClicks(page)
          let s = await readScreen(page)
          const saveRect = s.form ? await rectOf(button(page, T.save)) : null
          const a0 = findSong(before.raw, 'A')
          const a1 = findSong(s.raw, 'A')
          expectThat(
            id,
            s.hash === editHash('A') && s.form && songTouches(s).length === 0 && s.raw === before.raw && s.openDialogs === 0,
            `뷰어 '${T.edit}' ${how} → 화면 ${describeDestination(s)}(기대: 수정 폼 ${editHash('A')}), ${describeWrites(s)}, 원문 그대로=${s.raw === before.raw}` +
              `${a1 && a0 && a1.updatedAt !== a0.updatedAt ? `(A.updatedAt ${a0.updatedAt} → ${a1.updatedAt}, 내용 변경 없이 저장)` : ''}, ` +
              `click 순서 ${describeClicks(s)} (뷰어 '${T.edit}' ${rectText(editRect)}${saveRect ? `, 폼 '${T.save}' ${rectText(saveRect)}` : `, 폼 '${T.save}' x 310~382·y 4~52(P02 측정)`})`,
          )
          if (!s.form) await shot(page, `P08-8-double-${kind}-edit-button.png`)

          // 변경 없는 수정 폼 '취소' → 원래 뷰어에 머물러야 한다(두 번째 입력이 뷰어 '목록으로 돌아가기'를 누르지 않음)
          if (!s.form) {
            await page.goto(`${origin}/`)
            await waitList(page)
            await openCard(page, 'A')
            await openEditFromViewer(page)
          }
          const cancelRect = await rectOf(button(page, T.cancel))
          await resetCounters(page)
          await doubleActivate(page, button(page, T.cancel), kind)
          await settleClicks(page)
          s = await readScreen(page)
          const backRect = s.viewer ? await rectOf(page.locator('header').getByRole('button', { name: T.back, exact: true })) : null
          expectThat(
            id,
            s.hash === songHash('A') && s.viewer !== null && !s.form && s.openDialogs === 0 && songTouches(s).length === 0,
            `변경 없는 수정 폼 '${T.cancel}' ${how} → 화면 ${describeDestination(s)}(기대: 뷰어 ${songHash('A')}), click 순서 ${describeClicks(s)} ` +
              `(폼 '${T.cancel}' ${rectText(cancelRect)}${backRect ? `, 뷰어 '${T.back}' ${rectText(backRect)}` : ''})`,
          )
          if (s.viewer === null) {
            await shot(page, `P08-9-double-${kind}-cancel-button.png`)
            await page.goto(`${origin}/`)
            await waitList(page)
            await openCard(page, 'A')
          }

          // 삭제 대화상자 '삭제' → 그 곡만 지우고 목록(두 번째 입력이 목록의 카드·별을 누르지 않음)
          before = await readScreen(page)
          await button(page, T.delete).click()
          await waitDialog(page, T.deleteConfirm)
          const okRect = await rectOf(dialogButton(page, T.deleteOk))
          await resetCounters(page)
          await doubleActivate(page, dialogButton(page, T.deleteOk), kind)
          await settleClicks(page)
          s = await readScreen(page)
          const remaining = songsOf(before.raw).filter((x) => x.id !== 'A')
          const starsKept = remaining.every((x) => findSong(s.raw, x.id)?.isFavorite === x.isFavorite)
          expectThat(
            id,
            isListHash(s.hash) &&
              s.viewer === null &&
              !s.form &&
              findSong(s.raw, 'A') === null &&
              sameArray(idsOf(s.raw), remaining.map((x) => x.id)) &&
              starsKept &&
              okSets(s).length === 1,
            `삭제 대화상자 '${T.deleteOk}' ${how} → 화면 ${describeDestination(s)}(기대: 목록), 저장값 ID ${fmt(idsOf(s.raw))}, 다른 곡 별 그대로=${starsKept}, ${describeWrites(s)}, ` +
              `click 순서 ${describeClicks(s)} (대화상자 '${T.deleteOk}' ${rectText(okRect)})`,
          )
          if (!isListHash(s.hash) || okSets(s).length !== 1) await shot(page, `P08-10-double-${kind}-delete-ok.png`)
          if (!isListHash(s.hash)) {
            await page.goto(`${origin}/`)
            await waitList(page)
          }

          // 이탈 대화상자 '나가기'(목록에서 연 신규 폼) → 목록(두 번째 입력이 목록의 카드·별을 누르지 않음)
          before = await readScreen(page)
          await openNewFromList(page)
          await fillForm(page, { title: '나가기 두 번', lyrics: '나가기 두 번 가사' })
          await button(page, T.cancel).click()
          await waitDialog(page, T.leaveConfirm)
          const leaveRect = await rectOf(dialogButton(page, T.leave))
          await resetCounters(page)
          await doubleActivate(page, dialogButton(page, T.leave), kind)
          await settleClicks(page)
          s = await readScreen(page)
          expectThat(
            id,
            isListHash(s.hash) && s.viewer === null && !s.form && s.raw === before.raw && songTouches(s).length === 0,
            `이탈 대화상자 '${T.leave}' ${how} → 화면 ${describeDestination(s)}(기대: 목록), 저장 원문 그대로=${s.raw === before.raw}, ${describeWrites(s)}, ` +
              `click 순서 ${describeClicks(s)} (대화상자 '${T.leave}' ${rectText(leaveRect)})`,
          )
          if (!isListHash(s.hash)) await shot(page, `P08-11-double-${kind}-leave-ok.png`)
        }),
      `${how}`,
    )
  }

  // 6. 높이를 줄인 화면(가상 키보드 근사)에서 저장 버튼
  monitor.phase = 'P08-short'
  await guard(
    id,
    () =>
      withPage(origin, { songsRaw: QA_RAW, viewport: { width: 390, height: 400 } }, async (page) => {
        await page.goto(`${origin}/`)
        await waitList(page)
        await openNewFromList(page)
        const lyrics = Array.from({ length: 40 }, (_, i) => `${i + 1}번째 줄 낮은 화면`).join('\n')
        await fillForm(page, { title: '낮은 화면 저장', lyrics })
        await field(page, 'lyrics').focus()
        await page.keyboard.press('Control+End')
        await sleep(200)
        const scrolled = await page.evaluate(() => Math.round(window.scrollY))
        const save = await hitTest(button(page, T.save))
        await shot(page, 'P08-7-form-390x400.png')
        await button(page, T.save).click()
        await waitFor(page, () => location.hash.startsWith('#/song/'))
        const s = await readScreen(page)
        expectThat(
          id,
          scrolled > 0 && inViewport(save) && save.hitSelf && songsOf(s.raw).some((x) => x.title === '낮은 화면 저장' && x.lyrics === lyrics),
          `(근사: 화면 키보드 대신 뷰포트 390x400) 가사 끝으로 이동(${scrolled}px 스크롤) → '${T.save}' y ${save.top}~${save.bottom}(화면 안=${inViewport(save)}, 눌림=${save.hitSelf}) → 눌러 저장, 뷰어 ${s.hash}`,
        )
      }),
    '낮은 화면',
  )
}

// ───────────────────────── P09 오프라인 회귀 ─────────────────────────

/** navigator.serviceWorker.ready를 기다리고, 현재 페이지가 제어되는지 확인한다 */
async function waitForServiceWorker(page, timeoutMs = 20_000) {
  const sw = await page.evaluate(async (timeoutMs) => {
    if (!('serviceWorker' in navigator)) return { ready: false, state: '지원 안 함' }
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs))])
    if (!reg) return { ready: false, state: '없음' }
    const worker = reg.active
    if (worker && worker.state !== 'activated') {
      await Promise.race([
        new Promise((resolve) => worker.addEventListener('statechange', () => worker.state === 'activated' && resolve())),
        new Promise((resolve) => setTimeout(resolve, timeoutMs)),
      ])
    }
    return { ready: true, state: worker?.state ?? '없음' }
  }, timeoutMs)
  const controlled = await page
    .waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 5000 })
    .then(() => true, () => false)
  return { ...sw, controlled }
}

async function scenarioP09(server) {
  const id = 'P09'
  const origin = server.origin
  monitor.phase = 'P09-online'
  const context = await openContext(origin, {})
  let offlineStarted = false
  try {
    const page = await context.newPage()
    await page.goto(`${origin}/`)
    await waitList(page)
    let sw = await waitForServiceWorker(page)
    const controlledFirst = sw.controlled
    if (!sw.controlled) {
      await page.reload()
      await waitList(page)
      sw = await waitForServiceWorker(page)
    }
    if (
      !expectThat(
        id,
        sw.state === 'activated' && sw.controlled,
        `온라인 첫 방문(${origin}) → 서비스 워커 ${sw.state}, ${controlledFirst ? '첫 방문에서 바로 제어됨' : `첫 방문 제어 없음 → 온라인 새로고침 1회 후 제어=${sw.controlled}`}`,
      )
    ) {
      return
    }

    // 오프라인 전환 + 서버 종료(교차 확인)
    await context.setOffline(true)
    const stopped = await server.stop()
    monitor.phase = 'P09-probe'
    const probe = await page.evaluate(async () => {
      try {
        const res = await fetch(`/__phase2-offline-probe?${Date.now()}`, { cache: 'no-store' })
        return `응답 ${res.status}`
      } catch (err) {
        return `실패(${err.name})`
      }
    })
    const onLine = await page.evaluate(() => navigator.onLine)
    expectThat(
      id,
      !stopped.portOpen && !onLine && probe.startsWith('실패'),
      `오프라인 전환(context.setOffline) + 정적 서버 종료(포트 열림=${stopped.portOpen}): navigator.onLine=${onLine}, 캐시에 없는 주소 fetch → ${probe}`,
    )
    monitor.phase = 'P09-offline'
    offlineStarted = true
    let res = await page.reload()
    await waitList(page)
    let s = await readScreen(page)
    expectThat(id, res?.fromServiceWorker() === true && s.cards.length === 2, `[오프라인] 새로고침 → 서비스 워커 응답=${res?.fromServiceWorker()}, 카드 ${fmt(cardIds(s))}`)

    // 신규 저장 → 새로고침
    await openNewFromList(page)
    await fillForm(page, { title: OFFLINE_SONG.title, tj: OFFLINE_SONG.tj, lyrics: OFFLINE_SONG.lyrics })
    await resetCounters(page)
    await button(page, T.save).click()
    await waitFor(page, () => location.hash.startsWith('#/song/') && document.querySelector('main[aria-label="가사"]') !== null)
    s = await readScreen(page)
    const song = songsOf(s.raw).find((x) => x.title === OFFLINE_SONG.title) ?? null
    expectThat(
      id,
      song !== null && song.lyrics === OFFLINE_SONG.lyrics && song.tjNumber === OFFLINE_SONG.tj && s.hash === songHash(song.id) && s.viewer?.text === OFFLINE_SONG.lyrics && okSets(s).length === 1,
      `[오프라인] '${T.addSong}' → 저장 → 뷰어 ${s.hash}, 저장값 ${song ? '있음(원문 일치)' : '없음'}, ${describeWrites(s)}`,
    )
    if (!song) return
    await shot(page, 'P09-1-offline-new-saved.png')
    res = await page.reload()
    await waitViewer(page, song.id)
    s = await readScreen(page)
    expectThat(
      id,
      res?.fromServiceWorker() === true && s.viewer?.text === OFFLINE_SONG.lyrics && findSong(s.raw, song.id) !== null,
      `[오프라인] 새로고침 → 서비스 워커 응답=${res?.fromServiceWorker()}, 같은 뷰어 "${s.headerH1}", 가사 원문 일치=${s.viewer?.text === OFFLINE_SONG.lyrics}`,
    )

    // 수정 → 새로고침
    await openEditFromViewer(page)
    await fillForm(page, { title: OFFLINE_EDIT.title, lyrics: OFFLINE_EDIT.lyrics })
    await resetCounters(page)
    await button(page, T.save).click()
    await waitFor(page, (hash) => location.hash === hash && document.querySelector('main[aria-label="가사"]') !== null, songHash(song.id))
    await sleep(150)
    s = await readScreen(page)
    let saved = findSong(s.raw, song.id)
    expectThat(
      id,
      saved?.title === OFFLINE_EDIT.title && saved.lyrics === OFFLINE_EDIT.lyrics && saved.createdAt === song.createdAt && s.headerH1 === OFFLINE_EDIT.title && okSets(s).length === 1,
      `[오프라인] '${T.edit}' → 저장 → 뷰어 "${s.headerH1}", 저장값 제목 ${fmt(saved?.title)}·가사 일치=${saved?.lyrics === OFFLINE_EDIT.lyrics}·같은 ID·createdAt`,
    )
    res = await page.reload()
    await waitViewer(page, song.id)
    s = await readScreen(page)
    expectThat(
      id,
      res?.fromServiceWorker() === true && s.headerH1 === OFFLINE_EDIT.title && s.viewer?.text === OFFLINE_EDIT.lyrics,
      `[오프라인] 새로고침 → 서비스 워커 응답=${res?.fromServiceWorker()}, 수정 내용 유지 "${s.headerH1}"`,
    )

    // 별 → 새로고침
    await resetCounters(page)
    await button(page, T.favorite).click()
    await waitFor(page, () => document.querySelector('header button[aria-pressed="true"]') !== null)
    s = await readScreen(page)
    saved = findSong(s.raw, song.id)
    const starredOk = saved?.isFavorite === true && okSets(s).length === 1
    res = await page.reload()
    await waitViewer(page, song.id)
    s = await readScreen(page)
    expectThat(
      id,
      starredOk && headerPressed(s) === 'true' && findSong(s.raw, song.id)?.isFavorite === true,
      `[오프라인] '${T.favorite}' → 저장값 isFavorite ${saved?.isFavorite} → 새로고침 → aria-pressed ${headerPressed(s)}(서비스 워커 응답=${res?.fromServiceWorker()})`,
    )

    // 검색
    await backToList(page)
    await typeQuery(page, '오프라인 수정')
    s = await readScreen(page)
    const found = sameArray(cardIds(s), [song.id])
    await button(page, T.clearSearch).click()
    await sleep(150)
    const cleared = await readScreen(page)
    expectThat(
      id,
      found && cleared.cards.length === 3 && songTouches(s).length === 0,
      `[오프라인] 검색 '오프라인 수정' → ${fmt(cardIds(s))}(그 곡만) → X → 카드 ${cleared.cards.length}개`,
    )

    // 삭제 → 새로고침
    await openCard(page, song.id)
    await resetCounters(page)
    await button(page, T.delete).click()
    await waitDialog(page, T.deleteConfirm)
    await dialogButton(page, T.deleteOk).click()
    await waitList(page)
    s = await readScreen(page)
    const deletedOk = findSong(s.raw, song.id) === null && !cardIds(s).includes(song.id) && okSets(s).length === 1
    res = await page.reload()
    await waitList(page)
    s = await readScreen(page)
    expectThat(
      id,
      deletedOk && res?.fromServiceWorker() === true && !cardIds(s).includes(song.id) && sameArray(cardIds(s), SAMPLES.map((x) => x.id)),
      `[오프라인] '${T.delete}' → 확인 → 목록에서 사라짐 → 새로고침(서비스 워커 응답=${res?.fromServiceWorker()}) → 카드 ${fmt(cardIds(s))}, 저장값에 없음=${findSong(s.raw, song.id) === null}`,
    )
    await shot(page, 'P09-2-offline-after-delete.png')

    // 오프라인 구간 요청 집계
    const offline = monitor.requests.filter((r) => r.phase === 'P09-offline')
    const failed = monitor.failedRequests.filter((r) => r.phase === 'P09-offline')
    expectThat(
      id,
      offline.length > 0 && failed.length === 0 && offline.every((r) => !isExternal(r.url)),
      `[오프라인] 구간 요청 ${offline.length}건(서비스 워커가 보낸 요청 ${offline.filter((r) => r.fromServiceWorker).length}건), 실패 ${failed.length}건` +
        `${failed.length ? `: ${failed.slice(0, 3).map((r) => `${r.url} ${r.error}`).join(', ')}` : ''}, 외부 ${offline.filter((r) => isExternal(r.url)).length}건`,
    )
    info(id, 'A/B 업데이트(열람 중 새 버전 대기·탭을 모두 닫은 뒤 오프라인 재실행)는 npm run verify:update(U1·U2)가 확인한다. 이 스크립트는 다시 확인하지 않는다')
  } finally {
    if (!offlineStarted) info(id, '오프라인 구간에 들어가지 못함')
    monitor.phase = 'P09-done'
    await context.close().catch(() => {})
  }
}

// ───────────────────────── 실행 ─────────────────────────

function printSummary() {
  console.log('\n══════════ Phase 2 브라우저 검증 결과 ══════════')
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

function tallyMonitor() {
  const external = monitor.requests.filter((r) => isExternal(r.url))
  expectThat(
    'N',
    monitor.requests.length > 0 && external.length === 0,
    `요청 ${monitor.requests.length}건(서비스 워커가 보낸 요청 ${monitor.requests.filter((r) => r.fromServiceWorker).length}건 포함) 중 외부 origin ${external.length}건` +
      `${external.length ? `: ${external.slice(0, 5).map((r) => r.url).join(', ')}` : ''}`,
  )
  // 오프라인 확인용 probe가 남긴 메시지는 의도한 것이라 집계하지 않는다
  const probe = (e) => e.phase === 'P09-probe'
  // 의도한 주입 구간: 쓰기 실패 스위치가 켜진 동안(P06 등)과 손상 원문을 다루는 P07
  const injected = (e) => e.injecting || e.phase.startsWith('P07')
  const consoleErrors = monitor.console.filter((e) => e.type === 'error' && !probe(e) && !injected(e))
  const injectedConsole = monitor.console.filter((e) => e.type === 'error' && !probe(e) && injected(e))
  // 잡히지 않은 예외는 주입 구간이라도 실패로 센다(앱은 쓰기 예외·손상을 화면 안내로 바꿔야 한다)
  const pageErrors = monitor.pageErrors.filter((e) => !probe(e))
  const errors = [
    ...consoleErrors.map((e) => `[${e.phase}] console: ${e.text}`),
    ...pageErrors.map((e) => `[${e.phase}${injected(e) ? ', 주입 구간' : ''}] pageerror: ${e.text}`),
  ]
  expectThat(
    'N',
    errors.length === 0,
    `콘솔 에러 ${consoleErrors.length}건(주입 구간 제외), 페이지 예외(잡히지 않은 예외) ${pageErrors.length}건(주입 구간 포함)` +
      `${errors.length ? `: ${errors.slice(0, 5).join(' | ')}` : ''}`,
  )
  info(
    'N',
    `의도한 주입 구간(쓰기 실패 스위치·손상 원문)의 콘솔 에러 ${injectedConsole.length}건(집계 제외)` +
      `${injectedConsole.length ? `: ${injectedConsole.slice(0, 3).map((e) => `[${e.phase}] ${e.text}`).join(' | ')}` : ''}`,
  )
  const appDialogs = monitor.dialogs.filter((d) => d.type !== 'beforeunload')
  const unloads = monitor.dialogs.filter((d) => d.type === 'beforeunload')
  const unloadPhases = {}
  for (const d of unloads) unloadPhases[d.phase] = (unloadPhases[d.phase] ?? 0) + 1
  expectThat(
    'N',
    appDialogs.length === 0,
    `브라우저 대화상자: alert·confirm·prompt ${appDialogs.length}건${appDialogs.length ? `(${appDialogs.slice(0, 3).map((d) => `[${d.phase}] ${d.type} ${short(d.message, 30)}`).join(', ')})` : ''}, ` +
      `beforeunload ${unloads.length}건(단계별 ${fmt(unloadPhases)}: 변경 중인 폼에서 새로고침·문서 이동을 했을 때의 브라우저 기본 확인)`,
  )
  const warnings = monitor.console.filter((e) => e.type === 'warning' && !probe(e))
  info('N', `콘솔 경고 ${warnings.length}건${warnings.length ? `: ${warnings.slice(0, 3).map((e) => e.text).join(' | ')}` : ''}, 오프라인 probe 메시지 ${monitor.console.filter(probe).length}건(집계 제외)`)
}

async function main() {
  const startedAt = new Date()
  const unknown = (ONLY ?? []).filter((x) => !ALL_SCENARIOS.includes(x))
  if (unknown.length > 0) {
    console.error(`알 수 없는 항목: ${unknown.join(', ')} (가능: ${ALL_SCENARIOS.join(', ')})`)
    process.exitCode = 2
    return
  }
  const run = (name) => ONLY === null || ONLY.includes(name)
  mkdirSync(SHOTS_DIR, { recursive: true })
  // 이전 실행의 스크린샷(이 스크립트가 만든 이름 형식)만 지운다
  for (const name of readdirSync(SHOTS_DIR)) {
    if (/^P0\d-\d+-[\w-]+\.png$/.test(name)) rmSync(path.join(SHOTS_DIR, name))
  }
  console.log(`노래방 가사 PWA Phase 2 브라우저 검증 — 저장소 ${ROOT}`)
  console.log(`스크린샷 ${SHOTS_DIR}${ONLY ? `, 실행 항목 ${ONLY.join(', ')}` : ''}`)

  let playwright
  try {
    playwright = loadPlaywright()
  } catch (err) {
    console.error(err.message)
    process.exitCode = 1
    return
  }
  TMP_ROOT = mkdtempSync(path.join(os.tmpdir(), 'karaoke-verify-phase2-'))

  try {
    console.log('\n▶ 운영 빌드(임시 디렉터리)·정적 서버')
    const distDir = path.join(TMP_ROOT, 'dist')
    let mainServer = null
    await guard('B', async () => {
      const built = await withTempDirInside(path.join(TMP_ROOT, 'build-tmp'), () => buildApp(distDir))
      expectThat(
        'B',
        built.files.includes('index.html') && built.files.includes('sw.js') && built.precacheEntries > 0,
        `Vite JS API 빌드 ${secs(built.ms)} → ${distDir}: 파일 ${built.files.length}개, precache 항목 ${built.precacheEntries}개, assets JS ${fmt(built.js)}`,
      )
      mainServer = await startStaticServer('main', distDir)
      monitor.origins.add(mainServer.origin)
      expectThat('B', await isPortOpen(mainServer.port), `정적 서버 ${mainServer.origin}(Node http, 제공 루트 = 임시 빌드)`)
    })
    if (!mainServer) {
      for (const name of [...ALL_SCENARIOS, 'N']) blocked(name, '빌드·서버가 준비되지 않아 실행하지 못함')
    } else {
      browser = await playwright.chromium.launch({ handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false })
      info('B', `헤드리스 Chromium ${browser.version()}, 컨텍스트마다 390x844 모바일·터치·deviceScaleFactor 1(P08 일부는 320x568·390x400)`)
      const scenarios = {
        P01: () => scenarioP01(mainServer.origin),
        P02: () => scenarioP02(mainServer.origin),
        P03: () => scenarioP03(mainServer.origin),
        P04: () => scenarioP04(mainServer.origin),
        P05: () => scenarioP05(mainServer.origin),
        P06: () => scenarioP06(mainServer.origin),
        P07: () => scenarioP07(mainServer.origin),
        P08: () => scenarioP08(mainServer.origin),
        P09: async () => {
          // 오프라인 교차 확인용으로 따로 띄웠다가 중간에 끄는 서버(같은 빌드)
          const offlineServer = await startStaticServer('offline', distDir)
          monitor.origins.add(offlineServer.origin)
          await scenarioP09(offlineServer)
        },
      }
      for (const name of ALL_SCENARIOS) {
        if (!run(name)) {
          blocked(name, `--only 옵션으로 건너뜀`)
          continue
        }
        console.log(`\n▶ ${name}. ${checks.get(name).name}`)
        const started = Date.now()
        await guard(name, scenarios[name])
        info(name, `소요 ${secs(Date.now() - started)}`)
      }
      console.log('\n▶ 집계')
      tallyMonitor()
    }

    blocked('R', '이 환경에는 Android·iOS 실기기와 홈 화면 설치본이 없어 미검증(QA 판정표 4절의 최종 배포 전 이월 항목)')
    info(
      'R',
      '재현 절차: HTTPS 배포본을 홈 화면에 설치 → 기존 곡 1개를 둔 상태에서 ① 새 곡 저장 직후 홈 화면 전환 → 복귀 ② 정상 종료 → 재실행 ' +
        '③ 앱 전환기에서 종료 → 재실행(가능하면 OS 강제 중지도 따로) 각각에서 기존 곡·신규 곡·수정 내용 보존을 기록한다. ' +
        '기기·OS·브라우저 버전, 탭/설치본, 종료 방식·경과 시간을 함께 적는다.',
    )
  } finally {
    for (const context of [...openContexts]) await context.close().catch(() => {})
    if (browser) await browser.close().catch(() => {})
    const stops = await Promise.all(servers.map(async (s) => ({ s, r: await s.stop() })))
    for (const { s, r } of stops) expectThat('C', !r.portOpen, `${s.label} 서버(${s.origin}) 종료: 포트 열림=${r.portOpen}`)
    expectThat('C', openContexts.size === 0 && (browser === null || !browser.isConnected()), `열린 브라우저 컨텍스트 ${openContexts.size}개, 브라우저 연결=${browser?.isConnected() ?? false}`)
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
      only: ONLY,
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
