import { EASE_MOVE, MOVE_MS } from './motion'

/** How much wider it gets at most, in pixels. */
const MOST = 12

/** Lets an element give a little under a pinch that opens nothing, less and
 * less the farther the fingers spread, so that the gesture is felt. `spread`
 * is how many times farther apart they are than at first. */
export function stretch(element: HTMLElement, spread: number) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const share = 1 - Math.exp(2 * (1 - Math.max(1, spread)))
  element.style.scale = String(1 + (MOST * share) / element.offsetWidth)
}

/** Back to its size, once let go. */
export function unstretch(element: HTMLElement) {
  const { scale } = element.style
  if (!scale) return
  element.style.scale = ''
  element.animate([{ scale }, {}], { duration: MOVE_MS, easing: EASE_MOVE })
}
