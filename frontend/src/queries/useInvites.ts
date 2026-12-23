import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { acceptInvite, readInvite } from '../api/invites'
import { info } from '../lib/console'
import { queryKeys, survivesSignOut } from './queryKeys'

/** Which account an invite link is for. Asked once: a link does not change
 * while its page is open, and an answer that it is used or expired is
 * final. */
export function useInvite(token: string) {
  return useQuery({
    queryKey: queryKeys.invite(token),
    queryFn: () => readInvite(token),
    enabled: token !== '',
    retry: false,
    staleTime: Infinity,
  })
}

/** Choosing the password, which signs the owner in. */
export function useAcceptInvite() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ token, password }: { token: string; password: string }) => acceptInvite(token, password),
    onSuccess: (user) => {
      info('Chose a password from an invite.', { user: user.username })
      // Whoever was signed in on this browser before is not any more, and
      // nothing they read may stay behind.
      queryClient.removeQueries({ predicate: (query) => !survivesSignOut(query) })
      queryClient.setQueryData(queryKeys.session, user)
    },
  })
}
