import { useId, type KeyboardEvent } from 'react'

import { useLibraryTab } from '../hooks/useLibraryTab'
import { useSwipePager } from '../hooks/useSwipePager'
import { GAME_STATUSES, STATUS_LABELS, STATUS_PURPOSES, type Game, type GameStatus } from '../types/game'
import { Empty } from './Empty'
import { GameCard } from './GameCard'
import { ChevronRightIcon } from './icons'
import { SlidingThumb } from './SlidingThumb'
import { MenuLink } from './MenuLink'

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
 * The four lists sit side by side on a track that slides from one to the
 * next, whether a tab is tapped or the list is swiped. A swipe moves the
 * list and the tabs' thumb with the finger; only a touch that goes sideways
 * more than down becomes one, so scrolling the page is left alone.
 *
 * Nothing here is draggable: dragging is off on touch screens anyway, and a
 * game's status is still changed from its panel.
 */
export function LibraryTabs({ byStatus, onOpenGame }: LibraryTabsProps) {
  const [tab, setTab] = useLibraryTab({
    wishlist: byStatus.wishlist.length,
    pending: byStatus.pending.length,
    playing: byStatus.playing.length,
    played: byStatus.played.length,
  })
  const id = useId()
  const index = GAME_STATUSES.indexOf(tab)
  const { viewportRef, trackRef, thumbRef, tabRef, panelRef, trackHandlers } = useSwipePager(
    GAME_STATUSES.length,
    index,
    (next) => setTab(GAME_STATUSES[next]),
  )

  // The arrow keys move between the tabs, wrapping around, and Home and End
  // jump to the first and last: only the selected tab is in the Tab order.
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const last = GAME_STATUSES.length - 1
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % GAME_STATUSES.length
        : event.key === 'ArrowLeft'
          ? (index + last) % GAME_STATUSES.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null
    if (next === null) return
    event.preventDefault()
    const status = GAME_STATUSES[next]
    setTab(status)
    document.getElementById(`${id}-${status}`)?.focus()
  }

  return (
    <div className="flex flex-col gap-3">
      <div
        role="tablist"
        aria-label="Status"
        onKeyDown={handleKeyDown}
        className="relative flex items-center gap-0.5 rounded-control bg-sunken p-0.5"
      >
        <SlidingThumb selected={tab} thumbRef={thumbRef} />
        {GAME_STATUSES.map((status, tabIndex) => {
          const selected = status === tab
          return (
            <button
              key={status}
              ref={tabRef(tabIndex)}
              id={`${id}-${status}`}
              type="button"
              role="tab"
              aria-selected={selected}
              data-selected={selected}
              data-no-tap
              aria-controls={`${id}-panel-${status}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setTab(status)}
              className={[
                // Sized to their labels (flex-auto) rather than equal, so that
                // a long count takes room from the short labels and not from
                // its own. Whatever is left over is shared out evenly, so the
                // padding only shows once that runs out, on the narrowest
                // phones.
                // The pseudo-element stretches the 32px tab to a 44px touch
                // target without changing how it looks.
                'relative flex h-8 min-w-0 flex-auto items-center justify-center gap-1 rounded-[3px] px-0.5 text-xs font-medium transition-colors duration-75',
                'before:absolute before:inset-x-0 before:-inset-y-1.5',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                selected ? 'text-ink' : 'text-ink-faint hover:text-ink-muted',
              ].join(' ')}
            >
              <span className="truncate">{STATUS_LABELS[status]}</span>
              <span className={`tabular-nums ${selected ? 'text-ink-muted' : ''}`}>{byStatus[status].length}</span>
            </button>
          )
        })}
      </div>

      {/* Clips the lists beside the current one. The 4px of padding, taken
          back by the negative margin, keep the cards' shadows and focus
          rings from being clipped with them. */}
      <div ref={viewportRef} className="-m-1 overflow-clip p-1">
        <div ref={trackRef} {...trackHandlers} className="flex touch-pan-y touch-pinch-zoom items-start">
          {GAME_STATUSES.map((status, panelIndex) => {
            const games = byStatus[status]
            return (
              <div
                key={status}
                ref={panelRef(panelIndex)}
                id={`${id}-panel-${status}`}
                role="tabpanel"
                aria-labelledby={`${id}-${status}`}
                // Only the current list can be reached; the others are on
                // screen only while a swipe or a slide shows them.
                inert={status !== tab}
                className="flex w-full shrink-0 flex-col gap-1.5"
              >
                {games.length === 0 ? (
                  <Empty>{STATUS_PURPOSES[status]}</Empty>
                ) : (
                  <div className="grid grid-cols-1 gap-1.5 min-[480px]:grid-cols-2">
                    {games.slice(0, VISIBLE_GAMES).map((game) => (
                      // Only Playing keeps its covers: it holds a few games,
                      // the ones being played now. A full-width cover per
                      // Played game made ten of them several screens long.
                      <GameCard
                        key={game.id}
                        game={game}
                        compact={status !== 'playing'}
                        onClick={() => onOpenGame(game)}
                      />
                    ))}
                  </div>
                )}
                {games.length > VISIBLE_GAMES && (
                  <MenuLink
                    to={showAllHref(status)}
                    label={`All ${STATUS_LABELS[status]} games`}
                    className="flex h-9 items-center justify-center gap-0.5 rounded-control text-[13px] font-medium text-ink-muted transition-colors duration-75 hover:bg-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                  >
                    Show all ({games.length})
                    <ChevronRightIcon className="size-4" />
                  </MenuLink>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
