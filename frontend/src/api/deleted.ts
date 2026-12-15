import type { DeletedList } from '../types/deleted'
import { apiFetch } from './client'

/** Deleted games and records, most recently deleted first. */
export function listDeleted(): Promise<DeletedList> {
  return apiFetch<DeletedList>('/deleted')
}

/** Puts one back in the library. Refused (409) while its title or name is
 * taken, saying which. */
export function restoreDeleted(id: number): Promise<void> {
  return apiFetch<void>(`/deleted/${id}/restore`, { method: 'POST' })
}

/** Deletes one for good. */
export function forgetDeleted(id: number): Promise<void> {
  return apiFetch<void>(`/deleted/${id}`, { method: 'DELETE' })
}

/** Deletes them all for good. */
export function emptyDeleted(): Promise<void> {
  return apiFetch<void>('/deleted', { method: 'DELETE' })
}
