import type { SongLoadStatus } from '../storage/songStorage.ts'

interface LoadProblemNoticeProps {
  status: Exclude<SongLoadStatus, 'ok'>
}

/** 저장된 곡 데이터를 읽지 못했을 때의 안내. 손상된 원본은 저장소가 지우지 않고 보존한다 */
export default function LoadProblemNotice({ status }: LoadProblemNoticeProps) {
  return (
    <div
      role="alert"
      // 한국어 안내문이 어절 중간에서 끊기지 않게 한다(break-keep = word-break: keep-all)
      className="rounded-2xl border border-amber-300/30 bg-amber-300/10 px-5 py-4 text-left break-keep"
    >
      <p className="font-semibold text-amber-100">저장된 곡을 불러오지 못했어요</p>
      <p className="mt-1 text-sm leading-relaxed text-amber-100/80">
        {status === 'corrupted'
          ? '저장된 곡 데이터가 손상돼 읽을 수 없어요. 원본 데이터는 지우지 않고 그대로 보존하고 있어요.'
          : '이 브라우저에서 저장소에 접근할 수 없어요. 사생활 보호 모드이거나 사이트 데이터 저장이 차단돼 있는지 확인해 주세요.'}
      </p>
    </div>
  )
}
