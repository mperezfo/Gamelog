import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { countRecoveryCodes, deleteRecoveryCodes, generateRecoveryCodes, recoverAccount } from '../api/recovery'
import { info } from '../lib/console'
import { queryKeys } from './queryKeys'

export function useRecoveryCodesLeft() {
  return useQuery({ queryKey: queryKeys.recoveryCodes, queryFn: countRecoveryCodes })
}

export function useGenerateRecoveryCodes() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: generateRecoveryCodes,
    onSuccess: ({ codes }) => {
      info('Made new recovery codes. The old ones no longer work.', { count: codes.length })
      void queryClient.invalidateQueries({ queryKey: queryKeys.recoveryCodes })
    },
  })
}

export function useDeleteRecoveryCodes() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: deleteRecoveryCodes,
    onSuccess: () => {
      info('Deleted the recovery codes.')
      void queryClient.invalidateQueries({ queryKey: queryKeys.recoveryCodes })
    },
  })
}

/** Getting back in with a code, which signs the account in. */
export function useRecoverAccount() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ username, code, password }: { username: string; code: string; password: string }) =>
      recoverAccount(username, code, password),
    onSuccess: (user) => {
      info('Signed in with a recovery code.', { user: user.username })
      queryClient.setQueryData(queryKeys.session, user)
    },
  })
}
