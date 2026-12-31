import type { ReactNode } from 'react'

import { formatDate } from '../lib/format'
import type { DateFormat } from '../types/auth'

export interface GamesStatsData {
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

/** The footer under the Games list from `sm` up: a single row with every
 * figure (see GamesFigures for a phone's).
 *
 * Each figure keeps the room of the widest it can be, so that the labels
 * stay in place as the filters change the numbers. */
export function GamesStats({ stats, total, dateFormat }: GamesStatsProps) {
  // A range within one day shows as its date, wider than any "36y 11mo".
  const widestSpan = formatDate('2023-12-30', dateFormat)

  // The margins even out the gaps: a score and a range seldom fill their
  // room, and the count often does.
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-1 border-t border-line px-6 py-2 text-xs text-ink-faint tabular-nums">
      <span className="mr-4">
        Games: <Value widest={String(total)}>{stats.count}</Value>
      </span>
      {stats.average != null && (
        <span className="mr-2">
          Average score: <Value widest="10.0">{stats.average.toFixed(1)}</Value>
        </span>
      )}
      {stats.releaseSpan && (
        <span data-tooltip={stats.releaseRange ?? undefined}>
          Span of release dates: <Value widest={widestSpan}>{stats.releaseSpan}</Value>
        </span>
      )}
      {stats.loggedSpan && (
        <span data-tooltip={stats.loggedRange ?? undefined}>
          Span of logged dates: <Value widest={widestSpan}>{stats.loggedSpan}</Value>
        </span>
      )}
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
