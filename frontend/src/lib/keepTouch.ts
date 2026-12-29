import { isPageCovered, isTypingTarget } from './keyboard'

/** Whether something under the finger scrolls the way it moves. The page
 * always does, up or down: it stretches at its ends. */
function scrolls(target: Element, vertical: boolean): boolean {
  for (let node: Element | null = target; node; node = node.parentElement) {
    if (vertical && node.matches('main')) return true
    const { overflowX, overflowY } = getComputedStyle(node)
    const over = vertical ? node.scrollHeight > node.clientHeight : node.scrollWidth > node.clientWidth
    if (over && /auto|scroll/.test(vertical ? overflowY : overflowX)) return true
  }
  return false
}

/**
 * Keeps from the browser the moves of a finger where nothing scrolls, such as
 * beside a sheet or a dialog. Chrome takes them for a scroll even so, with
 * `touch-action: none` too, and the next tap for what stops it: it comes to
 * nothing. Set once, for the whole app.
 */
export function keepIdleTouches() {
  let start: { x: number; y: number } | null = null
  let idle = false
  function handleStart(event: TouchEvent) {
    const { clientX: x, clientY: y } = event.touches[0]
    start = event.touches.length === 1 ? { x, y } : null
    idle = false
  }
  function handleMove(event: TouchEvent) {
    // Told from the first move: the browser asks no more once it scrolls.
    if (start) {
      const dx = event.touches[0].clientX - start.x
      const dy = event.touches[0].clientY - start.y
      if (!dx && !dy) return
      start = null
      const target = event.target as Element
      const vertical = Math.abs(dy) > Math.abs(dx)
      // Pulled down, a page reloads in a browser.
      const reloads = vertical && dy > 0 && !isPageCovered()
      idle = !isTypingTarget(target) && !reloads && !scrolls(target, vertical)
    }
    if (idle && event.cancelable) event.preventDefault()
  }
  document.addEventListener('touchstart', handleStart, { passive: true })
  document.addEventListener('touchmove', handleMove, { passive: false })
}

/** The same for every move that began on `element`, of one finger or two.
 * Returns what undoes it. */
export function keepTouch(element: HTMLElement): () => void {
  function handleMove(event: TouchEvent) {
    if (event.cancelable) event.preventDefault()
  }
  element.addEventListener('touchmove', handleMove, { passive: false })
  return () => element.removeEventListener('touchmove', handleMove)
}
