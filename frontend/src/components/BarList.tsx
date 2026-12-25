import { memo, useState, type CSSProperties, type ReactNode } from 'react'

import { useEdgeFade } from '../hooks/useEdgeFade'
import { useHighlightPreview } from '../hooks/useHighlightPreview'
import { useHold } from '../hooks/useHold'
import type { Highlight, SetPreview, Share } from '../lib/stats'
import type { Game } from '../types/game'
import { CountryFlag } from './CountryFlag'
import { Emoji } from './Emoji'
import { GamesPreview } from './GamesPreview'
import { GamesPreviewLink } from './GamesPreviewLink'
import { HeldGamesPreview } from './HeldGamesPreview'
import { ChevronRightIcon } from './icons'
import { LookupIcon } from './LookupIcon'

interface BarListProps {
  rows: Share[]
  /** The row picked out right now, hovered or pinned, to colour it in. */
  activeKey: string | null
  pinnedKey: string | null
  /** Pointing at a row (or reaching it with the keyboard) previews it; a
   * click pins it, which is the only way to pick one out on a touch screen. */
  onPreview: SetPreview
  onPin: (row: Highlight) => void
  /** How many rows fit before the list scrolls. Leave it out to show every
   * row. */
  visibleRows?: number
  /** The games the rows count, to preview a row's games while its link to
   * the Games page is pointed at, and what opens one of them. */
  games: Game[]
  onOpenGame: (game: Game) => void
  /** What the preview says of each game beside its score (see
   * GamesPreview). */
  previewDetail?: (game: Game) => ReactNode
  /** And in what order it lists them (see GamesPreview). */
  previewOrder?: (a: Game, b: Game) => number
}

/** A row's height: the h-8 of its button and a pixel of padding above and
 * below (see the `ul` below for why the gap between rows is padding). */
const ROW_HEIGHT = 34

/**
 * A ranked list whose rows are their own bar: each one is filled behind its
 * text in proportion to the largest. Takes the place of a pie chart, which
 * cannot be read past a handful of slices, and of a separate legend, since
 * the name is right on its bar.
 */
export function BarList({
  rows,
  activeKey,
  pinnedKey,
  onPreview,
  onPin,
  visibleRows,
  games,
  onOpenGame,
  previewDetail,
  previewOrder,
}: BarListProps) {
  const max = Math.max(1, ...rows.map((row) => row.count))
  const fadeRef = useEdgeFade('y')
  const preview = useHighlightPreview(onPreview)
  // A row held on a touch screen, which has no pointer to preview with: its
  // games show under it all the same.
  const [held, setHeld] = useState<{ row: Share; anchor: HTMLElement } | null>(null)
  const hold = useHold<HTMLUListElement>((element) => {
    const row = rows.find((candidate) => candidate.key === element.dataset.hold)
    if (row) setHeld({ row, anchor: element })
  })

  return (
    // No gap between rows: the space that separates them is each row's own
    // padding instead, so that all of the list can be pointed at.
    //
    // A long list scrolls inside itself, like a board column on the
    // dashboard, rather than growing the page: the charts above stay where
    // they are while it is read. On a phone, Stats shows the first rows and
    // a "Show all" instead (see Stats).
    <div
      ref={visibleRows != null ? fadeRef : undefined}
      className={visibleRows != null ? 'overflow-y-auto' : ''}
      style={visibleRows != null ? { maxHeight: visibleRows * ROW_HEIGHT } : undefined}
    >
      <ul className="flex flex-col" {...hold} {...preview.list}>
        {rows.map((row) => (
          <BarRow
            key={row.key}
            row={row}
            max={max}
            active={row.key === activeKey}
            pinned={row.key === pinnedKey}
            previewItem={preview.item}
            onPin={onPin}
            games={games}
            onOpenGame={onOpenGame}
            previewDetail={previewDetail}
            previewOrder={previewOrder}
          />
        ))}
      </ul>

      <HeldGamesPreview
        anchor={held?.anchor ?? null}
        onClose={() => setHeld(null)}
        aria-label={held ? `Games: ${held.row.label}` : undefined}
      >
        {held && (
          <GamesPreview
            heading={held.row.label}
            games={games.filter(held.row.test)}
            detail={previewDetail}
            order={previewOrder}
            onOpenGame={(game) => {
              setHeld(null)
              onOpenGame(game)
            }}
          />
        )}
      </HeldGamesPreview>
    </div>
  )
}

