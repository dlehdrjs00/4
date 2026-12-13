import { describe, expect, it, vi } from 'vitest'
import { backupFilename, MAX_BACKUP_BYTES, readBackupText } from '../src/lib/backupFile.ts'

describe('백업 파일 입출력', () => {
  it('파일명에는 기기 현지 시각과 두 자리 월·일·시·분을 사용한다', () => {
    const when = new Date(2026, 0, 5, 7, 9, 59).toISOString()
    expect(backupFilename(when)).toBe('karaoke-lyrics-backup-20260105-0709.json')
  })

  it('UTF-8 BOM을 제외하고 한글·일본어·들여쓰기·빈 줄을 그대로 읽는다', async () => {
    const original = JSON.stringify({ lyrics: '  月は青い🌙\r\n츠키와 아오이\r\n\r\n' })
    const bytes = new TextEncoder().encode('\uFEFF' + original)
    const file = new File([bytes], '가사.json')
    expect(await readBackupText(file)).toBe(original)
  })

  it('잘못된 UTF-8 바이트가 있으면 대체 문자로 가져오지 않는다', async () => {
    const file = new File([new Uint8Array([34, 0xff, 34])], 'broken.json')
    await expect(readBackupText(file)).rejects.toThrow(/UTF-8/)
  })

  it('크기 초과 파일은 내용을 메모리에 올리기 전에 거부한다', async () => {
    const file = new File([], 'large.json')
    Object.defineProperty(file, 'size', { value: MAX_BACKUP_BYTES + 1 })
    const read = vi.spyOn(file, 'arrayBuffer')
    await expect(readBackupText(file)).rejects.toThrow(/32/)
    expect(read).not.toHaveBeenCalled()
  })
})
