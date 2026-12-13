import { useRef, useState, type ChangeEvent } from 'react'

import { scheduledBackupUrl } from '../api/backup'
import { errorMessage } from '../api/client'
import { useExportBackup, useImportBackup, useScheduledBackups, type ExportProgress } from '../hooks/useBackup'
import { useOffline } from '../hooks/useOffline'
import { usePreference } from '../hooks/useSession'
import { dayKey } from '../lib/calendar'
import { formatDate, formatSize } from '../lib/format'
import type { ScheduledBackups } from '../types/backup'
import { Button } from './Button'
import { DownloadIcon, InfoIcon } from './icons'
import { Notice } from './Notice'
import { Section } from './Section'

/** How many backups the list shows before "Show all". */
const SHOWN_AT_FIRST = 5

/** What the server keeps, a clause for each kind it keeps any of: "one a
 * day for the last 7 days, one a week for the last 4 weeks and one a month
 * for the last 12 months". */
function retentionWords({ daily, weekly, monthly }: ScheduledBackups['retention']): string {
  const clauses = (
    [
      [daily, 'day'],
      [weekly, 'week'],
      [monthly, 'month'],
    ] as const
  )
    .filter(([count]) => count > 0)
    .map(([count, unit]) => `one a ${unit} for the last ${count === 1 ? unit : `${count} ${unit}s`}`)
  return clauses.length > 1 ? `${clauses.slice(0, -1).join(', ')} and ${clauses.at(-1)}` : (clauses[0] ?? '')
}

/** The time of day a backup was written, as the browser's locale writes
 * one (the same as an admin's lock ends in). */
const takenAt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })

/** The kinds of backup kept, in the order the list shows them: the same
 * as the sentence above it. */
const KINDS = ['day', 'week', 'month'] as const

/** "Last 7 days": the heading of the backups kept as one kind. */
function kindHeading(kind: (typeof KINDS)[number], retention: ScheduledBackups['retention']): string {
  const count = { day: retention.daily, week: retention.weekly, month: retention.monthly }[kind]
  return count === 1 ? `Last ${kind}` : `Last ${count} ${kind}s`
}

/** "Today" or "Yesterday", for the two newest days, beside their date. */
function recentDay(date: string): string | null {
  const today = new Date()
  if (date === dayKey(today)) return 'Today'
  if (date === dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1))) return 'Yesterday'
  return null
}

/**
 * The backups the server takes on its own, which its configuration turns on
 * for every account at once: what it keeps, a warning when the newest is
 * late, and the account's own, newest first, each one a download.
 *
 * Restoring one stays a separate step (download it, then restore it below):
 * a click on the list never replaces anything.
 */
