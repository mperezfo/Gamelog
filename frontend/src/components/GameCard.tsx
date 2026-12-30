import { useCoverFit } from '../hooks/useCoverFit'
import { useGameMenu } from '../hooks/useGameMenu'
import { coverFocalStyle, preloadImage } from '../lib/cover'
import { UNRELEASED_IMAGE, UNRELEASED_RING, isUnreleased } from '../lib/upcoming'
import type { Game } from '../types/game'
import { CoverImage } from './CoverImage'
import { Emoji } from './Emoji'
import { LookupIcon } from './LookupIcon'

interface GameCardProps {
  game: Game
  onClick: () => void
  /** Shrinks the cover art down to a small thumbnail in a single-line row:
   * for the board's Wishlist and Pending columns, which hold far more games
   * than the other two, and for every tab but Playing in LibraryTabs. */
  compact?: boolean
  /** False for one of a long list that is nowhere near the screen, which has
   * its room and its text alone (see useNearItems). */
  near?: boolean
}

/**
 * The dashboard's Library unit: the cover is the main event, with the title
 * and the first genre underneath it. A game without one keeps the same
 * shape, with a cover drawn by the app, so every card in a column reads the
 * same way.
 *
 * Purely presentational: the board wraps it with drag-and-drop (see
 * SortableGameCard in LibraryBoard.tsx), which is what moves a game between
 * columns now instead of a status dropdown on the card itself.
 */
export function GameCard({ game, onClick, compact = false, near = true }: GameCardProps) {
  const genre = game.genres?.[0]
  const unreleased = isUnreleased(game)
  // The panel this opens shows the full-size cover: start on it as soon as
  // the pointer (or a finger) reaches the card rather than on the click.
  const preload = () => preloadImage(game.cover_image_url)
  const triggerProps = useGameMenu(game)
  const fit = useCoverFit(game)

  if (compact) {
    return (
      <button
        {...triggerProps}
        type="button"
        onClick={onClick}
        onPointerEnter={preload}
        className={`flex w-full items-center gap-2 rounded-control bg-raised py-1 pr-2.5 pl-1 shadow-card text-left fade-after hover:bg-hover ${unreleased ? UNRELEASED_RING : ''}`}
      >
        <CoverImage
          url={game.cover_image_url}
          game={game}
          near={near}
          size="sm"
          className="aspect-square size-7 rounded-[3px] bg-well"
          imageClassName={unreleased ? UNRELEASED_IMAGE : ''}
          style={coverFocalStyle(game)}
          iconClassName="size-3.5"
        />
        <span className="min-w-0 flex-1 truncate text-[13px] text-ink"><Emoji value={game.title} /></span>
      </button>
    )
  }

  return (
    <button
      {...triggerProps}
      type="button"
      onClick={onClick}
      onPointerEnter={preload}
      className={`flex w-full flex-col gap-2 rounded-control bg-raised p-2 text-left shadow-card fade-after hover:bg-hover ${unreleased ? UNRELEASED_RING : ''}`}
    >
      <CoverImage
        url={game.cover_image_url}
        game={game}
        gameId={game.id}
        near={near}
        size="md"
        className="aspect-video w-full rounded-control bg-well"
        imageClassName={unreleased ? UNRELEASED_IMAGE : ''}
        iconClassName="size-6"
        titled
        {...fit}
      />

      <div className="flex min-w-0 flex-col gap-0.5 px-0.5 pb-0.5">
        <span className="truncate text-sm font-medium text-ink"><Emoji value={game.title} /></span>
        {genre && (
          <span className="flex items-center gap-1 truncate text-xs text-ink-faint">
            {genre.icon && <span aria-hidden="true"><LookupIcon value={genre.icon} color={genre.color} /></span>}
            <Emoji value={genre.name} />
          </span>
        )}
      </div>
    </button>
  )
}
