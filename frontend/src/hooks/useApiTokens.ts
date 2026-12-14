import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { createApiToken, listApiTokens, revokeApiToken } from '../api/apiTokens'

const apiTokensKey = ['api-tokens'] as const

/** The account's API tokens. */
export function useApiTokens() {
  return useQuery({ queryKey: apiTokensKey, queryFn: listApiTokens })
}

export function useCreateApiToken() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ name, readOnly }: { name: string; readOnly: boolean }) => createApiToken(name, readOnly),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: apiTokensKey }),
  })
}

export function useRevokeApiToken() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: revokeApiToken,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: apiTokensKey }),
  })
}
