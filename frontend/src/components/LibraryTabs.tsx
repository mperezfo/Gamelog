import { useId } from 'react'
import { Link } from 'react-router-dom'

import { useLibraryTab } from '../hooks/useLibraryTab'
import { GAME_STATUSES, STATUS_LABELS, type Game, type GameStatus } from '../types/game'
import { GameCard } from './GameCard'
import { ChevronRightIcon } from './icons'

/** How many games a tab lists before ending in "Show all", so that a long
 * Played list never pushes the rest of the Dashboard far down the page. */
const VISIBLE_GAMES = 10

/** Where "Show all" leads: the Games page with the same status filtered.
 * Played carries on in the board's own order (most recently logged first).
 * The other three are ordered by hand on the board (`position`), which Games
 * cannot reproduce, so they keep its default title order. */
function showAllHref(status: GameStatus): string {
  return status === 'played' ? '/games?status=played&sort=logged_date&sortDir=desc' : `/games?status=${status}`
}

interface LibraryTabsProps {
  /** Each status's games, already in board order (see compareForBoard). */
  byStatus: Record<GameStatus, Game[]>
  onOpenGame: (game: Game) => void
}

/**
 * The Dashboard's Library below `lg`, in place of the four-column board:
 * one status at a time, picked from tabs, in a list that grows with the page
 * rather than scrolling inside it. Stacked columns that each scrolled on
 * their own took the page's scroll gesture whenever it started on one of
 * them.
 *
 * Nothing here is draggable: dragging is off on touch screens anyway, and a
 * game's status is still changed from its panel.
 */
export function LibraryTabs({ byStatus, onOpenGame }: LibraryTabsProps) {
  const [tab, setTab] = useLibraryTab()
  const id = useId()
  const games = byStatus[tab]
  // Only Playing keeps its covers: it holds a few games, the ones being
  // played now. A full-width cover per Played game made ten of them several
  // screens long.
  const compact = tab !== 'playing'

  return (
    <div className="flex flex-col gap-3">
      <div role="tablist" aria-label="Status" className="flex items-center gap-0.5 rounded-control bg-sunken p-0.5">
        {GAME_STATUSES.map((status) => {
          const selected = status === tab
          return (
            <button
              key={status}
              id={`${id}-${status}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`${id}-panel`}
              onClick={() => setTab(status)}
              className={[
                'flex h-8 min-w-0 flex-1 items-center justify-center gap-1 rounded-[3px] px-1 text-xs font-medium transition-colors duration-75',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                selected ? 'bg-surface text-ink shadow-thumb' : 'text-ink-faint hover:text-ink-muted',
              ].join(' ')}
            >
              <span className="truncate">{STATUS_LABELS[status]}</span>
              <span className={`tabular-nums ${selected ? 'text-ink-muted' : ''}`}>{byStatus[status].length}</span>
            </button>
          )
        })}
      </div>

      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${tab}`} className="flex flex-col gap-1.5">
        {games.length === 0 ? (
          <p className="px-1.5 py-3 text-xs text-ink-faint">Nothing here.</p>
        ) : (
          <div className="grid grid-cols-1 gap-1.5 min-[480px]:grid-cols-2">
            {games.slice(0, VISIBLE_GAMES).map((game) => (
              <GameCard key={game.id} game={game} compact={compact} onClick={() => onOpenGame(game)} />
            ))}
          </div>
        )}
        {games.length > VISIBLE_GAMES && (
          <Link
            to={showAllHref(tab)}
            className="flex h-9 items-center justify-center gap-0.5 rounded-control text-[13px] font-medium text-ink-muted transition-colors duration-75 hover:bg-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            Show all ({games.length})
            <ChevronRightIcon className="size-4" />
          </Link>
        )}
      </div>
    </div>
  )
}
