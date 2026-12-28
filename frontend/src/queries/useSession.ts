import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { changePassword, getCurrentUser, login, logout, updatePreferences, updateProfile } from '../api/auth'
import { errorMessage } from '../api/client'
import { info, warn, type Fields } from '../lib/console'
import { showFailure } from '../lib/notice'
import { DEFAULT_PREFERENCES, type Preferences, type User } from '../types/auth'
import { queryKeys } from './queryKeys'

/**
 * The account the browser is signed in as, or null.
 *
 * It is the first thing the application asks and what it decides between the
 * login screen and the application itself on. The session is long-lived and
 * seldom ends elsewhere, so there is nothing to poll for: the first request
 * the server refuses for it has this asked again (see App).
 */
export function useSession() {
  const queryClient = useQueryClient()

  return useQuery<User | null>({
    queryKey: queryKeys.session,
    // An account this browser had, the server no longer has a session for:
    // it expired, or the password was changed or the account restored
    // elsewhere. Signing out here never asks, so it is never this.
    queryFn: async () => {
      const before = queryClient.getQueryData<User | null>(queryKeys.session)
      const user = await getCurrentUser()
      if (before && !user) warn('The session ended', { user: before.username })
      return user
    },
    staleTime: Infinity,
    retry: 1,
  })
}

/** Signs in and puts the account straight into the cache. */
export function useLogin() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ username, password }: { username: string; password: string }) =>
      login(username, password),
    // Nothing read as a previous account is left by then: Gate drops it
    // whenever nobody is signed in.
    onSuccess: (user) => queryClient.setQueryData(queryKeys.session, user),
  })
}

/** Signs out. Nobody signed in is what switches the app to the login
 * screen, and what makes Gate clear everything read while signed in, once
 * the screens that read it are gone. */
export function useLogout() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: logout,
    onSuccess: () => {
      info('Signed out')
      queryClient.setQueryData(queryKeys.session, null)
    },
    onError: (error) => showFailure(`Not signed out. ${errorMessage(error)}`),
  })
}

/** One of the signed-in account's preferences, or its default while the
 * account is still loading or nobody is signed in. */
export function usePreference<K extends keyof Preferences>(key: K): Preferences[K] {
  const session = useSession()
  return session.data?.[key] ?? DEFAULT_PREFERENCES[key]
}

/** Keys the preference updates, to tell whether another is on its way. */
const preferencesKey = [...queryKeys.session, 'preferences'] as const

/** Changes some of the display preferences, sending only those: the rest
 * stay as the account has them. They travel with the account, so this is
 * what keeps them in sync across devices and lets them ride along with the
 * rest of a backup.
 *
 * A change shows straight away, so that the next one, made before the
 * server has answered, builds on it, and is undone if the server refuses
 * it. The account the server answers with only replaces it once no other
 * change is on its way, which it would not carry yet. */
export function useUpdatePreferences() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationKey: preferencesKey,
    mutationFn: (changes: Partial<Preferences>) => updatePreferences(changes),
    onMutate: async (changes) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.session, exact: true })
      const previous = queryClient.getQueryData<User | null>(queryKeys.session)
      if (previous) queryClient.setQueryData<User>(queryKeys.session, { ...previous, ...changes })
      // Only what this one changes, or another change made meanwhile would be
      // undone with it.
      return previous && Object.fromEntries(Object.keys(changes).map((key) => [key, previous[key as keyof User]]))
    },
    onError: (error, _changes, previous) => {
      queryClient.setQueryData<User | null>(queryKeys.session, (user) => user && { ...user, ...previous })
      // Said here, since preferences change from many places, and the palette
      // is gone by the time the server answers.
      showFailure(`Not saved. ${errorMessage(error)}`)
    },
    onSuccess: (user, changes) => {
      info('Saved a preference', preferenceFields(changes))
      if (queryClient.isMutating({ mutationKey: preferencesKey }) <= 1) queryClient.setQueryData(queryKeys.session, user)
    },
  })
}

/** Preferences as key=value for the console: a list as its items, joined. */
function preferenceFields(changes: Partial<Preferences>): Fields {
  return Object.fromEntries(
    Object.entries(changes).map(([key, value]) => [key, Array.isArray(value) ? value.join(',') || '(none)' : String(value)]),
  )
}

/** Changes your name and/or profile picture, shown throughout the application. */
export function useUpdateProfile() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ name, avatarUrl }: { name: string; avatarUrl: string | null }) =>
      updateProfile(name, avatarUrl),
    onSuccess: (user) => {
      info('Saved the profile', { name: user.name || '(none)', picture: user.avatar_url ? 'yes' : 'no' })
      queryClient.setQueryData(queryKeys.session, user)
    },
  })
}

/** Replaces your own password, which ends every other session. */
export function useChangePassword() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ current, next }: { current: string; next: string }) =>
      changePassword(current, next),
    // The answer carries a fresh session, so this browser stays signed in.
    onSuccess: (user) => {
      info('Changed the password and ended the other sessions')
      queryClient.setQueryData(queryKeys.session, user)
    },
  })
}
