/** 노래방 번호 출처 */
export type KaraokeSource = 'tj' | 'ky'

const SOURCE_LABEL: Record<KaraokeSource, string> = {
  tj: 'TJ',
  ky: '금영',
}

/** 출처마다 색을 달리해 한눈에 구분되게 한다 */
const SOURCE_STYLE: Record<KaraokeSource, string> = {
  tj: 'bg-sky-400/10 text-sky-200 ring-sky-300/30',
  ky: 'bg-amber-400/10 text-amber-200 ring-amber-300/30',
}

interface NumberBadgeProps {
  source: KaraokeSource
  /** 문자열 그대로 표시한다("00123"의 앞자리 0 유지) */
  number: string
}

/** 'TJ 00123', '금영 45678' 형식의 번호 배지 */
export default function NumberBadge({ source, number }: NumberBadgeProps) {
  return (
    <span
      className={`inline-flex max-w-full items-center rounded-md px-2 py-0.5 text-sm font-medium tabular-nums ring-1 ring-inset wrap-anywhere ${SOURCE_STYLE[source]}`}
    >
      {SOURCE_LABEL[source]} {number}
    </span>
  )
}
