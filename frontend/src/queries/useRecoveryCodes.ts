import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { countRecoveryCodes, deleteRecoveryCodes, generateRecoveryCodes, recoverAccount } from '../api/recovery'
import { queryKeys } from './queryKeys'

export function useRecoveryCodesLeft() {
  return useQuery({ queryKey: queryKeys.recoveryCodes, queryFn: countRecoveryCodes })
}

export function useGenerateRecoveryCodes() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: generateRecoveryCodes,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.recoveryCodes }),
  })
}

export function useDeleteRecoveryCodes() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: deleteRecoveryCodes,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.recoveryCodes }),
  })
}

/** Getting back in with a code, which signs the account in. */
export function useRecoverAccount() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ username, code, password }: { username: string; code: string; password: string }) =>
      recoverAccount(username, code, password),
    onSuccess: (user) => queryClient.setQueryData(queryKeys.session, user),
  })
}
