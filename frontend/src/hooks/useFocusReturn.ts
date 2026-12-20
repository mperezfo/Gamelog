import { useState } from 'react'

/**
 * Where focus goes back to when a popover closes from the keyboard: to
 * whatever had it as the popover opened. That is its own button when the
 * button opened it, and the button gets focus back, as ever; but a popover
 * opened from elsewhere (the command palette, say) goes back to where focus
 * was then, or to nothing, rather than leaving its button ringed as if it
 * had been picked.
 */
export function useFocusReturn(open: boolean) {
  // Read as the popover opens, before anything in it takes focus.
  const [opened, setOpened] = useState<{ open: boolean; from: Element | null }>({ open, from: null })
  if (open !== opened.open) setOpened({ open, from: open ? document.activeElement : null })

  return function returnFocus(trigger: HTMLElement | null) {
    const { from } = opened
    if (!from || from === trigger || trigger?.contains(from)) trigger?.focus()
    else if (from instanceof HTMLElement && from !== document.body && from.isConnected) from.focus({ preventScroll: true })
    else if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }
}
