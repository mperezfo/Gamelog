import type { Game } from '../types/game'
import { useGames } from '../queries/useGames'
import { useHistoryParam } from './useHistoryParam'

/** Query parameter the open game/new-game panel is reflected in, so that
 * reloading the page (or following a link built by hand) reopens it. See
 * AppShell's LibraryShell, the one place that reads this to render the
 * panel: every page that can open one goes through this hook instead of
 * keeping its own local state, so there is only ever one panel on screen. */
const PARAM = 'modal'

/** Sentinel `?modal=` value for the "new game" form, which has no slug of
 * its own to point at. No game's slug is ever this: the backend gives a game
 * titled "New" a suffixed one (see slug.Reserved). */
const NEW = 'new'

/**
 * The game panel's open/closed state, as the `?modal=` query parameter.
 *
 * A slug resolves against the already-loaded games list (the same one every
 * other view of the library reads, so this costs nothing extra); an unknown
 * slug simply renders nothing, same as no parameter at all.
 *
 * Opening the panel is a step in history, which Back takes back. Closing it
 * goes back over that step rather than adding one, so Back never opens a
 * panel that was just closed; opening another game from an open panel
 * replaces it, adding nothing (see useHistoryParam).
 */
export function useGameModal() {
  const param = useHistoryParam(PARAM)
  const games = useGames()

  const raw = param.value
  const creating = raw === NEW
  const game = raw && !creating ? games.data?.find((g) => g.slug === raw) : undefined

  return {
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
