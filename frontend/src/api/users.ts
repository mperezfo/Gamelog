import type { Account, CreatedAccount, Invite, User } from '../types/auth'
import { apiFetch, apiSend } from './client'

/** The admin's account management. Every call here needs an admin session. */

export function listUsers(): Promise<Account[]> {
  return apiFetch<Account[]>('/users')
}

/** No password creates the account with an invite link instead. */
export function createUser(username: string, password: string): Promise<CreatedAccount> {
  return apiSend<CreatedAccount>('/users', 'POST', password ? { username, password } : { username })
}

/** A new invite link for an account with no password yet, in place of the
 * one it had. */
export function newInviteLink(id: number): Promise<Invite> {
  return apiSend<Invite>(`/users/${id}/invite`, 'POST', {})
}

/** The address an invite link opens. The token goes after a #, which a
 * browser never sends anywhere, so that it stays out of every log. */
export function inviteLink(token: string): string {
  return `${window.location.origin}/invite#${token}`
}

export function deleteUser(id: number): Promise<void> {
  return apiFetch<void>(`/users/${id}`, { method: 'DELETE' })
}

/** Changes the name an account signs in with. Its sessions stay open. */
export function renameUser(id: number, username: string): Promise<User> {
  return apiSend<User>(`/users/${id}/username`, 'PUT', { username })
}

export function resetUserPassword(id: number, password: string): Promise<void> {
  return apiSend<void>(`/users/${id}/password`, 'PUT', { password })
}

/** Lifts the lock failed logins put on an account, from every address. */
export function unlockUser(id: number): Promise<void> {
  return apiFetch<void>(`/users/${id}/lock`, { method: 'DELETE' })
}
