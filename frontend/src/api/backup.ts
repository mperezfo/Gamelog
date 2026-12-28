import type { ScheduledBackups } from '../types/backup'
import { apiBlob, apiFetch, TRANSFER_TIMEOUT_MS, type DownloadProgress } from './client'

/** Downloads a full account backup (library, catalogues, profile,
 * preferences and every image they use) as a .zip. */
export function exportBackup(onProgress?: DownloadProgress): Promise<Blob> {
  return apiBlob('/backup', TRANSFER_TIMEOUT_MS, onProgress)
}

/** Restores a full account backup. Replaces the library and the profile,
 * ends every session the account had including this one, and requires
 * changing the password before anything else works. */
export async function importBackup(file: File): Promise<void> {
  const form = new FormData()
  form.append('file', file)
  // No Content-Type here: the browser sets the multipart boundary itself
  // when the body is a FormData.
  await apiFetch('/backup', { method: 'POST', body: form }, TRANSFER_TIMEOUT_MS)
}

/** Whether the server takes backups on its own, and the account's it keeps. */
export function listScheduledBackups(): Promise<ScheduledBackups> {
  return apiFetch<ScheduledBackups>('/backup/scheduled')
}

/** Where the scheduled backup of a day downloads from: a plain link, so
 * that the browser shows its own progress for a file this large. */
export function scheduledBackupUrl(date: string): string {
  return `/api/backup/scheduled/${date}`
}

/** Where a backup the admin made downloads from, a plain link for the same
 * reason. */
export function adminBackupUrl(id: string): string {
  return `/api/backup/by-admin/${id}`
}

/** Where the copy of the account taken before its last restore downloads
 * from, a plain link for the same reason. */
export const COPY_BEFORE_RESTORE_URL = '/api/backup/before-restore'

