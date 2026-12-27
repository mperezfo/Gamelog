import type { Game } from '../types/game'
import { useGames } from '../queries/useGames'
import { useHistoryParam } from './useHistoryParam'

/** Query parameter the open game/new-game panel is reflected in, so that
 * reloading the page (or following a link built by hand) reopens it. See
 * AppShell's LibraryShell, the one place that reads this to render the
 * panel: every page that can open one goes through this hook instead of
 * keeping its own local state, so there is only ever one panel on screen. */
export const GAME_PARAM = 'modal'

/** Sentinel `?modal=` value for the "new game" form, which has no slug of
 * its own to point at. No game's slug is ever this: the backend gives a game
 * titled "New" a suffixed one (see slug.Reserved). */
const NEW = 'new'

/**
 * The game panel's open/closed state, as the `?modal=` query parameter.
 *
 * A slug resolves against the already-loaded games list (the same one every
 * other view of the library reads, so this costs nothing extra). An unknown
 * slug opens nothing: AppShell says so, and takes it out of the address.
 *
 * Opening the panel is a step in history, which Back takes back. Closing it
 * goes back over that step rather than adding one, so Back never opens a
 * panel that was just closed; opening another game from an open panel
 * replaces it, adding nothing (see useHistoryParam).
 */
export function useGameModal() {
  const param = useHistoryParam(GAME_PARAM)
  const games = useGames()

  const raw = param.value
  const creating = raw === NEW
  const game = raw && !creating ? games.data?.find((g) => g.slug === raw) : undefined

  // Not while the list is on its way: the copy on the device can be older
  // than the game.
  const missing = raw !== null && !creating && !game && games.isSuccess && !games.isFetching

  return {
    /** Whether the address asks for a game that is not in the library. */
    missing,
    /** The game the panel is editing, once resolved. */
    game,
    /** Whether the panel is open for a new game. */
    creating,
    /** Opens the panel to edit an existing game. */
    openGame: (game: Game) => param.set(game.slug),
    /** Opens the panel for a new game. */
    openNew: () => param.set(NEW),
    /** Closes the panel. */
    close: param.clear,
  }
}
