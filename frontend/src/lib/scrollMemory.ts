/** Where each page was scrolled to as it was left, by its history entry
 * (`location.key`), for Back and Forward to put it back there. In memory:
 * after a reload, useReloadScroll does that instead. */
const positions = new Map<string, number>()

export function rememberScroll(key: string, top: number) {
  positions.set(key, top)
}

export function recalledScroll(key: string): number | undefined {
  return positions.get(key)
}

/** How long to keep trying while the page's content comes in. */
const RESTORE_MS = 2000

/**
 * Scrolls `element` to `top`. A page coming back may not have all of its
 * content yet (a list still loading), and be too short to get there: then
 * it keeps at it as the content grows, until it gets there, the user scrolls
 * or presses something, or a moment has passed.
 */
export function restoreScroll(element: HTMLElement, top: number) {
  element.scrollTop = top
  if (reached()) return

  function reached() {
    return Math.abs(element.scrollTop - top) <= 1
  }

  const observer = new ResizeObserver(() => {
    element.scrollTop = top
    if (reached()) stop()
  })
  for (const child of element.children) observer.observe(child)
  const timer = setTimeout(stop, RESTORE_MS)
  const interactions = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const
  for (const type of interactions) window.addEventListener(type, stop, { capture: true, passive: true })

  function stop() {
    observer.disconnect()
    clearTimeout(timer)
    for (const type of interactions) window.removeEventListener(type, stop, { capture: true })
  }
}
