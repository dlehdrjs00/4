/**
 * 앱 아이콘(PNG) 생성 스크립트
 *
 * 추가 패키지 없이 node 내장 zlib로 PNG를 직접 인코딩한다.
 * 도형은 거리 함수(SDF)로 픽셀마다 계산하고, 경계 1px 구간을 선형 보간해 간단히 안티앨리어싱한다.
 * 모티프는 앱 UI에서 쓰는 lucide `mic` 아이콘(24단위 격자)과 같은 형태의 마이크다.
 *
 * 실행: npm run icons → public/icons/ 아래 파일을 다시 만든다(생성물은 저장소에 포함한다).
 */
import { deflateSync } from 'node:zlib'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT_DIR = join(ROOT, 'public', 'icons')

/** 배경색(앱 배경·manifest와 같은 값) */
const BG = [0x0f, 0x0f, 0x12]
/** 강조색 */
const ACCENT = [0xff, 0x4d, 0x8d]

/** 마이크 격자 1단위가 캔버스 한 변에서 차지하는 비율(배율 1 기준, 마이크 높이 22단위 ≈ 57%) */
const UNIT = 0.026
/** 둥근 배경의 모서리 반지름(캔버스 한 변 대비) */
const CORNER = 0.2237

/**
 * 생성할 아이콘 목록
 * - background 'rounded': 모서리를 둥글게 깎고 바깥은 투명(RGBA). 일반 아이콘·파비콘용
 * - background 'full': 캔버스 전체를 배경색으로 채움(RGB, 알파 없음). maskable·iOS용
 * - scale: 마이크 모티프 배율
 */
const ICONS = [
  { file: 'icon-192.png', size: 192, background: 'rounded', scale: 1 },
  { file: 'icon-512.png', size: 512, background: 'rounded', scale: 1 },
  // 런처가 가장자리를 잘라내므로 안전 영역(중심에서 반지름 40%) 안쪽에 여유 있게 둔다
  { file: 'icon-512-maskable.png', size: 512, background: 'full', scale: 0.82 },
  // iOS가 직접 모서리를 둥글게 깎으므로 꽉 채운 불투명 이미지로 만든다
  { file: 'apple-touch-icon.png', size: 180, background: 'full', scale: 1 },
  // 브라우저 탭의 작은 크기에서도 알아보도록 모티프를 키운다
  { file: 'favicon-32.png', size: 32, background: 'rounded', scale: 1.25 },
]

// ───────────────────────── 도형 거리 함수 ─────────────────────────

/** 점 p에서 선분 ab까지의 거리 */
function distToSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax
  const aby = by - ay
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / (abx * abx + aby * aby)))
  return Math.hypot(px - (ax + abx * t), py - (ay + aby * t))
}

/** 점 p에서 중심 c, 반지름 r인 원의 아래쪽 반원 호까지의 거리 */
function distToLowerArc(px, py, cx, cy, r) {
  if (py >= cy) return Math.abs(Math.hypot(px - cx, py - cy) - r)
  // 위쪽 반평면에서는 호의 양 끝점이 가장 가깝다
  return Math.min(Math.hypot(px - (cx - r), py - cy), Math.hypot(px - (cx + r), py - cy))
}

/** 캔버스 전체를 덮는 둥근 사각형까지의 부호 거리(픽셀 단위, 음수면 안쪽) */
function distToRoundRect(px, py, size, radius) {
  const half = size / 2
  const qx = Math.abs(px - half) - (half - radius)
  const qy = Math.abs(py - half) - (half - radius)
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius
}

/**
 * 마이크까지의 부호 거리(격자 단위, 음수면 안쪽)
 * lucide `mic`: 캡슐 rect(9,2,6,13,rx3) · U자 받침 `M19 10v2a7 7 0 0 1-14 0v-2` · 기둥 `M12 19v3`, 선 두께 2
 * 앱 아이콘에서는 캡슐을 채워 굵게 보이게 하고, 바닥 받침대를 더해 형태를 안정시킨다.
 */
