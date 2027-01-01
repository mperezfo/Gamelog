import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'

import { errorMessage } from '../api/client'
import { createLookup, deleteLookup, listLookups, unlinkLookupFromIgdb, updateLookup } from '../api/lookups'
import type { Lookup, LookupInput, LookupKind } from '../types/lookup'
import { info } from '../lib/console'
import { compareNames } from '../lib/gameSort'
import type { DeletedKind } from '../types/deleted'
import { showFailure, showNotice } from '../lib/notice'
import { isLibraryEmptied } from '../lib/simulation'
import { queryKeys } from './queryKeys'
import { restoreAndRefresh } from './useDeleted'

/** Every genre, developer, publisher or platform in the signed-in account's own library, by name. */
export function useLookups(kind: LookupKind) {
  return useQuery({
    queryKey: queryKeys.lookups(kind),
    queryFn: () => listLookups(kind),
    select: import.meta.env.DEV && isLibraryEmptied() ? none : byName,
  })
}

const none = (): Lookup[] => []

function byName(lookups: Lookup[]): Lookup[] {
  return [...lookups].sort((a, b) => compareNames(a.name, b.name))
}

/** Games elsewhere reference these by id and cache their names inline, so a
 * rename or a new entry has to refresh the library too. */
function refresh(queryClient: QueryClient, kind: LookupKind) {
  void queryClient.invalidateQueries({ queryKey: queryKeys.lookups(kind) })
  void queryClient.invalidateQueries({ queryKey: queryKeys.games })
}

/** One of a kind, for the console: "genre" for genres. */
const SINGULAR: Record<LookupKind, DeletedKind> = {
  genres: 'genre',
  developers: 'developer',
  publishers: 'publisher',
  platforms: 'platform',
}

export function useCreateLookup(kind: LookupKind) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: LookupInput) => createLookup(kind, input),
    onSuccess: (_record, input) => {
      info(`Added a ${SINGULAR[kind]}`, { name: input.name })
      refresh(queryClient, kind)
    },
  })
}

export function useUpdateLookup(kind: LookupKind) {
  const queryClient = useQueryClient()

  return useMutation({
    // unlink lists IGDB ids to forget along with the edit, one request each:
    // a record rarely has more than one or two.
    mutationFn: async ({ id, input, unlink = [] }: { id: number; input: LookupInput; unlink?: number[] }) => {
      const updated = await updateLookup(kind, id, input)
      for (const igdbId of unlink) await unlinkLookupFromIgdb(kind, id, igdbId)
      return updated
    },
    onSuccess: (_record, { input }) => {
      info(`Saved a ${SINGULAR[kind]}`, { name: input.name })
      refresh(queryClient, kind)
    },
  })
}

/** Deletes a record: the notice it leaves undoes it, from Deleted, where
 * the record is kept either way (see useDeleteGame). */
export function useDeleteLookup(kind: LookupKind) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (record: { id: number; name: string }) => deleteLookup(kind, record.id),
    onSuccess: ({ deleted_id }, record) => {
      refresh(queryClient, kind)
      void queryClient.invalidateQueries({ queryKey: queryKeys.deleted })
      info(`Deleted a ${SINGULAR[kind]}`, { name: record.name })
      showNotice(`Deleted ${record.name}`, {
        label: 'Undo',
        run: () => restoreAndRefresh(queryClient, { id: deleted_id, kind: SINGULAR[kind], name: record.name }),
      })
    },
    onError: (error) => showFailure(`Not deleted. ${errorMessage(error)}`),
  })
}
