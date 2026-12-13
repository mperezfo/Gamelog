import { useRef, useState, type ChangeEvent } from 'react'

import { errorMessage } from '../api/client'
import { useExportBackup, useImportBackup, type ExportProgress } from '../hooks/useBackup'
import { Button } from './Button'
import { Notice } from './Notice'

/** Downloads the whole account as one .zip: games, catalogues, profile and
 * password, plus every cover and avatar image they use. */
export function ExportBackup() {
  const exportBackup = useExportBackup()

  return (
    <div className="flex max-w-[420px] flex-col gap-4">
      <div>
        <ExportButton
          progress={exportBackup.progress}
          onClick={() => {
            if (!exportBackup.isPending) exportBackup.mutate()
          }}
        />
      </div>
      {exportBackup.isError && <Notice tone="error">{errorMessage(exportBackup.error)}</Notice>}
    </div>
  )
}

/**
 * Restores the account from a backup made by ExportBackup.
 *
 * Restoring is a replace, not a merge (it is meant for moving to a new
 * deployment or recovering from one lost, not for combining two libraries),
 * so a file picked here is held back for a confirmation before anything is
 * written.
 */
export function RestoreBackup() {
  const [pendingFile, setPendingFile] = useState<File | null>(null)
  const [imported, setImported] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const importBackup = useImportBackup()

  function onFileChosen(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null
    event.target.value = ''
    setImported(false)
    setPendingFile(file)
  }

  function confirmImport() {
    if (!pendingFile) return
    importBackup.mutate(pendingFile, {
      onSuccess: () => {
        setPendingFile(null)
        setImported(true)
      },
    })
  }

  return (
    <div className="flex max-w-[420px] flex-col gap-4">
      <div>
        <Button className="w-44" variant="secondary" onClick={() => fileInput.current?.click()}>
          Restore a backup…
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          onChange={onFileChosen}
        />
      </div>

      {pendingFile && (
        <div className="rounded-control bg-danger-soft px-3 py-3 text-[13px]">
          <p className="font-medium text-ink">Replace everything with {pendingFile.name}?</p>
          <p className="mt-1 text-ink-muted">
            Your games, profile and password are replaced with what the backup holds, and its
            genres, developers, publishers and platforms are added to yours. You will have to
            change your password afterwards, and every other browser you are signed in on will be
            signed out.
          </p>
          <div className="mt-3 flex gap-2">
            <Button variant="danger" onClick={confirmImport} disabled={importBackup.isPending}>
              {importBackup.isPending ? 'Restoring…' : 'Replace everything'}
            </Button>
            <Button
              variant="ghost"
              onClick={() => setPendingFile(null)}
              disabled={importBackup.isPending}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}

      {importBackup.isError && <Notice tone="error">{errorMessage(importBackup.error)}</Notice>}

      {imported && (
        <Notice tone="ok">Backup restored. Change your password to keep using Gamelog.</Notice>
      )}
    </div>
  )
}

/**
 * The export button, which fills from left to right while the backup is on
 * its way: an estimate while the server builds it, the bytes received once
 * it is downloading.
 *
 * It is not disabled meanwhile, only deaf to clicks, since a disabled button
 * is faded and the fill would fade with it. The pointer says it is busy
 * instead of offering a click.
 */
function ExportButton({ progress, onClick }: { progress: ExportProgress | null; onClick: () => void }) {
  const label =
    progress === null ? 'Export a backup' : progress.phase === 'building' ? 'Preparing…' : 'Downloading…'

  return (
    <Button
      className="relative w-44 overflow-hidden aria-disabled:cursor-progress"
      onClick={onClick}
      aria-disabled={progress !== null}
    >
      {progress !== null && (
        <span
          aria-hidden
          className="absolute inset-0 origin-left bg-accent-soft transition-transform duration-100 ease-linear motion-reduce:transition-none"
          style={{ transform: `scaleX(${progress.fraction})` }}
        />
      )}
      <span className="relative">{label}</span>
    </Button>
  )
}