function micDistance(x, y) {
  const head = distToSegment(x, y, 12, 5, 12, 12) - 4 // 채운 캡슐(테두리 두께 포함)
  const holder =
    Math.min(
      distToSegment(x, y, 5, 10, 5, 12),
      distToSegment(x, y, 19, 10, 19, 12),
      distToLowerArc(x, y, 12, 12, 7),
    ) - 1
  const stem = distToSegment(x, y, 12, 19, 12, 22) - 1
  const base = distToSegment(x, y, 8, 22, 16, 22) - 1
  return Math.min(head, holder, stem, base)
}

/** 부호 거리(픽셀) → 덮임 비율 0~1. 경계 1px 구간을 선형 보간한다 */
function coverage(distPx) {
  return Math.min(1, Math.max(0, 0.5 - distPx))
}

/** 아이콘 한 장의 픽셀 데이터(RGB 또는 RGBA, 행 우선)를 만든다 */
function render({ size, background, scale }) {
  const channels = background === 'rounded' ? 4 : 3
  const pixels = Buffer.alloc(size * size * channels)
  const pxPerUnit = size * UNIT * scale
  const radius = size * CORNER
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      // 픽셀 중심 좌표
      const px = col + 0.5
      const py = row + 0.5
      // 캔버스 중심이 마이크 격자의 (12, 12)에 오도록 변환
      const x = 12 + (px - size / 2) / pxPerUnit
      const y = 12 + (py - size / 2) / pxPerUnit
      const mic = coverage(micDistance(x, y) * pxPerUnit)
      const offset = (row * size + col) * channels
      for (let c = 0; c < 3; c++) {
        pixels[offset + c] = Math.round(BG[c] + (ACCENT[c] - BG[c]) * mic)
      }
      if (channels === 4) {
        pixels[offset + 3] = Math.round(255 * coverage(distToRoundRect(px, py, size, radius)))
      }
    }
  }
  return { pixels, channels }
}

// ───────────────────────── PNG 인코딩 ─────────────────────────

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** 길이 + 종류 + 데이터 + CRC 형식의 PNG 청크 */
function pngChunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const out = Buffer.alloc(4 + body.length + 4)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), 4 + body.length)
  return out
}

function encodePng(size, pixels, channels) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0) // 너비
  ihdr.writeUInt32BE(size, 4) // 높이
  ihdr[8] = 8 // 채널당 비트 수
  ihdr[9] = channels === 4 ? 6 : 2 // 색 형식: 6=RGBA, 2=RGB
  ihdr[10] = 0 // 압축 방식(deflate)
  ihdr[11] = 0 // 필터 방식
  ihdr[12] = 0 // 인터레이스 없음

  // 각 행 앞에 필터 종류 바이트(0 = None)를 붙인다
  const stride = size * channels
  const raw = Buffer.alloc((stride + 1) * size)
  for (let row = 0; row < size; row++) {
    raw[row * (stride + 1)] = 0
    pixels.copy(raw, row * (stride + 1) + 1, row * stride, (row + 1) * stride)
  }

  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

/** 저장된 파일의 시그니처와 IHDR을 다시 읽어 크기를 확인한다 */
function readPngSize(file) {
  const buf = readFileSync(file)
  if (!buf.subarray(0, 8).equals(PNG_SIGNATURE) || buf.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error(`PNG 형식이 아닙니다: ${file}`)
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length }
}

// ───────────────────────── 실행 ─────────────────────────

mkdirSync(OUT_DIR, { recursive: true })
for (const icon of ICONS) {
  const { pixels, channels } = render(icon)
  const file = join(OUT_DIR, icon.file)
  writeFileSync(file, encodePng(icon.size, pixels, channels))
  const { width, height, bytes } = readPngSize(file)
  if (width !== icon.size || height !== icon.size) {
    throw new Error(`크기 불일치: ${icon.file} ${width}x${height} (기대 ${icon.size}x${icon.size})`)
  }
  console.log(`${relative(ROOT, file)}  ${width}x${height}  ${channels === 4 ? 'RGBA' : 'RGB'}  ${bytes} bytes`)
}
