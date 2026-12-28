/** Shared logic for games that have not been released yet: whether a game
 * counts as upcoming, how far away its release is, and the styling used to
 * mark it wherever it shows up (Games, every dashboard panel, Library, the
 * calendar). */

import type { Game } from '../types/game'
import { dateOnly, daysBetween, today } from './dates'
import { compareNames } from './gameSort'

/** A game counts as upcoming when its release date is later than today, or
 * when it has not been dated yet. String comparison is enough since both
 * sides are zero-padded "YYYY-MM-DD". A game releasing today is already
 * out. */
export function isUnreleased(game: Pick<Game, 'release_date' | 'release_date_tbd'>): boolean {
  if (game.release_date == null) return game.release_date_tbd ?? false
  return dateOnly(game.release_date) > today()
}

/** A Wishlist game that is already out: released, but not owned yet. One not
 * out yet has the unreleased look instead, which already says as much. */
export function isWishlistReleased(game: Pick<Game, 'status' | 'release_date' | 'release_date_tbd'>): boolean {
  return game.status === 'wishlist' && !isUnreleased(game)
}

/** Whether a game comes out today: already out everywhere else (see
 * isUnreleased), but still in Coming up for the day, as "Out now". */
function isOutToday(game: Pick<Game, 'release_date'>): boolean {
  return game.release_date != null && dateOnly(game.release_date) === today()
}

/** How many days remain until a game's release. Only meaningful for a dated
 * game upcomingGames returns, so the result is always >= 0: 0 is a game out
 * today. */
export function daysUntilRelease(releaseDate: string): number {
  return daysBetween(today(), dateOnly(releaseDate))
}

/** Every unreleased game, and those out today, soonest first, then those
 * whose date is TBD, the furthest away of all (a tie broken by title so the
 * order is stable). Release day is the one day a game matters most in
 * Coming up, so it leaves only the day after. */
export function upcomingGames(games: Game[]): Game[] {
  // A TBD game sorts as a date after every other.
  const key = (game: Game) => (game.release_date ? dateOnly(game.release_date) : '9999')
  return games
    .filter((game) => isUnreleased(game) || isOutToday(game))
    .sort((a, b) => {
      const [aDate, bDate] = [key(a), key(b)]
      return aDate < bDate ? -1 : aDate > bDate ? 1 : compareNames(a.title, b.title)
    })
}

/** The dashed outline every unreleased game gets wherever it's shown, so it
 * reads at a glance as "not out yet": Games, every dashboard panel,
 * Library, the calendar. Pair with `UNRELEASED_IMAGE` on the cover art
 * itself where there is one. */
export const UNRELEASED_RING = 'outline outline-dashed outline-1 outline-offset-1 outline-ink-faint/60'

/** Fades and desaturates cover art for a game that hasn't released yet.
 * GeneratedCover looks for `opacity-60` by name. */
export const UNRELEASED_IMAGE = 'grayscale opacity-60'
