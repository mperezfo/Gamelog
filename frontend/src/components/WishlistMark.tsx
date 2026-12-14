import { isWishlistReleased } from '../lib/upcoming'
import { STATUS_DOT, type Game } from '../types/game'

/** What the mark means, in its tooltip and for a screen reader. */
const MEANING = 'On the wishlist, already out'

/** Where a mark sits: a cover card, or a row's or a calendar cell's
 * thumbnail. */
type Slot = 'card' | 'thumb'

/**
 * The mark of a Wishlist game that is already out (released, but not owned
 * yet): a tag in the top left corner of its cover. A game not out yet has
 * the unreleased look instead, which already says as much.
 *
 * The corner is shaded a little behind it, so that it reads over a light
 * cover as well as a dark one. Without a cover there is nothing to stand out
 * from: no shade, and the tag in the colour of the placeholder's own glyph.
 *
 * Goes inside the cover's slot (see CoverImage's children).
 */
export function WishlistCoverMark({ game, slot }: { game: Game; slot: Slot }) {
  if (!isWishlistReleased(game)) return null
  const card = slot === 'card'
  const pictured = Boolean(game.cover_image_url)

  return (
    <>
      {pictured && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute top-0 left-0 ${card ? 'size-10' : 'size-4'}`}
          style={{ background: 'radial-gradient(circle at top left, rgb(0 0 0 / 0.35), transparent 70%)' }}
        />
      )}
      <span
        role="img"
        aria-label={MEANING}
        data-tooltip={MEANING}
        className={`absolute flex ${card ? 'top-1.5 left-1.5' : 'top-0.5 left-0.5'} ${pictured ? 'text-white' : 'text-ink-faint'}`}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          // A touch heavier than TagIcon's, to hold its own over a picture.
          strokeWidth={card ? 2 : 2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={card ? 'size-4' : 'size-3'}
        >
          <path d="M12.5 3.5H5.5V10.5L14 19L20 13L12.5 3.5Z" />
          <circle cx="8.5" cy="7.5" r="1.2" fill="currentColor" stroke="none" />
        </svg>
      </span>
    </>
  )
}

/** The mark of a calendar row, whose cover is too small to carry it: the
 * Wishlist status dot before its title. */
export function WishlistTitleDot({ game }: { game: Game }) {
  if (!isWishlistReleased(game)) return null
  return (
    <span
      role="img"
      aria-label={MEANING}
      data-tooltip={MEANING}
      className={`size-1.5 shrink-0 rounded-full ${STATUS_DOT.wishlist}`}
    />
  )
}
