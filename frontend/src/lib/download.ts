/** Hands a file to the browser to save, by a link to it clicked away from
 * sight. */
function save(href: string, filename: string) {
  const link = document.createElement('a')
  link.href = href
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
}

/** Saves the file at `url` (one of the app's own, so same-origin) under
 * `name`, with the extension the stored file has. */
export function downloadFile(url: string, name: string) {
  const extension = new URL(url, window.location.origin).pathname.match(/\.\w+$/)?.[0] ?? ''
  // Without the characters a file system rejects.
  save(url, `${name.replace(/[\\/:*?"<>|]+/g, '').trim() || 'cover'}${extension}`)
}

/** Saves what the app made or downloaded itself (a CSV, a backup). */
export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  save(url, filename)
  // Not at once: Firefox may not have started reading it yet.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
