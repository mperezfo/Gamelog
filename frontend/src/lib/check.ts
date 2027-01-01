/** `gamelog.check()`: looks for covers that are missing from the server, and
 * for games that were logged before their release. */

import { RESPONSE_TIMEOUT_MS } from '../api/client'
import type { Game } from '../types/game'
import { isOfflineSimulated } from './connectivity'
import { info, infoWithRows, printRowsUnder, warn } from './console'
import { imageUrl } from './cover'
import { dateOnly } from './dates'
import { formatDate } from './format'

/** How many covers are checked at a time. */
const WORKERS = 6

/** Asks the server itself: `no-store` skips the copies on this device (see
 * sw.js). */
async function ask(url: string): Promise<Response> {
  if (isOfflineSimulated()) throw new Error('Offline mode is being simulated.')
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(RESPONSE_TIMEOUT_MS) })
  // Only the headers are needed.
  void response.body?.cancel()
  return response
}

/** Whether the server has the file of a cover. Throws if the server does not
 * respond, or responds with an error other than 404. */
async function isOnServer(cover: string): Promise<boolean> {
  let response = await ask(imageUrl(cover, 'sm'))
  // The server sends this header when it can read the original. Without it, only
  // the thumbnail may be left.
  if (response.ok && !response.headers.has('X-Image-Size')) response = await ask(cover)
  if (!response.ok && response.status !== 404) throw new Error(`The server answered ${response.status}.`)
  return response.ok
}

async function checkCovers(covers: string[]) {
  const queue = [...covers]
  const missing = new Set<string>()
  let checked = 0

  async function worker() {
    for (let cover = queue.pop(); cover; cover = queue.pop()) {
      if (!(await isOnServer(cover))) missing.add(cover)
      checked++
    }
  }

  // A worker stops at its first failure, so that a server that does not respond
  // is not asked for every cover.
  await Promise.allSettled(Array.from({ length: WORKERS }, worker))
  return { missing, checked }
}

const loggedEarly = ({ logged_date, release_date }: Game) =>
  logged_date !== null && release_date !== null && dateOnly(logged_date) < dateOnly(release_date)

export async function checkLibrary(games: Game[]) {
  const covers = [...new Set(games.flatMap(({ cover_image_url }) => cover_image_url ?? []))]
  const { missing, checked } = await checkCovers(covers)
  const coverless = games.filter(({ cover_image_url }) => cover_image_url && missing.has(cover_image_url))
  const early = games.filter(loggedEarly)
  const address = (game: Game) => `${window.location.origin}/games/${game.slug}`

  const fine = coverless.length + early.length === 0 && checked === covers.length
  info('Checked the library', { games: games.length, covers: checked, ...(fine ? { problems: 'none' } : {}) })
  if (checked < covers.length) warn('Not every cover could be checked', { unchecked: covers.length - checked })
  if (coverless.length > 0) {
    warn('Some covers are missing from the server', { games: coverless.length })
    printRowsUnder(
      'Games without their cover',
      coverless.map((game) => [game.title, address(game)]),
    )
  }
  if (early.length > 0) {
    infoWithRows(
      'Some games were logged before their release',
      { games: early.length },
      early.map((game) => [
        game.title,
        `logged ${formatDate(game.logged_date)}, released ${formatDate(game.release_date)}`,
        address(game),
      ]),
    )
  }
}
