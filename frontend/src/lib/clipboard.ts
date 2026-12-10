/** Puts `text` on the clipboard. The Clipboard API only exists over HTTPS
 * (or on localhost), so a server reached by its address on the local
 * network falls back to the old way, through a field selected for the
 * moment. */
export async function copyText(text: string) {
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(text)
    return
  }
  const field = document.createElement('textarea')
  field.value = text
  field.setAttribute('readonly', '')
  field.style.position = 'fixed'
  field.style.opacity = '0'
  document.body.append(field)
  field.select()
  document.execCommand('copy')
  field.remove()
}
