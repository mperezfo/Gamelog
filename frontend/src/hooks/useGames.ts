import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'

import { createGame, deleteGame, gameStats, getGame, listGames, updateGame } from '../api/games'
import { showNotice } from '../lib/notice'
import { deletedKey, restoreAndRefresh } from './useDeleted'
import type { Game, GameFilter, GameInput } from '../types/game'

const gamesKey = (filter: GameFilter = {}) => ['games', filter] as const
const gameKey = (ref: number | string) => ['games', 'detail', ref] as const
const statsKey = (filter: GameFilter = {}) => ['games', 'stats', filter] as const

/** Games matching a filter. An empty filter is the whole library. */
export function useGames(filter: GameFilter = {}) {
  return useQuery({ queryKey: gamesKey(filter), queryFn: () => listGames(filter) })
}

/** The whole library as it was last fetched, if it has been, without
 * fetching it. */
export function cachedLibrary(queryClient: QueryClient): Game[] | undefined {
  return queryClient.getQueryData<Game[]>(gamesKey())
}

/** The table footer: count, average score, logged-date range. */
export function useGameStats(filter: GameFilter = {}) {
  return useQuery({ queryKey: statsKey(filter), queryFn: () => gameStats(filter) })
}

/** ref is a game's numeric id or its slug.
 *
 * The library list already holds every game in the same shape, so a game
 * starts from its copy there: it opens at once, and also when the server
 * cannot be reached and the game was never opened on this device. */
export function useGame(ref: number | string | undefined) {
  const queryClient = useQueryClient()

  return useQuery({
    queryKey: gameKey(ref ?? ''),
    queryFn: () => getGame(ref as number | string),
    enabled: ref !== undefined,
    initialData: () =>
      queryClient
        .getQueryData<Game[]>(gamesKey())
        ?.find((game) => game.slug === ref || String(game.id) === String(ref)),
    // As old as the list it came from, so it is refetched as soon as that
    // would have been.
    initialDataUpdatedAt: () => queryClient.getQueryState(gamesKey())?.dataUpdatedAt,
  })
}

/** Invalidates every games query: any filter, any stats, any single game. */
function invalidateGames(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: ['games'] })
}

/** After a save. One that created genres, developers, publishers or a
 * platform along with the game (see GameInput's new_developers), or linked them to IGDB,
 * changed those lists too; the rest, a drag on the Dashboard's board above
 * all, leave them alone and do not refetch them. */
function invalidateSavedGame(queryClient: ReturnType<typeof useQueryClient>, input: GameInput) {
  invalidateGames(queryClient)
  // The form shows a game's genres from this list, so a genre created with
  // it would be missing from the game until the list caught up.
  if (input.new_genres?.length) {
    void queryClient.invalidateQueries({ queryKey: ['genres'] })
  }
  if (input.new_developers?.length || input.developer_links?.length) {
    void queryClient.invalidateQueries({ queryKey: ['developers'] })
  }
  if (input.new_publishers?.length || input.publisher_links?.length) {
    void queryClient.invalidateQueries({ queryKey: ['publishers'] })
  }
  if (input.new_platform || input.platform_link) {
    void queryClient.invalidateQueries({ queryKey: ['platforms'] })
  }
}

/** The fields `Game` and `GameInput` share by name and type. A PUT always
 * replaces every one of them (see `position` above), so patching all of
 * them here from `input` exactly mirrors what the server is about to save:
 * everything except the four relation arrays, which don't share `Game`'s
 * own shape (full lookup objects, not ids) and are left for the following
 * invalidate/refetch to settle. */
function patchGame(game: Game, input: GameInput): Game {
  return {
    ...game,
    title: input.title,
    status: input.status,
    position: input.position,
    score: input.score ?? null,
    notes: input.notes ?? null,
    cover_image_url: input.cover_image_url ?? null,
    cover_focal_x: input.cover_focal_x ?? null,
    cover_focal_y: input.cover_focal_y ?? null,
    cover_zoom: input.cover_zoom ?? null,
    release_date: input.release_date ?? null,
    release_date_tbd: !input.release_date && (input.release_date_tbd ?? false),
    logged_date: input.logged_date ?? null,
    platform_id: input.platform_id ?? null,
    igdb_id: input.igdb_id ?? null,
    // Only the server names an IGDB game: another one waits for its answer.
    igdb_name: (input.igdb_id ?? null) === game.igdb_id ? game.igdb_name : null,
  }
}

/** Every cached list-of-games query, regardless of filter, as opposed to a
 * single-game or stats query, which also start with `['games', ...]` but
 * hold a different shape. */
function isGamesListQuery(queryKey: readonly unknown[]) {
  return queryKey[0] === 'games' && typeof queryKey[1] === 'object'
}

export function useCreateGame() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: GameInput) => createGame(input),
    onSuccess: (_game, input) => invalidateSavedGame(queryClient, input),
  })
}

/** A drag-and-drop reorder or status change on the Dashboard board is the
 * main caller here, often several in a row (see Dashboard's duplicate-
 * position renumbering): waiting for each PUT's round trip before
 * updating the board made a drop visibly snap back to its old spot for a
 * beat before jumping to its new one. Patching the cached list immediately
 * (`onMutate`) and only rolling it back if the request actually fails is
 * what makes a drop land where it was dropped, instantly. */
export function useUpdateGame() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: GameInput }) => updateGame(id, input),
    onMutate: async ({ id, input }) => {
      // The cache write happens before `cancelQueries` is awaited, not
      // after: it has to land in the same microtask as the drop itself
      // (before dnd-kit's own drop animation samples the destination
      // card's DOM position on the next animation frame) or the ghost
      // card animates to where the card *used* to be, one frame of
      // flicker before the real card jumps under it.
      const previous = queryClient.getQueriesData<Game[]>({ predicate: (query) => isGamesListQuery(query.queryKey) })
      queryClient.setQueriesData<Game[]>({ predicate: (query) => isGamesListQuery(query.queryKey) }, (games) =>
        games?.map((game) => (game.id === id ? patchGame(game, input) : game)),
      )
      await queryClient.cancelQueries({ queryKey: ['games'] })
      return { previous }
    },
    onError: (_err, _vars, context) => {
      context?.previous.forEach(([queryKey, games]) => queryClient.setQueryData(queryKey, games))
    },
    onSuccess: (_game, { input }) => invalidateSavedGame(queryClient, input),
  })
}

/** Deletes a game, from wherever: the notice it leaves undoes it, from
 * Deleted, where the game is kept either way. */
export function useDeleteGame() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (game: Pick<Game, 'id' | 'title'>) => deleteGame(game.id),
    onSuccess: ({ deleted_id }, game) => {
      invalidateGames(queryClient)
      void queryClient.invalidateQueries({ queryKey: deletedKey })
      showNotice(`Deleted ${game.title}`, { label: 'Undo', run: () => restoreAndRefresh(queryClient, deleted_id) })
    },
  })
}
