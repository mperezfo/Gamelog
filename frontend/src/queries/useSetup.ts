import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { getSetupStatus, runSetup } from '../api/auth'
import { MIN_PASSWORD } from '../types/auth'
import { queryKeys } from './queryKeys'

/** Whether the deployment is still waiting for its admin account. */
export function useSetupStatus() {
  return useQuery({
    queryKey: queryKeys.setup,
    queryFn: getSetupStatus,
    // It can only go from pending to done, once, in this browser's lifetime.
    staleTime: Infinity,
    retry: 1,
  })
}

/** The shortest a new password can be on this deployment. */
export function usePasswordMinLength() {
  return useSetupStatus().data?.password_min_length ?? MIN_PASSWORD
}

/** Creates the admin account and signs in as it. */
export function useRunSetup() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: runSetup,
    onSuccess: (user) => {
      queryClient.setQueryData(queryKeys.session, user)
      void queryClient.invalidateQueries({ queryKey: queryKeys.setup })
    },
  })
}
