/** Puts `text` on the clipboard. The Clipboard API only exists over HTTPS
 * (or on localhost), so a server reached by its address on the local
 * network falls back to the old way, through a field selected for the
 * moment. That field goes beside whatever has focus, and focus goes back
 * to it afterwards: a menu over a popover would otherwise see focus leave
 * for the end of the page, and the popover would close (see Popover). */
export async function copyText(text: string) {
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(text)
    return
  }
  const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const field = document.createElement('textarea')
  field.value = text
  field.setAttribute('readonly', '')
  field.style.position = 'fixed'
  field.style.opacity = '0'
  ;(focused?.parentElement ?? document.body).append(field)
  field.select()
  // iOS selects nothing with select() alone.
  field.setSelectionRange(0, text.length)
  document.execCommand('copy')
  field.remove()
  focused?.focus({ preventScroll: true })
}
