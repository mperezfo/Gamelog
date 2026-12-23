import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { createApiToken, listApiTokens, revokeApiToken } from '../api/apiTokens'
import { info } from '../lib/console'
import { queryKeys } from './queryKeys'

/** The account's API tokens. */
export function useApiTokens() {
  return useQuery({ queryKey: queryKeys.apiTokens, queryFn: listApiTokens })
}

export function useCreateApiToken() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ name, readOnly, password }: { name: string; readOnly: boolean; password: string }) =>
      createApiToken(name, readOnly, password),
    onSuccess: (_token, { name, readOnly }) => {
      info('Created an API token.', { name, access: readOnly ? 'read-only' : 'read-write' })
      void queryClient.invalidateQueries({ queryKey: queryKeys.apiTokens })
    },
  })
}

export function useRevokeApiToken() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: revokeApiToken,
    onSuccess: () => {
      info('Revoked an API token.')
      void queryClient.invalidateQueries({ queryKey: queryKeys.apiTokens })
    },
  })
}
