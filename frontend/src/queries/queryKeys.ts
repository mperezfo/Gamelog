import type { Query } from '@tanstack/react-query'

import type { LookupKind } from '../types/lookup'

/**
 * Every query's key, by what it holds. A key's first part, its root, is what
 * a change invalidates (all of `games` after a rename, say) and what the
 * rules below go by.
 */
export const queryKeys = {
  session: ['session'],
  setup: ['setup'],
  health: ['health'],
  /** The library and every single game: what a change to games refreshes. */
  games: ['games'],
  library: ['games', 'list'],
  game: (ref: number | string) => ['games', 'detail', ref],
  lookups: (kind: LookupKind) => [kind],
  users: ['users'],
  apiTokens: ['api-tokens'],
  recoveryCodes: ['recovery-codes'],
  deleted: ['deleted'],
  scheduledBackups: ['backup', 'scheduled'],
  /** What IGDB and SteamGridDB answer, under this root. */
  metadata: ['metadata'],
  releaseDates: ['igdbReleaseDates'],
  /** A stored image's original size, which never changes. */
  imageSize: (url: string) => ['imageSize', url],
  /** What the covers the app draws take from its own icons and emoji. */
  fineIcon: (file: string | null) => ['fineIcon', file],
  emojiArt: (src: string | null) => ['emojiArt', src],
  /** Whom an invite link is for, by its token. */
  invite: (token: string) => ['invite', token],
} as const

function rootsOf(...keys: readonly (readonly unknown[])[]): ReadonlySet<unknown> {
  return new Set(keys.map((key) => key[0]))
}

/** What Gate observes whoever is signed in: signing out keeps these and
 * drops the rest of the account's. */
const KEPT_SIGNED_OUT = rootsOf(queryKeys.session, queryKeys.setup, queryKeys.health)

/** What makes no sense to show from the copy on the device: the API's live
 * health, the admin's account list, the API tokens and the recovery codes
 * left, which stay behind a connection, IGDB's answers, which offline could
 * not be acted on anyway, the covers' sizes, one per cover ever opened,
 * which are cheap to ask again, and an invite link, whose token is kept
 * nowhere. */
const LEFT_OFF_DEVICE = rootsOf(
  queryKeys.health,
  queryKeys.users,
  queryKeys.metadata,
  queryKeys.apiTokens,
  queryKeys.recoveryCodes,
  queryKeys.imageSize(''),
  queryKeys.invite(''),
)

/** What the copy on the device may keep showing once restored rather than
 * asking again: IGDB's release dates, kept for a day on purpose (see
 * useIgdbReleaseDates). */
const TRUSTED_FROM_DEVICE = rootsOf(queryKeys.releaseDates)

export const survivesSignOut = (query: Query) => KEPT_SIGNED_OUT.has(query.queryKey[0])
export const leftOffDevice = (query: Query) => LEFT_OFF_DEVICE.has(query.queryKey[0])
export const trustedFromDevice = (query: Query) => TRUSTED_FROM_DEVICE.has(query.queryKey[0])
