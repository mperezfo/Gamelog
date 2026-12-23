import type { User } from '../types/auth'
import { apiSend } from './client'

/** What the owner of an account created with an invite link does with it.
 * No session needed. */

/** Which account an invite link is for, without using it up. */
export function readInvite(token: string): Promise<{ username: string }> {
  return apiSend<{ username: string }>('/invites/read', 'POST', { token })
}

/** Gives the account its owner's password, and signs them in. */
export function acceptInvite(token: string, password: string): Promise<User> {
  return apiSend<User>('/invites/accept', 'POST', { token, password })
}
