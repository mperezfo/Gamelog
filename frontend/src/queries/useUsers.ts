import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { errorMessage } from '../api/client'
import { createUser, deleteUser, listUsers, newInviteLink, renameUser, resetUserPassword, unlockUser } from '../api/users'
import { info } from '../lib/console'
import { showFailure } from '../lib/notice'
import { queryKeys } from './queryKeys'

/** How often the list is read again while an account in it is locked, so
 * that a lock that runs out stops showing soon after. */
const LOCKED_REFETCH_MS = 30_000

/** Every account. Admin only, like the endpoint behind it. */
export function useUsers() {
  return useQuery({
    queryKey: queryKeys.users,
    queryFn: listUsers,
    refetchInterval: (query) => (query.state.data?.some((user) => user.locked_until) ? LOCKED_REFETCH_MS : false),
  })
}

export function useCreateUser() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ username, password }: { username: string; password: string }) =>
      createUser(username, password),
    onSuccess: (_account, { username, password }) => {
      info('Created an account', { user: username, sign_in: password ? 'password' : 'invite link' })
      void queryClient.invalidateQueries({ queryKey: queryKeys.users })
    },
  })
}

export function useNewInviteLink() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: newInviteLink,
    onSuccess: (_invite, id) => {
      info('Created a new invite link', { account: id })
      void queryClient.invalidateQueries({ queryKey: queryKeys.users })
    },
    onError: (error) => showFailure(`Link not created. ${errorMessage(error)}`),
  })
}

export function useDeleteUser() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: deleteUser,
    onSuccess: (_result, id) => {
      info('Deleted an account', { account: id })
      void queryClient.invalidateQueries({ queryKey: queryKeys.users })
    },
  })
}

export function useRenameUser() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, username }: { id: number; username: string }) => renameUser(id, username),
    onSuccess: (_user, { id, username }) => {
      info('Renamed an account', { account: id, user: username })
      void queryClient.invalidateQueries({ queryKey: queryKeys.users })
    },
  })
}

export function useResetUserPassword() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, password }: { id: number; password: string }) =>
      resetUserPassword(id, password),
    // A new password lifts the account's lock too.
    onSuccess: (_result, { id }) => {
      info("Reset an account's password", { account: id })
      void queryClient.invalidateQueries({ queryKey: queryKeys.users })
    },
  })
}

export function useUnlockUser() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: unlockUser,
    onSuccess: (_result, id) => {
      info('Unlocked an account', { account: id })
      void queryClient.invalidateQueries({ queryKey: queryKeys.users })
    },
    onError: (error) => showFailure(`Not unlocked. ${errorMessage(error)}`),
  })
}
