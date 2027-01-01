import { useMemo } from 'react'

import { fuzzySearch, type FuzzyMatch } from '../lib/fuzzy'
import { notLoaded, type NotLoaded } from '../lib/notLoaded'
import { useGames } from '../queries/useGames'
import { useLookups } from '../queries/useLookups'
import { usePreference } from '../queries/useSession'
import type { SearchKind } from '../types/auth'
import type { Game } from '../types/game'
import type { Lookup, LookupKind } from '../types/lookup'

/** How many games, and how many of the rest, a search lists at most: games
 * come first, and the rest is a short group after them. */
const GAME_LIMIT = 8
const LOOKUP_LIMIT = 4

/** One result, a game or one of the four lists' records. */
export type SearchResult =
  | { type: 'game'; game: Game; match: FuzzyMatch }
  | { type: 'lookup'; kind: LookupKind; item: Lookup; match: FuzzyMatch }

interface LibrarySearch {
  results: SearchResult[]
  /** Why part of what is searched is not there yet, if so: no results does
   * not mean then that nothing matches. */
  notLoaded?: NotLoaded
}

/** Fuzzy search over the whole library, for the sidebar's box and a phone's
 * screen. Shares the library query (useGames) with every other view that
 * lists the full library, so it costs nothing extra once anything else has
 * loaded it. */
export function useLibrarySearch(query: string): LibrarySearch {
  const games = useGames()
  const developers = useLookups('developers')
  const publishers = useLookups('publishers')
  const platforms = useLookups('platforms')
  const genres = useLookups('genres')
  const hidden = usePreference('search_hidden')

  // One list for the keyboard to move through: the games, then the rest,
  // leaving out the kinds the account chose not to search (see Account).
  // Without games, the rest has the room they would have taken.
  const results = useMemo(() => {
    const shown = (kind: SearchKind) => !hidden.includes(kind)
    const lookups = (
      [
        ['developers', developers.data],
        ['publishers', publishers.data],
        ['platforms', platforms.data],
        ['genres', genres.data],
      ] as const
    ).flatMap(([kind, items]) => (shown(kind) ? (items ?? []).map((item) => ({ kind, item })) : []))
    return [
      ...(shown('games') ? fuzzySearch(query, games.data ?? [], (game) => game.title, GAME_LIMIT) : []).map(
        ({ item, match }): SearchResult => ({ type: 'game', game: item, match }),
      ),
      ...fuzzySearch(query, lookups, ({ item }) => item.name, shown('games') ? LOOKUP_LIMIT : GAME_LIMIT).map(
        ({ item, match }): SearchResult => ({ type: 'lookup', ...item, match }),
      ),
    ]
  }, [query, hidden, games.data, developers.data, publishers.data, platforms.data, genres.data])

  const searched = Object.entries({ games, developers, publishers, platforms, genres })
    .filter(([kind]) => !hidden.includes(kind as SearchKind))
    .map(([, list]) => list)
  return { results, notLoaded: searched.map(notLoaded).find(Boolean) }
}
