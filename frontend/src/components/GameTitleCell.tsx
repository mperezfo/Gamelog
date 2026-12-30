import type { CellContext } from '@tanstack/react-table'

import { coverFocalStyle } from '../lib/cover'
import { UNRELEASED_IMAGE, UNRELEASED_RING, isUnreleased } from '../lib/upcoming'
import type { Game } from '../types/game'
import { CoverImage } from './CoverImage'
import { Emoji } from './Emoji'
import { IgdbLink } from './IgdbLink'
import { WishlistCoverMark } from './WishlistMark'

/** The cover and the title in the games table. The title is the same element
 * in a row far from the screen (`near` false, see DataTable), whose cover is
 * only its room. */
export function GameTitleCell({ row, near = true }: CellContext<Game, unknown> & { near?: boolean }) {
  const game = row.original
  const unreleased = isUnreleased(game)
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      {near ? (
        <CoverImage
          url={game.cover_image_url}
          game={game}
          size="sm"
          className={`h-9 w-7 rounded-[3px] bg-sunken ${unreleased ? UNRELEASED_RING : ''}`}
          style={coverFocalStyle(game)}
          imageClassName={unreleased ? UNRELEASED_IMAGE : ''}
          iconClassName="size-3.5"
        >
          <WishlistCoverMark game={game} slot="thumb" />
        </CoverImage>
      ) : (
        <span className="h-9 w-7 shrink-0 rounded-[3px] bg-sunken" />
      )}
      {/* The IGDB mark right after the name, the way an external link is
          usually marked, and only on a game linked to it, so that the
          unlinked ones stand out by its absence. */}
      <span className="flex min-w-0 items-center gap-1">
        <span className="truncate font-medium"><Emoji value={game.title} /></span>
        {near && game.igdb_id != null && (
          <IgdbLink
            kind="games"
            id={game.igdb_id}
            name={game.igdb_name}
            aria-label={`View ${game.title} on IGDB`}
            className="-m-1.5 shrink-0 p-1.5 text-ink-faint"
          />
        )}
      </span>
    </span>
  )
}
