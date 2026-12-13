import type { ExportPayload } from '../types/song.ts'

// 로컬 저장 한도보다 큰 UTF-8 파일도 여유 있게 받되, 임의 크기의 파일을 통째로 메모리에 올리지 않는다.
export const MAX_BACKUP_BYTES = 32 * 1024 * 1024

export async function readBackupText(file: File): Promise<string> {
  if (file.size > MAX_BACKUP_BYTES) throw new Error('32MB 이하의 백업 파일을 선택해 주세요.')
  try {
    // 잘못된 바이트를 대체 문자로 바꿔 가사가 손상된 채로 저장되는 일을 막는다.
    return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
  } catch {
    throw new Error('파일을 읽지 못했어요. 기기에 저장된 UTF-8 JSON 파일을 선택해 주세요.')
  }
}

/** 파일 이름에는 사용자가 저장할 때 본 현지 시각을, JSON 안에는 UTC 시각을 쓴다. */
export function backupFilename(exportedAt: string): string {
  const time = new Date(exportedAt)
  const two = (n: number) => String(n).padStart(2, '0')
  const date = String(time.getFullYear()).padStart(4, '0') + two(time.getMonth() + 1) + two(time.getDate())
  return 'karaoke-lyrics-backup-' + date + '-' + two(time.getHours()) + two(time.getMinutes()) + '.json'
}

/** 브라우저는 실제 파일 저장 완료 여부를 알려 주지 않는다. 다운로드 요청만 보낸다. */
export function downloadBackup(data: ExportPayload): void {
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  try {
    link.href = url
    link.download = backupFilename(data.exportedAt)
    // download를 지원하지 않는 환경에서 앱 대신 JSON이 열리는 것을 막는다.
    link.target = '_blank'
    link.rel = 'noopener'
    document.body.append(link)
    link.click()
  } finally {
    link.remove()
    // 클릭 직후 해제하면 다운로드를 시작하기 전에 URL이 만료되는 브라우저가 있다.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
}
