import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'

import { createGame, deleteGame, getGame, listGames, updateGame } from '../api/games'
import { info } from '../lib/console'
import { showNotice } from '../lib/notice'
import { isLibraryEmptied } from '../lib/simulation'
import { queryKeys } from './queryKeys'
import { restoreAndRefresh } from './useDeleted'
import type { Game, GameChanges, GameInput } from '../types/game'


/** The whole library, which every page filters and sorts for itself. */
export function useGames() {
  return useQuery({
    queryKey: queryKeys.library,
    queryFn: listGames,
    select: import.meta.env.DEV && isLibraryEmptied() ? none : undefined,
  })
}

const none = (): Game[] => []

/** The whole library as it was last fetched, if it has been, without
 * fetching it. */
export function cachedLibrary(queryClient: QueryClient): Game[] | undefined {
  return queryClient.getQueryData<Game[]>(queryKeys.library)
}

/** ref is a game's numeric id or its slug.
 *
 * The library list already holds every game in the same shape, so a game
 * starts from its copy there: it opens at once, and also when the server
 * cannot be reached and the game was never opened on this device. */
export function useGame(ref: number | string | undefined) {
  const queryClient = useQueryClient()

  return useQuery({
    queryKey: queryKeys.game(ref ?? ''),
    queryFn: () => getGame(ref as number | string),
    enabled: ref !== undefined,
    initialData: () =>
      queryClient
        .getQueryData<Game[]>(queryKeys.library)
        ?.find((game) => game.slug === ref || String(game.id) === String(ref)),
    // As old as the list it came from, so it is refetched as soon as that
    // would have been.
    initialDataUpdatedAt: () => queryClient.getQueryState(queryKeys.library)?.dataUpdatedAt,
  })
}

/** Invalidates every games query: any filter, any stats, any single game. */
function invalidateGames(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: queryKeys.games })
}

/** After a save. One that created genres, developers, publishers or a
 * platform along with the game (see GameInput's new_developers), or linked them to IGDB,
 * changed those lists too; the rest, a drag on the Dashboard's board above
 * all, leave them alone and do not refetch them. */
function invalidateSavedGame(queryClient: ReturnType<typeof useQueryClient>, input: GameInput) {
  invalidateGames(queryClient)
  invalidateCreatedLookups(queryClient, input)
}

/** The lists a save created records in, or linked to IGDB. */
function invalidateCreatedLookups(queryClient: ReturnType<typeof useQueryClient>, input: GameChanges) {
  // The form shows a game's genres from this list, so a genre created with
  // it would be missing from the game until the list caught up.
  if (input.new_genres?.length) {
    void queryClient.invalidateQueries({ queryKey: queryKeys.lookups('genres') })
  }
  if (input.new_developers?.length || input.developer_links?.length) {
    void queryClient.invalidateQueries({ queryKey: queryKeys.lookups('developers') })
  }
  if (input.new_publishers?.length || input.publisher_links?.length) {
    void queryClient.invalidateQueries({ queryKey: queryKeys.lookups('publishers') })
  }
  if (input.new_platform || input.platform_link) {
    void queryClient.invalidateQueries({ queryKey: queryKeys.lookups('platforms') })
  }
}

/** The fields that a game and its changes have in common. The other changes are
 * ids and names of genres, companies and platforms, while a game has the full
 * objects: those are updated by the refetch that follows a save. */
const SHARED_FIELDS = [
  'title',
  'status',
  'position',
  'score',
  'notes',
  'cover_image_url',
  'cover_focal_x',
  'cover_focal_y',
  'cover_zoom',
  'release_date',
  'release_date_tbd',
  'logged_date',
  'platform_id',
  'igdb_id',
] as const satisfies (keyof Game & keyof GameChanges)[]

/** The game with the changes to SHARED_FIELDS already applied, to show until
 * the refetch that follows a save. */
