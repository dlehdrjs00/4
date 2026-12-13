import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, CheckCircle2, FileJson, X } from 'lucide-react'
import type { Song } from '../types/song.ts'
import { createBackup, previewBackup, restoreBackup } from '../storage/songStorage.ts'
import type { RestoreMode, RestorePreview } from '../storage/songStorage.ts'
import { downloadBackup, readBackupText } from '../lib/backupFile.ts'
import ConfirmDialog from './ConfirmDialog.tsx'

interface Props {
  corrupted: boolean
  onClose: () => void
  onImported: (songs: Song[]) => void
}

interface Selection {
  name: string
  preview: RestorePreview
}

type Notice = { error: boolean; text: string }

const action = 'flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl px-3 py-3 font-semibold focus-visible:outline-2 outline-app-focus disabled:opacity-50'
const primary = action + ' bg-app-focus text-zinc-950 hover:bg-sky-300 active:bg-sky-400'
const secondary = action + ' bg-white/10 hover:bg-white/15 active:bg-white/20'

export default function DataManagementDialog({ corrupted, onClose, onImported }: Props) {
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const feedback = useRef<HTMLParagraphElement>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [reading, setReading] = useState(false)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [mode, setMode] = useState<RestoreMode>('merge')
  const [confirming, setConfirming] = useState(false)

  useLayoutEffect(() => {
    const element = dialog.current!
    const trigger = document.activeElement
    element.showModal()
    return () => {
      if (element.open) element.close()
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [])

  useLayoutEffect(() => {
    // 파일 선택 후에는 첫 화면부터 읽고, 오류는 작은 화면에서도 바로 볼 수 있게 한다.
    if (notice) {
      if (!dialog.current?.contains(document.activeElement)) feedback.current?.focus({ preventScroll: true })
      feedback.current?.scrollIntoView({ block: 'nearest' })
    } else {
      heading.current?.focus({ preventScroll: true })
      if (dialog.current) dialog.current.scrollTop = 0
    }
  }, [selection, notice])

  function exportData() {
    const result = createBackup()
    if (!result.ok) return setNotice({ error: true, text: result.message })
    try {
      downloadBackup(result.value)
      setNotice({ error: false, text: result.value.songs.length + '곡과 설정의 다운로드를 요청했어요. 저장한 파일을 확인해 주세요.' })
    } catch {
      setNotice({ error: true, text: '다운로드를 시작하지 못했어요. 브라우저의 다운로드 설정을 확인해 주세요.' })
    }
  }

  async function choose(file: File) {
    setReading(true)
    setNotice(null)
    try {
      const source = await readBackupText(file)
      if (!dialog.current?.open) return
      const result = previewBackup(source)
      if (!result.ok) return setNotice({ error: true, text: result.message })
      setMode(result.value.corrupted ? 'replace' : 'merge')
      setSelection({ name: file.name, preview: result.value })
    } catch (error) {
      setNotice({ error: true, text: error instanceof Error ? error.message : '파일을 읽지 못했어요.' })
    } finally {
      setReading(false)
    }
  }

  function apply() {
    if (!selection || (mode === 'replace' && !confirming)) return
    setConfirming(false)
    const result = restoreBackup(selection.preview, mode, confirming && selection.preview.corrupted)
    if (!result.ok) {
      setNotice({ error: true, text: result.message })
      return
    }
    onImported(result.value)
    setSelection(null)
    setNotice({
      error: false,
      text: mode === 'merge'
        ? '백업을 가져왔어요. 신규 ' + selection.preview.newCount + '곡 추가 · 기존 ' + selection.preview.updateCount + '곡 업데이트'
        : '백업에서 ' + result.value.length + '곡과 보기 설정을 가져왔어요.',
    })
  }

  const preview = selection?.preview
  const merging = mode === 'merge'
  const emptyMerge = merging && preview?.incomingCount === 0

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-modal="true"
      onCancel={(event) => {
        // 안쪽 교체 확인창의 Esc는 미리보기까지 닫지 않는다.
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        onClose()
      }}
      onClose={(event) => {
        if (event.target === event.currentTarget && !event.currentTarget.open) onClose()
      }}
      className="data-dialog m-auto w-[calc(100%-1.5rem)] max-w-sm overflow-y-auto overscroll-contain rounded-3xl bg-app-surface text-app-fg shadow-2xl ring-1 ring-white/10 backdrop:bg-black/70"
    >
      <div className="flex items-center justify-between gap-1 px-[min(4vw,1rem)] pt-3">
        <h2 ref={heading} tabIndex={-1} id={titleId} className="text-xl font-bold outline-none">
          데이터 관리
        </h2>
        <button
          type="button"
          aria-label="닫기"
          className="flex size-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10 focus-visible:outline-2 outline-app-focus"
          onClick={onClose}
        >
          <X aria-hidden="true" size={22} />
        </button>
      </div>
      <div className="px-[min(5vw,1.25rem)] pt-2 pb-5">
        {notice && (
          <p
            ref={feedback}
            tabIndex={-1}
            role={notice.error ? 'alert' : 'status'}
            className={notice.error
              ? 'mb-4 rounded-xl bg-amber-300/10 p-3 text-sm leading-relaxed text-amber-100'
              : 'mb-4 rounded-xl bg-emerald-300/10 p-3 text-sm leading-relaxed text-emerald-100'}
          >
            {!notice.error && <CheckCircle2 size={16} className="mr-1 inline" aria-hidden="true" />}
            {notice.text}
          </p>
        )}
        {!selection || !preview ? (
          <>
            <p className="text-sm leading-relaxed text-zinc-300">
              {corrupted
                ? '저장된 곡이 손상돼 내보내기와 병합을 잠갔어요. 정상 백업 파일을 선택하면 전체 교체로 복구할 수 있어요.'
                : '곡과 보기 설정은 이 브라우저에만 저장돼요. 기기를 바꾸거나 사이트 데이터를 지우기 전에 백업하세요.'}
            </p>
            <div className="mt-5 grid gap-2.5">
              <button type="button" disabled={reading || corrupted} className={primary} onClick={exportData}>
                <ArrowDownToLine aria-hidden="true" className="size-5 shrink-0" />
                JSON 내보내기
              </button>
              <button type="button" disabled={reading} className={secondary} onClick={() => fileInput.current?.click()}>
                <ArrowUpFromLine aria-hidden="true" className="size-5 shrink-0" />
                {reading ? '파일 읽는 중…' : 'JSON 가져오기'}
              </button>
              <input
                type="file"
                aria-label="백업 파일 선택"
                accept=".json,application/json"
                ref={fileInput}
                hidden
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0]
                  event.currentTarget.value = ''
                  if (file && !reading) void choose(file)
                }}
              />
            </div>
            <p className="mt-4 text-sm leading-relaxed text-zinc-400">
              백업에는 가사 전체가 포함돼요. 파일은 안전한 곳에 보관하세요.
            </p>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2 text-sm">
              <FileJson className="hidden shrink-0 text-app-focus min-[18rem]:block" size={22} aria-hidden="true" />
              <div className="min-w-0">
                <p className="truncate font-medium" title={selection.name}>{selection.name}</p>
                <p className="mt-0.5 text-zinc-400">
                  {new Date(preview.exportedAt).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })}
                </p>
              </div>
            </div>
            <p className="mt-4 text-sm font-semibold text-zinc-200">
              백업 {preview.incomingCount}곡 · {preview.corrupted ? '현재 목록 손상' : '현재 ' + preview.currentCount + '곡'}
            </p>
            <fieldset className="mt-3 grid min-w-0 gap-2">
              <legend className="sr-only">가져오기 방식</legend>
              {(['merge', 'replace'] as const).map((value) => (
                <label key={value} className="flex min-h-12 cursor-pointer has-disabled:cursor-not-allowed has-disabled:opacity-70 items-start gap-2.5 rounded-2xl border border-white/20 p-3 has-checked:border-app-focus has-checked:bg-app-focus/10">
                  <input
                    type="radio"
                    className="mt-1 size-4 shrink-0 accent-app-focus"
                    name="restore-mode"
                    value={value}
                    disabled={preview.corrupted && value === 'merge'}
                    checked={mode === value}
                    onChange={() => { setMode(value); setNotice(null) }}
                  />
                  <span className="min-w-0">
                    <span className="font-semibold">{value === 'merge' ? '병합' : '전체 교체'}</span>
                    <span className="mt-0.5 block text-sm leading-relaxed text-zinc-300">
                      {value === 'merge' && !preview.corrupted && (
                        <>
                          <span className="block font-medium text-app-fg">신규 {preview.newCount}곡 추가 · 기존 {preview.updateCount}곡 업데이트</span>
                          같은 ID의 곡은 백업본으로 바뀌고 현재 설정은 유지돼요.
                        </>
                      )}
                      {value === 'merge' && preview.corrupted && '손상된 목록에는 병합할 수 없어요.'}
                      {value === 'replace' && (preview.corrupted
                        ? '손상된 원본을 지우고 백업의 곡과 설정으로 복구해요.'
                        : '현재 곡과 설정이 모두 백업 내용으로 바뀌어요. 되돌릴 수 없어요.')}
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>
            <button
              type="button"
              onClick={(event) => {
                if (merging) apply()
                else {
                  event.currentTarget.focus({ preventScroll: true })
                  setConfirming(true)
                }
              }}
              disabled={emptyMerge}
              className={merging ? primary + ' mt-4' : action + ' mt-4 bg-red-600 text-white hover:bg-red-700'}
            >
              {merging ? (emptyMerge ? '병합할 곡이 없어요' : '가져오기') : '전체 교체하기'}
            </button>
            <button type="button" className={action + ' mt-1 text-zinc-300'} onClick={() => { setSelection(null); setNotice(null) }}>
              다른 파일 선택
            </button>
            <ConfirmDialog
              open={confirming}
              message={(preview.corrupted ? '손상된 원본' : '현재 ' + preview.currentCount + '곡') +
                '과 설정을 백업 ' + preview.incomingCount + '곡과 설정으로 교체할까요? 되돌릴 수 없어요.'}
              confirmLabel="교체"
              cancelLabel="취소"
              destructive
              onCancel={() => setConfirming(false)}
              onConfirm={apply}
            />
          </>
        )}
      </div>
    </dialog>
  )
}
