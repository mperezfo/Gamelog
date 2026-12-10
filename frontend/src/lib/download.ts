/** Saves the file at `url` (one of the app's own, so same-origin) under
 * `name`, with the extension the stored file has. */
export function downloadFile(url: string, name: string) {
  const extension = new URL(url, window.location.origin).pathname.match(/\.\w+$/)?.[0] ?? ''
  const link = document.createElement('a')
  link.href = url
  // Without the characters a file system rejects.
  link.download = `${name.replace(/[\\/:*?"<>|]+/g, '').trim() || 'cover'}${extension}`
  document.body.append(link)
  link.click()
  link.remove()
}
