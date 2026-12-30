import { memo } from 'react'

import { useGameMenu } from '../hooks/useGameMenu'
import { coverFocalStyle, preloadImage } from '../lib/cover'
import { isPictured } from '../lib/coverArt'
import { formatScore } from '../lib/format'
import { UNRELEASED_IMAGE, UNRELEASED_RING, isUnreleased } from '../lib/upcoming'
import type { Game } from '../types/game'
import { CoverImage } from './CoverImage'
import { CoverMark } from './CoverMark'
import { StarIcon } from './icons'
import { Emoji } from './Emoji'
import { WishlistCoverMark } from './WishlistMark'

interface GameCoverCardProps {
  game: Game
  onClick: (game: Game) => void
  /** A small line under the title, such as a platform. */
  caption?: string
  /** How the score and the text are laid out. `grid`: both under the cover.
   * `top`: the score on the cover, and a title of up to two lines. `genre`:
   * the score on the cover, smaller, and the caption (the genre) before the
   * title. */
  variant?: 'grid' | 'top' | 'genre'
  /** The card's width. */
  className: string
  /** Smaller text under the cover, for the narrow covers of a phone's
   * four-column grid, where the usual size cut most titles short. */
  small?: boolean
  /** False for one of a long list that is nowhere near the screen, which is
   * the same button with its text and its room alone (see useNearItems). */
  near?: boolean
}

/** A poster: cover art first, everything else underneath in small text.
 * The gallery unit for "Top rated" and "Best of each genre", the first one
 * larger so that it stands out, and the Games page's grid view. There it is
 * one of hundreds, so it is only drawn again for something of its own. */
export const GameCoverCard = memo(function GameCoverCard({
  game,
  onClick,
  caption,
  variant = 'grid',
  className,
  small = false,
  near = true,
}: GameCoverCardProps) {
  const unreleased = isUnreleased(game)
  const triggerProps = useGameMenu(game)
  const onCover = variant !== 'grid'
  const [heading, detail] = variant === 'genre' ? [caption, game.title] : [game.title, caption]
  return (
    <button
      {...triggerProps}
      type="button"
      onClick={() => onClick(game)}
      // The tap ripple spreads a little past the card, behind it, rather
      // than filling the card edge to edge (see index.css).
      data-tap-halo=""
      // The panel this opens shows the full-size cover: start on it before
      // the click lands.
      onPointerEnter={() => preloadImage(game.cover_image_url)}
      className={`flex flex-col gap-1.5 text-left ${className}`}
    >
      {near ? (
        <CoverImage
          url={game.cover_image_url}
          game={game}
          gameId={game.id}
          size="md"
          className={`aspect-[3/4] w-full rounded-control bg-sunken ${unreleased ? UNRELEASED_RING : ''}`}
          imageClassName={unreleased ? UNRELEASED_IMAGE : ''}
          style={coverFocalStyle(game)}
          iconClassName="size-6"
        >
          <WishlistCoverMark game={game} slot="card" />
          {onCover && game.score != null && (
            <CoverScore score={game.score} pictured={isPictured(game)} small={variant === 'genre'} />
          )}
        </CoverImage>
      ) : (
        <span className="aspect-[3/4] w-full rounded-control bg-sunken" />
      )}

      <div className={`flex flex-col ${small ? '' : 'gap-0.5'}`}>
        <span className={`${variant === 'top' ? 'line-clamp-2 leading-4.5' : 'truncate'} font-medium text-ink ${small ? 'text-[11px] leading-4' : 'text-[13px]'}`}>
          <Emoji value={heading ?? ''} />
        </span>
        <span className={`flex items-center gap-1 truncate text-ink-faint ${small ? 'text-[10px] leading-3.5' : 'text-xs'}`}>
          {!near && [!onCover && game.score != null && formatScore(game.score), detail].filter(Boolean).join(' ')}
          {near && !onCover && game.score != null && (
            <span className="flex shrink-0 items-center gap-0.5">
              <StarIcon className={small ? 'size-2.5' : 'size-3'} />
              {formatScore(game.score)}
            </span>
          )}
          {near && detail && <span className="truncate"><Emoji value={detail} /></span>}
        </span>
      </div>
    </button>
  )
})

/** The score, in the bottom left corner of a cover. */
function CoverScore({ score, pictured, small }: { score: number; pictured: boolean; small: boolean }) {
  return (
    <CoverMark
      corner="bottom-left"
      pictured={pictured}
      shade={small ? 'size-18' : 'size-21'}
      className={[
        // A layer of its own: the browser moves text to whole pixels and an
        // icon not, so the two came apart by up to one, depending on where
        // the page put them. In a layer they move together.
        'items-center gap-1 font-semibold tabular-nums will-change-transform',
        small ? 'bottom-1 left-1.5 text-xs leading-4' : 'bottom-[5px] left-[7px] text-sm leading-[18px]',
        // Small figures need an edge as well as the shade on a white cover.
        pictured ? 'drop-shadow-[0_0_1.5px_rgb(0_0_0/0.6)]' : 'text-ink-muted',
      ].join(' ')}
    >
      <StarIcon className={small ? 'size-3' : 'size-3.5'} />
      {formatScore(score)}
    </CoverMark>
  )
}
