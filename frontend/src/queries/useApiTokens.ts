import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { createApiToken, listApiTokens, revokeApiToken, updateApiToken } from '../api/apiTokens'
import { info } from '../lib/console'
import { tokenAccess } from '../lib/tokenAccess'
import type { NewApiToken, TokenAccessChange } from '../types/apiToken'
import { queryKeys } from './queryKeys'

/** The account's API tokens. */
export function useApiTokens() {
  return useQuery({ queryKey: queryKeys.apiTokens, queryFn: listApiTokens })
}

export function useCreateApiToken() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (token: NewApiToken) => createApiToken(token),
    onSuccess: (token) => {
      info('Created an API token', { name: token.name, for: token.assistant ? 'assistant' : 'script', access: tokenAccess(token) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.apiTokens })
    },
  })
}

/** Changes what a token can do. */
export function useUpdateApiToken() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, change }: { id: number; change: TokenAccessChange }) => updateApiToken(id, change),
    onSuccess: (token) => {
      info('Changed the permissions of an API token', { name: token.name, access: tokenAccess(token) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.apiTokens })
    },
  })
}

export function useRevokeApiToken() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: revokeApiToken,
    onSuccess: () => {
      info('Revoked an API token')
      void queryClient.invalidateQueries({ queryKey: queryKeys.apiTokens })
    },
  })
}
