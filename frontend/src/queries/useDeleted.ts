import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'

import { errorMessage } from '../api/client'
import { emptyDeleted, forgetDeleted, listDeleted, restoreDeleted } from '../api/deleted'
import { info } from '../lib/console'
import { showFailure } from '../lib/notice'
import type { DeletedItem } from '../types/deleted'
import { LOOKUP_KINDS } from '../types/lookup'
import { queryKeys } from './queryKeys'

/** What has been deleted and can be restored. */
export function useDeleted() {
  return useQuery({ queryKey: queryKeys.deleted, queryFn: listDeleted })
}

/** Restoring brings back a game or a record, and with a game the records it
 * names that were deleted after it: every list may have changed. */
function refreshAfterRestore(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: queryKeys.deleted })
  void queryClient.invalidateQueries({ queryKey: queryKeys.games })
  for (const kind of LOOKUP_KINDS) {
    void queryClient.invalidateQueries({ queryKey: queryKeys.lookups(kind) })
  }
}

/** An item in Deleted, as much of it as the console names. */
type Named = Pick<DeletedItem, 'id' | 'kind' | 'name'>

/** Says a restore in the console, as "Restored a game". */
function logRestore(item: Named) {
  info(`Restored a ${item.kind}`, { [item.kind === 'game' ? 'title' : 'name']: item.name })
}

export function useRestoreDeleted() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (item: Named) => restoreDeleted(item.id),
    onSuccess: (_result, item) => {
      logRestore(item)
      refreshAfterRestore(queryClient)
    },
    onError: (error) => showFailure(`Not restored. ${errorMessage(error)}`),
  })
}

/** Restores an item from outside any component that stays mounted, such as
 * a notice's Undo, which outlives the menu it came from. */
export async function restoreAndRefresh(queryClient: QueryClient, item: Named) {
  await restoreDeleted(item.id)
  logRestore(item)
  refreshAfterRestore(queryClient)
}

export function useForgetDeleted() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (item: Named) => forgetDeleted(item.id),
    onSuccess: (_result, item) => {
      info(`Deleted a ${item.kind} for good`, { [item.kind === 'game' ? 'title' : 'name']: item.name })
      void queryClient.invalidateQueries({ queryKey: queryKeys.deleted })
    },
  })
}

export function useEmptyDeleted() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: emptyDeleted,
    onSuccess: () => {
      info('Emptied the Deleted section')
      void queryClient.invalidateQueries({ queryKey: queryKeys.deleted })
    },
  })
}