function patchGame(game: Game, changes: GameChanges): Game {
  const sent = SHARED_FIELDS.filter((field) => field in changes)
  return {
    ...game,
    ...Object.fromEntries(sent.map((field) => [field, changes[field]])),
    // Only the server names an IGDB game: another one waits for its answer.
    igdb_name: 'igdb_id' in changes && changes.igdb_id !== game.igdb_id ? null : game.igdb_name,
  }
}

export function useCreateGame() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: GameInput) => createGame(input),
    onSuccess: (game, input) => {
      info('Added a game', { title: game.title, status: game.status })
      invalidateSavedGame(queryClient, input)
    },
  })
}

/** Every game save, so that saves in a row can tell whether they are the
 * last one. */
const updateGameKey = [...queryKeys.games, 'update'] as const

/** A drag-and-drop reorder or status change on the Dashboard board is the
 * main caller here, often several in a row (see the renumbering in
 * LibraryBoard). The cached list is patched at once (`onMutate`) and only
 * rolled back if the request fails, so that the board does not wait for
 * the server's answer, which put a dropped card back in its old place for
 * a moment.
 *
 * Saves in a row refresh the games once, after the last one: a refresh
 * landing between two of them would put the cards not saved yet back where
 * they were, for a moment. A failed save rolls back its own game only, not
 * the ones saved alongside it. */
export function useUpdateGame() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationKey: updateGameKey,
    // `quiet` for a save the console need not mention: one the board makes
    // only to make room for a card dropped beside it (see LibraryBoard).
    mutationFn: ({ id, changes }: { id: number; changes: GameChanges; quiet?: boolean }) => updateGame(id, changes),
    onMutate: async ({ id, changes }) => {
      // Written before `cancelQueries` is awaited, so that it shows as
      // soon as it can. The board does not wait even for that: it shows a
      // drop in the same render (see showMoves in LibraryBoard).
      const previous = queryClient.getQueryData<Game[]>(queryKeys.library)?.find((game) => game.id === id)
      queryClient.setQueryData<Game[]>(queryKeys.library, (games) =>
        games?.map((game) => (game.id === id ? patchGame(game, changes) : game)),
      )
      await queryClient.cancelQueries({ queryKey: queryKeys.games })
      return { previous }
    },
    onError: (_err, { id }, context) => {
      const previous = context?.previous
      if (!previous) return
      queryClient.setQueryData<Game[]>(queryKeys.library, (games) =>
        games?.map((game) => (game.id === id ? previous : game)),
      )
    },
    onSuccess: (game, { changes, quiet }, context) => {
      if (!quiet) logSave(game, changes, context?.previous)
    },
    onSettled: (_game, _error, { changes }) => {
      invalidateCreatedLookups(queryClient, changes)
      // This save still counts among the pending ones.
      if (queryClient.isMutating({ mutationKey: updateGameKey }) <= 1) invalidateGames(queryClient)
    },
  })
}

/** Says a save in the console: a change of status is a move on the
 * Dashboard's board, or a status picked in the form; a change of position
 * alone, a card dragged up or down its column. */
function logSave(game: Game, changes: GameChanges, previous: Game | undefined) {
  if (previous && changes.status && changes.status !== previous.status) {
    info('Moved a game', { title: game.title, from: previous.status, to: game.status })
  } else if (previous && changes.position !== undefined && changes.position !== previous.position) {
    info('Reordered a game', { title: game.title, status: game.status })
  } else {
    info('Saved a game', { title: game.title, status: game.status })
  }
}

/** Deletes a game, from wherever: the notice it leaves undoes it, from
 * Deleted, where the game is kept either way. */
export function useDeleteGame() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (game: Pick<Game, 'id' | 'title'>) => deleteGame(game.id),
    onSuccess: ({ deleted_id }, game) => {
      invalidateGames(queryClient)
      void queryClient.invalidateQueries({ queryKey: queryKeys.deleted })
      info('Deleted a game', { title: game.title })
      showNotice(`Deleted ${game.title}`, {
        label: 'Undo',
        run: () => restoreAndRefresh(queryClient, { id: deleted_id, kind: 'game', name: game.title }),
      })
    },
  })
}