export function ScheduledBackupsSection() {
  const scheduled = useScheduledBackups()
  const dateFormat = usePreference('date_format')
  const offline = useOffline()
  const [showAll, setShowAll] = useState(false)

  if (scheduled.isPending) return null
  if (scheduled.isError) {
    return (
      <Section title="Scheduled">
        <Notice tone="error">{errorMessage(scheduled.error)}</Notice>
      </Section>
    )
  }

  const { enabled, retention, overdue, backups } = scheduled.data
  if (!enabled) {
    return (
      <Section title="Scheduled">
        <div className="flex flex-col gap-2 text-[13px] text-ink-muted">
          <p>
            Scheduled backups are off on this server. Whoever runs it can turn them on with these environment
            variables, each one how many backups of that kind to keep:
          </p>
          <ul className="flex list-disc flex-col gap-1 pl-5 marker:text-ink-faint">
            {['GAMELOG_BACKUP_DAILY', 'GAMELOG_BACKUP_WEEKLY', 'GAMELOG_BACKUP_MONTHLY'].map((variable) => (
              <li key={variable}>
                <code className="text-xs text-ink">{variable}</code>
              </li>
            ))}
          </ul>
        </div>
      </Section>
    )
  }

  // Grouped as the sentence groups them, newest first in each group.
  const ordered = KINDS.flatMap((kind) => backups.filter((backup) => backup.kept_for === kind))
  const shown = showAll ? ordered : ordered.slice(0, SHOWN_AT_FIRST)
  const grouped = new Set(backups.map((backup) => backup.kept_for)).size > 1
  const newest = backups[0]

  return (
    <Section
      title="Scheduled"
      description={`The server takes one every day, and keeps ${retentionWords(retention)}: up to ${
        retention.daily + retention.weekly + retention.monthly
      } at a time.`}
    >
      <div className="flex max-w-[420px] flex-col gap-3">
        {overdue && (
          <p role="status" className="rounded-control bg-warn/10 px-2.5 py-2 text-[13px] text-warn-ink">
            {newest
              ? `The last backup is from ${formatDate(newest.date, dateFormat)}, but one should be taken every day.`
              : 'No backup has been taken yet, but the first one should be done by now.'}{' '}
            Details can be found in the server's logs.
          </p>
        )}
        {!overdue && !newest && (
          <p
            tabIndex={0}
            data-tooltip="The server takes it as soon as it starts with backups on, and checks again every hour. A large library takes a few minutes."
            className="flex w-fit cursor-help items-center gap-1.5 rounded-control text-[13px] text-ink-muted transition-colors duration-75 hover:text-ink focus-visible:text-ink focus-visible:outline-none"
          >
            The first backup is on its way.
            <InfoIcon className="size-3.5 shrink-0" />
          </p>
        )}

        {backups.length > 0 && (
          <ul className="-mx-2 flex flex-col">
            {shown.map((backup, i) => {
              const date = formatDate(backup.date, dateFormat)
              const recent = recentDay(backup.date)
              const games = backup.games === null ? null : `${backup.games} ${backup.games === 1 ? 'game' : 'games'}`
              const heading = grouped && backup.kept_for !== shown[i - 1]?.kept_for
              return (
                <li key={backup.date}>
                  {heading && (
                    <p className={`px-2 pb-1 text-[11px] font-medium tracking-wide text-ink-faint uppercase ${i > 0 ? 'pt-4' : ''}`}>
                      {kindHeading(backup.kept_for, retention)}
                    </p>
                  )}
                  <a
                    href={offline ? undefined : scheduledBackupUrl(backup.date)}
                    download
                    aria-disabled={offline || undefined}
                    aria-label={`Download the backup of ${date}: ${[games, formatSize(backup.size)].filter(Boolean).join(', ')}`}
                    className="flex h-9 items-center gap-3 rounded-control px-2 text-sm text-ink transition-colors duration-75 hover:bg-hover aria-disabled:pointer-events-none aria-disabled:opacity-50"
                  >
                    <span className="flex min-w-0 flex-1 items-baseline gap-2">
                      <span
                        data-tooltip={`Taken at ${takenAt.format(new Date(backup.taken_at))}. Kept until about ${formatDate(backup.kept_until, dateFormat)}.`}
                        className="truncate tabular-nums"
                      >
                        {date}
                      </span>
                      {recent && <span className="shrink-0 text-xs text-ink-faint">{recent}</span>}
                    </span>
                    <span className="shrink-0 text-[13px] text-ink-muted tabular-nums">
                      {games && <>{games} · </>}
                      {formatSize(backup.size)}
                    </span>
                    <DownloadIcon className="size-4 shrink-0 text-ink-faint" />
                  </a>
                </li>
              )
            })}
          </ul>
        )}

        {backups.length > SHOWN_AT_FIRST && (
          <button
            type="button"
            onClick={() => setShowAll((current) => !current)}
            className="w-fit text-[13px] text-accent hover:underline"
          >
            {showAll ? 'Show fewer' : `Show all ${backups.length}`}
          </button>
        )}
      </div>
    </Section>
  )
}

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
