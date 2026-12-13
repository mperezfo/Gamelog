import type { ImportReport, ScheduledBackups } from '../types/backup'
import { apiBlob, apiFetch, TRANSFER_TIMEOUT_MS, type DownloadProgress } from './client'

/** Downloads a full account backup (library, catalogues, profile, password
 * and every image they use) as a .zip. */
export function exportBackup(onProgress?: DownloadProgress): Promise<Blob> {
  return apiBlob('/backup', undefined, TRANSFER_TIMEOUT_MS, onProgress)
}

/** Restores a full account backup. Replaces the library and the profile,
 * ends every session the account had including this one, and requires
 * changing the password before anything else works. */
export function importBackup(file: File): Promise<ImportReport> {
  const form = new FormData()
  form.append('file', file)
  // No Content-Type here: the browser sets the multipart boundary itself
  // when the body is a FormData.
  return apiFetch<ImportReport>('/backup', { method: 'POST', body: form }, TRANSFER_TIMEOUT_MS)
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
