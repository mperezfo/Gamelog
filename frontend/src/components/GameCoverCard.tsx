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
  /** PROTOTYPE (#415), removed before merging: how the text under a narrow
   * cover reads. */
  text?: 'line' | 'none' | 'two' | 'small'
}

/** A poster: cover art first, everything else underneath in small text.
 * The gallery unit for "Top rated" and "Best of each genre", and (sized
 * wider) the Games page's grid view. */
export function GameCoverCard({ game, onClick, caption, className = 'w-32 shrink-0', text = 'line' }: GameCoverCardProps) {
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

      <div className={`flex flex-col ${text === 'small' ? '' : 'gap-0.5'} ${text === 'none' ? 'hidden' : ''}`}>
        <span
          className={`font-medium text-ink ${text === 'small' ? 'text-[11px] leading-4' : 'text-[13px]'} ${text === 'two' ? 'line-clamp-2 break-words' : 'truncate'}`}
        >
          <Emoji value={game.title} />
        </span>
        <span className={`flex items-center gap-1 truncate text-ink-faint ${text === 'small' ? 'text-[10px] leading-3.5' : 'text-xs'}`}>
          {game.score != null && (
            <span className="flex shrink-0 items-center gap-0.5">
              <StarIcon className={text === 'small' ? 'size-2.5' : 'size-3'} />
              {formatScore(game.score)}
            </span>
          )}
          {caption && <span className="truncate"><Emoji value={caption} /></span>}
        </span>
      </div>
    </button>
  )
}
