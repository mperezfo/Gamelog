import { useGameMenu } from '../hooks/useGameMenu'
import { coverFocalStyle, preloadImage } from '../lib/cover'
import { formatScore } from '../lib/format'
import { UNRELEASED_IMAGE, UNRELEASED_RING, isUnreleased } from '../lib/upcoming'
import type { Game } from '../types/game'
import { CoverImage } from './CoverImage'
import { StarIcon } from './icons'
import { Emoji } from './Emoji'
import { WishlistCoverMark } from './WishlistMark'

interface GameCoverCardProps {
  game: Game
  onClick: () => void
  /** A small line under the title, such as a genre. */
  caption?: string
  /** Overrides the fixed width the horizontal galleries use, for a card
   * that instead fills a grid cell. */
  className?: string
  /** Smaller text under the cover, for the narrow covers of a phone's
   * four-column grid, where the usual size cut most titles short. */
  small?: boolean
}

/** A poster: cover art first, everything else underneath in small text.
 * The gallery unit for "Top rated" and "Best of each genre", and (sized
 * wider) the Games page's grid view. */
export function GameCoverCard({ game, onClick, caption, className = 'w-32 shrink-0', small = false }: GameCoverCardProps) {
  const unreleased = isUnreleased(game)
  const triggerProps = useGameMenu(game)
  return (
    <button
      {...triggerProps}
      type="button"
      onClick={onClick}
      // The tap ripple spreads a little past the card, behind it, rather
      // than filling the card edge to edge (see index.css).
      data-tap-halo=""
      // The panel this opens shows the full-size cover: start on it before
      // the click lands.
      onPointerEnter={() => preloadImage(game.cover_image_url)}
      className={`flex flex-col gap-1.5 text-left ${className}`}
    >
      <CoverImage
        url={game.cover_image_url}
        size="md"
        className={`aspect-[3/4] w-full rounded-control bg-sunken ${unreleased ? UNRELEASED_RING : ''}`}
        imageClassName={unreleased ? UNRELEASED_IMAGE : ''}
        style={coverFocalStyle(game)}
        iconClassName="size-6"
      >
        <WishlistCoverMark game={game} slot="card" />
      </CoverImage>

      <div className={`flex flex-col ${small ? '' : 'gap-0.5'}`}>
        <span className={`truncate font-medium text-ink ${small ? 'text-[11px] leading-4' : 'text-[13px]'}`}>
          <Emoji value={game.title} />
        </span>
        <span className={`flex items-center gap-1 truncate text-ink-faint ${small ? 'text-[10px] leading-3.5' : 'text-xs'}`}>
          {game.score != null && (
            <span className="flex shrink-0 items-center gap-0.5">
              <StarIcon className={small ? 'size-2.5' : 'size-3'} />
              {formatScore(game.score)}
            </span>
          )}
          {caption && <span className="truncate"><Emoji value={caption} /></span>}
        </span>
      </div>
    </button>
  )
}
