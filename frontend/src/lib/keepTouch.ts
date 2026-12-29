/** Keeps the moves of a finger that began on `element` from the browser, where
 * there is nothing to scroll. Chrome takes them for a scroll even so, with
 * `touch-action: none` too, and the next tap for what stops it: it comes to
 * nothing. Returns what undoes it. */
export function keepTouch(element: HTMLElement): () => void {
  function handleMove(event: TouchEvent) {
    if (event.cancelable) event.preventDefault()
  }
  element.addEventListener('touchmove', handleMove, { passive: false })
  return () => element.removeEventListener('touchmove', handleMove)
}
