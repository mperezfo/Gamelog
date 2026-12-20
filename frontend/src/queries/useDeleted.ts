import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'

import { emptyDeleted, forgetDeleted, listDeleted, restoreDeleted } from '../api/deleted'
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

export function useRestoreDeleted() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: restoreDeleted,
    onSuccess: () => refreshAfterRestore(queryClient),
  })
}

/** Restores an item from outside any component that stays mounted, such as
 * a notice's Undo, which outlives the menu it came from. */
export async function restoreAndRefresh(queryClient: QueryClient, id: number) {
  await restoreDeleted(id)
  refreshAfterRestore(queryClient)
}

export function useForgetDeleted() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: forgetDeleted,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.deleted }),
  })
}

export function useEmptyDeleted() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: emptyDeleted,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.deleted }),
  })
}
