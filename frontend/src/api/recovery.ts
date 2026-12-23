import type { User } from '../types/auth'
import { apiFetch, apiSend } from './client'

/** How many unused recovery codes the account has. */
export function countRecoveryCodes(): Promise<{ left: number }> {
  return apiFetch<{ left: number }>('/auth/recovery-codes')
}

/** New codes in place of the old ones, shown this once. */
export function generateRecoveryCodes(password: string): Promise<{ codes: string[] }> {
  return apiSend<{ codes: string[] }>('/auth/recovery-codes', 'POST', { password })
}

/** Deletes every code the account has. */
export function deleteRecoveryCodes(): Promise<void> {
  return apiFetch<void>('/auth/recovery-codes', { method: 'DELETE' })
}

/** Spends a code to give the account a new password, and signs it in. */
export function recoverAccount(username: string, code: string, password: string): Promise<User> {
  return apiSend<User>('/auth/recover', 'POST', { username, code, password })
}
