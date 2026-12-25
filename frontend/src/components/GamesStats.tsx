import { useState, type ReactNode } from 'react'

import { formatDate } from '../lib/format'
import type { DateFormat } from '../types/auth'
import { ChevronDownIcon, ChevronUpIcon } from './icons'

interface GamesStatsData {
  count: number
  average: number | null
  releaseSpan: string | null
  releaseRange: string | null
  loggedSpan: string | null
  loggedRange: string | null
}

interface GamesStatsProps {
  stats: GamesStatsData
  /** How many games there are with no filter, the most the count gets to. */
  total: number
  dateFormat: DateFormat
}

/** The footer under the Games list. From `sm` up it is a single row with
 * every figure. On a phone only the count and the average score stay
 * visible, as one line that doubles as the toggle for the date ranges, so
 * the footer costs a single row of height instead of two or three. The
 * ranges then read as more lines of the same list: same type, same gap.
 *
 * Each figure keeps the room of the widest it can be, so that the labels
 * stay in place as the filters change the numbers. */
export function GamesStats({ stats, total, dateFormat }: GamesStatsProps) {
  const [open, setOpen] = useState(false)
  const hasRanges = stats.releaseSpan != null || stats.loggedSpan != null
  const Chevron = open ? ChevronDownIcon : ChevronUpIcon
  // A range within one day shows as its date, wider than any "36y 11mo".
  const widestSpan = formatDate('2023-12-30', dateFormat)

  // The margins even out the gaps: a score and a range seldom fill their
  // room, and the count often does.
  const summary = (
    <>
      <span className="sm:mr-4">
        Games: <Value widest={String(total)}>{stats.count}</Value>
      </span>
      {stats.average != null && (
        <span className="sm:mr-2">
          Average score: <Value widest="10.0">{stats.average.toFixed(1)}</Value>
        </span>
      )}
    </>
  )
  const ranges = (
    <>
      {stats.releaseSpan && (
        <span data-tooltip={stats.releaseRange ?? undefined}>
          Release range: <Value widest={widestSpan}>{stats.releaseSpan}</Value>
        </span>
      )}
      {stats.loggedSpan && (
        <span data-tooltip={stats.loggedRange ?? undefined}>
          Logged range: <Value widest={widestSpan}>{stats.loggedSpan}</Value>
        </span>
      )}
    </>
  )

  return (
    <div className="shrink-0 border-t border-line text-xs text-ink-faint tabular-nums">
      <div className="hidden flex-wrap items-center gap-x-6 gap-y-1 px-6 py-2 sm:flex">
        {summary}
        {ranges}
      </div>

      <div className="px-4 py-2 sm:hidden">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          disabled={!hasRanges}
          aria-expanded={hasRanges ? open : undefined}
          className="-my-1 flex w-full items-center justify-between py-1 text-left"
        >
          <span className="flex items-center gap-x-4">{summary}</span>
          {hasRanges && <Chevron className="size-4" />}
        </button>

        {/* A 0fr → 1fr grid row animates to the content's natural height,
         * which a plain `height` transition cannot do. */}
        <div
          aria-hidden={!open}
          className={`grid transition-[grid-template-rows,opacity] duration-150 ease-out motion-reduce:transition-none ${
            open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
          }`}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="flex flex-col gap-1.5 pt-1.5">{ranges}</div>
          </div>
        </div>
      </div>
    </div>
  )
}

/** A value that keeps the room of the `widest` one it can be, so that what
 * comes after it stays in place as it changes. The widest one is laid out
 * under it, unseen, which sizes it in the font it is really drawn in. */
function Value({ widest, children }: { widest: string; children: ReactNode }) {
  return (
    <span className="inline-grid">
      <span aria-hidden="true" className="invisible col-start-1 row-start-1 select-none">
        {widest}
      </span>
      <span className="col-start-1 row-start-1">{children}</span>
    </span>
  )
}
