import { memo, useMemo, useRef } from 'react'

import { COVER_MIN_WIDTH, PHONE_COVER_COLUMNS, type CoverSize } from '../hooks/useGridCoverSize'
import { useNearItems } from '../hooks/useNearItems'
import { PORTRAIT_ASPECT } from '../lib/cover'
import { formatDate } from '../lib/format'
import { NO_SCORE, type GameSection } from '../lib/gameSections'
import type { DateFormat } from '../types/auth'
import type { Game } from '../types/game'
import { Emoji } from './Emoji'
import { GameCoverCard } from './GameCoverCard'
import { StarIcon } from './icons'

interface CoverCardsProps {
  onOpenGame: (game: Game) => void
  /** What the games are sorted by, which the line under a cover shows. */
  sortField: string
  dateFormat: DateFormat
  coverSize: CoverSize
  phone: boolean
  /** See useOpening. */
  opening: boolean
}

/** The line under a cover in the grid: what the grid is sorted by, so that
 * the order explains itself, or else the platform. The score is on the card
 * already, and the title is its name. */
function gridCaption(game: Game, sortField: string, dateFormat: DateFormat): string | undefined {
  const names = (items: { name: string }[] | null | undefined) => (items ?? []).map((item) => item.name).join(', ')
  switch (sortField) {
    case 'release_date':
      if (game.release_date_tbd) return 'TBD'
      return game.release_date ? formatDate(game.release_date, dateFormat) : undefined
    case 'logged_date':
      return game.logged_date ? formatDate(game.logged_date, dateFormat) : undefined
    case 'developers':
      return names(game.developers) || undefined
    case 'publishers':
      return names(game.publishers) || undefined
    case 'genres':
      return names(game.genres) || undefined
    default:
      return game.platform?.name
  }
}

/** How many covers to draw: what a screen has room for, a few too many at
 * most, while the page opens. */
function coversToDraw({ coverSize, phone, opening }: CoverCardsProps): number {
  if (!opening) return Infinity
  const width = phone ? window.innerWidth / PHONE_COVER_COLUMNS[coverSize] : COVER_MIN_WIDTH[coverSize]
  const columns = phone ? PHONE_COVER_COLUMNS[coverSize] : Math.ceil(window.innerWidth / width)
  return columns * Math.ceil(window.innerHeight / (width / PORTRAIT_ASPECT))
}

/** The Games page's grid of covers. Only those near the screen are drawn
 * whole (see useNearItems), so that a large library opens as fast as a small
 * one. */
export function CoverGrid({ games, ...cards }: CoverCardsProps & { games: Game[] }) {
  return <Covers games={games} count={coversToDraw(cards)} {...cards} />
}

/** The same, split into the sections of the order they are in. */
export function CoverSections({ sections, ...cards }: CoverCardsProps & { sections: GameSection[] }) {
  const count = coversToDraw(cards)
  return sections.map(({ label, games }, index) => {
    const left = sections.slice(0, index).reduce((left, before) => left - before.games.length, count)
    if (left <= 0) return null
    return (
      // No box of its own, so that its heading stays at the top until the
      // next one covers it. Pushed out by the end of its section, they would
      // flicker by in a fast scroll.
      <section key={label} aria-label={label} className="contents">
        {/* Over the covers that scroll under it, and the ring of a selected
            one, which is a little wider. */}
        <h2 className="pinned-heading sticky -top-3 z-10 -mx-2 mt-5 flex items-center gap-1.5 bg-canvas px-2 pt-3 pb-2.5 text-base font-semibold tracking-tight text-ink">
          {/* A score alone could be anything. */}
          {cards.sortField === 'score' && label !== NO_SCORE && <StarIcon className="size-4 text-ink-faint" />}
          <Emoji value={label} />
          <span aria-hidden="true" className="mx-2 h-px flex-1 bg-line" />
          <span className="text-xs font-normal tracking-normal text-ink-faint tabular-nums">{games.length}</span>
        </h2>
        <Covers games={games} count={left} inSection {...cards} />
      </section>
    )
  })
}

/** One list of covers. On its own, so that scrolling draws nothing else of
 * the page again. */
const Covers = memo(function Covers({
  games,
  count,
  inSection = false,
  onOpenGame,
  sortField,
  dateFormat,
  coverSize,
  phone,
}: CoverCardsProps & {
  games: Game[]
  /** How many to draw for now. */
  count: number
  /** Under a heading that stays at the top of the page. */
  inSection?: boolean
}) {
  const gridRef = useRef<HTMLDivElement>(null)
  const drawn = useMemo(() => (games.length > count ? games.slice(0, count) : games), [games, count])
  const isNear = useNearItems(gridRef, drawn, count)

  return (
    <div
      ref={gridRef}
      data-arrows="covers"
      className="grid gap-x-3 gap-y-5 sm:gap-x-4 sm:gap-y-6"
      style={{
        gridTemplateColumns: phone
          ? `repeat(${PHONE_COVER_COLUMNS[coverSize]}, minmax(0, 1fr))`
          : `repeat(auto-fill, minmax(${COVER_MIN_WIDTH[coverSize]}px, 1fr))`,
      }}
    >
      {drawn.map((game, index) => (
        <GameCoverCard
          key={game.id}
          game={game}
          onClick={onOpenGame}
          caption={gridCaption(game, sortField, dateFormat)}
          className={inSection ? 'w-full scroll-mt-14 scroll-mb-3' : 'w-full scroll-my-3'}
          small={phone && coverSize === 'small'}
          near={isNear(index)}
        />
      ))}
    </div>
  )
})
