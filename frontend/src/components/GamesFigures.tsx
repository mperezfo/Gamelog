import { useRef, useState } from 'react'

import type { GamesStatsData } from './GamesStats'
import { ChevronRightIcon } from './icons'
import { Popover } from './Popover'

/** What the games shown add up to, on a phone: a quiet line over them, and
 * every figure once pressed. A wider screen has them along the bottom (see
 * GamesStats). */
export function GamesFigures({ stats, total, summary }: { stats: GamesStatsData; total: number; summary: string }) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="-mt-1 mb-1.5 -ml-2 flex h-9 items-center gap-1 rounded-control px-2 text-[13px] text-ink-faint tabular-nums"
      >
        {summary}
        {stats.average != null && <span>· {stats.average.toFixed(1)} average</span>}
        <ChevronRightIcon className="size-3.5" />
      </button>
      <Popover anchorRef={buttonRef} open={open} onClose={() => setOpen(false)} aria-label="Figures">
        <dl className="grid grid-cols-2 gap-6 px-5 pt-3 pb-7 tabular-nums">
          <Figure label="Games" value={String(stats.count)} detail={stats.count === total ? null : `of ${total}`} />
          <Figure label="Average score" value={stats.average?.toFixed(1)} />
          <Figure label="Span of release dates" value={stats.releaseSpan} detail={stats.releaseRange} />
          <Figure label="Span of logged dates" value={stats.loggedSpan} detail={stats.loggedRange} />
        </dl>
      </Popover>
    </>
  )
}

function Figure({ label, value, detail }: { label: string; value?: string | null; detail?: string | null }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-xs text-ink-faint">{label}</dt>
      <dd className="text-2xl font-semibold tracking-tight text-ink">{value ?? '—'}</dd>
      {/* A range within one day is its date already. */}
      {detail && detail !== value && <dd className="text-xs text-ink-muted">{detail}</dd>}
    </div>
  )
}
