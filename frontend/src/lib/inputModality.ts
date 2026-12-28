import { HALF_PAGE_DOWN, HALF_PAGE_UP, ROW_END, ROW_START } from './keyboard'

/** The keys that move focus about. Anything else, a modifier on its own
 * above all, says nothing about whether the person is finding their way
 * around with the keyboard. */
const NAVIGATION_KEYS = new Set([
  ...['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'],
  ...[HALF_PAGE_UP, HALF_PAGE_DOWN, ROW_START, ROW_END],
])

/**
 * Marks `<html>` with `data-input="keyboard"` while focus is being moved
 * with the keyboard, and takes the mark off again at the first press of a
 * mouse, pen or finger. index.css only draws focus rings under that mark.
 *
 * `:focus-visible` alone is not enough: Chromium starts matching it on
 * whatever is focused at any key at all, so a button that was clicked lit
 * up its ring as soon as Super, Ctrl or Alt+Tab was pressed, and stayed lit.
 *
 * One listener pair for the whole app, like installScrollbarFade.
 */
export function installInputModality(): void {
  const root = document.documentElement

  function handleKeyDown(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey || !NAVIGATION_KEYS.has(event.key)) return
    root.dataset.input = 'keyboard'
  }

  function handlePointerDown() {
    delete root.dataset.input
  }

  document.addEventListener('keydown', handleKeyDown, true)
  document.addEventListener('pointerdown', handlePointerDown, true)
}

/**
 * Marks `<html>` with `data-pointer="resting"` until the pointer is used
 * again. Moving about with the keyboard changes what is under it: it is not
 * drawn, nor do the rows that go past light up as if it were on its way
 * through them (see index.css).
 */
export function ignoreRestingPointer(): void {
  const root = document.documentElement
  if (root.dataset.pointer) return
  root.dataset.pointer = 'resting'
  let at: { x: number; y: number } | undefined
  const listeners = new AbortController()
  const { signal } = listeners

  function handleUse() {
    delete root.dataset.pointer
    listeners.abort()
  }

  function handlePointerMove(event: PointerEvent) {
    // The browser sends one as the page scrolls, too, from the same place.
    at ??= { x: event.screenX - event.movementX, y: event.screenY - event.movementY }
    if (event.screenX !== at.x || event.screenY !== at.y) handleUse()
  }

  document.addEventListener('pointermove', handlePointerMove, { signal })
  document.addEventListener('pointerdown', handleUse, { signal, capture: true })
  document.addEventListener('wheel', handleUse, { signal, passive: true })
  // Back in the window, it is where it was left, and may not have moved.
  window.addEventListener('blur', handleUse, { signal })
}