interface BarRowProps extends Pick<BarListProps, 'onPin' | 'games' | 'onOpenGame' | 'previewDetail' | 'previewOrder'> {
  row: Share
  /** The largest count in the list, which fills the whole row. */
  max: number
  active: boolean
  pinned: boolean
  previewItem: ReturnType<typeof useHighlightPreview>['item']
}

/** One row, which renders only when something about it changes. Stats
 * renders on every row the pointer reaches, with the lists of all its tabs,
 * and drawing every company of a large library each time made the highlight
 * trail behind the pointer. */
const BarRow = memo(function BarRow({
  row,
  max,
  active,
  pinned,
  previewItem,
  onPin,
  games,
  onOpenGame,
  previewDetail,
  previewOrder,
}: BarRowProps) {
  const tint = row.color ? ({ '--tint': row.color } as CSSProperties) : undefined

  return (
    // The row as a whole previews, link included. Its colours change at
    // once: a pointer moving down the list spends less time on a row than
    // even a short fade takes, so no row would light up until it stopped.
    <li
      data-hold={row.href ? row.key : undefined}
      className="group flex items-center py-px"
      style={tint}
      {...previewItem(row)}
    >
      <button
        type="button"
        aria-pressed={pinned}
        onClick={() => onPin(row)}
        className={[
          'relative flex h-8 min-w-0 flex-1 items-center gap-2 rounded-control px-2 text-left text-[13px]',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-inset',
          // The whole row lights up too: a short bar alone would be
          // too small a mark of which row is picked.
          active ? 'bg-hover' : '',
        ].join(' ')}
      >
        <span
          aria-hidden="true"
          className={[
            'absolute inset-y-0 left-0 rounded-control transition-[width] duration-200 ease-out motion-reduce:transition-none',
            active ? (row.color ? (row.exact ? 'tint-glaze' : 'tint') : 'bg-accent-soft') : 'bg-sunken group-hover:bg-hover',
          ].join(' ')}
          style={{ width: `${Math.max((row.count / max) * 100, 1)}%` }}
        />
        <RowLabel row={row} />
        <span className="relative shrink-0 text-xs tabular-nums text-ink-muted">{row.count}</span>
      </button>
      {row.href && (
        <GamesPreviewLink
          to={row.href}
          label={row.label}
          games={games}
          test={row.test}
          detail={previewDetail}
          order={previewOrder}
          onOpenGame={onOpenGame}
          tooltip="See these games"
          aria-label={`See the games: ${row.label}`}
          className={linkClass(pinned)}
        >
          <ChevronRightIcon className="size-4" />
        </GamesPreviewLink>
      )}
    </li>
  )
})

/** The arrow to a row's games on the Games page. */
function linkClass(pinned: boolean): string {
  return [
    'ml-0.5 flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-control text-ink-faint',
    'transition-colors duration-75 hover:bg-hover hover:text-ink',
    // With a mouse, only on the row under it, pinned or not, in a place
    // kept for it.
    'pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 focus-visible:opacity-100',
    // A touch screen has no hover to bring it up, so there it shows on the
    // pinned row, the one a tap picked. The other rows take its room as
    // well, and the pinned one makes way for it as it slides in.
    'pointer-coarse:transition-[width,margin-left,opacity,visibility] pointer-coarse:duration-200 pointer-coarse:ease-out',
    'motion-reduce:transition-none',
    pinned ? '' : 'pointer-coarse:invisible pointer-coarse:ml-0 pointer-coarse:w-0 pointer-coarse:opacity-0',
  ].join(' ')
}

/** A platform's colour as a dot, a genre's icon (in its colour, if it has
 * one), a company's or a country's flag, or just the name. The row for games
 * with none ("No platform") reads quieter. */
function RowLabel({ row }: { row: Share }) {
  const lookup = row.lookup
  return (
    <span className={`relative flex min-w-0 flex-1 items-center gap-1.5 ${row.none ? 'text-ink-faint' : 'text-ink'}`}>
      {row.color && !lookup?.icon && <span className="tint-fill size-2 shrink-0 rounded-full" aria-hidden="true" />}
      {lookup?.icon && (
        <span className="shrink-0" aria-hidden="true">
          <LookupIcon value={lookup.icon} color={lookup.color} />
        </span>
      )}
      {lookup?.country && <CountryFlag code={lookup.country} />}
      {/* Beside the country's own name, which already says what it is. */}
      {row.country && <CountryFlag code={row.country} decorative />}
      <span className="truncate">
        <Emoji value={row.label} />
      </span>
    </span>
  )
}
