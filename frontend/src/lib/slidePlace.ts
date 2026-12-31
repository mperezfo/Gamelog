import { EASE_MOVE, MOVE_MS } from './motion'

export const MOVE_TIMING: KeyframeAnimationOptions = { duration: MOVE_MS, easing: EASE_MOVE }

/** Where an element is in the box it is laid out in. */
export interface Place {
  x: number
  y: number
}

const slides = new WeakMap<Element, Animation>()

export function placeOf(element: HTMLElement): Place {
  return { x: element.offsetLeft, y: element.offsetTop }
}

/** Slides an element that has changed places from where it was, or from where
 * it had got to, if it was on its way there. */
export function slidePlace(element: HTMLElement, from: Place, timing = MOVE_TIMING) {
  const to = placeOf(element)
  if (from.x === to.x && from.y === to.y) return
  const slide = slides.get(element)
  const { m41, m42 } = new DOMMatrix(slide?.playState === 'running' ? getComputedStyle(element).transform : undefined)
  slide?.cancel()
  slides.set(
    element,
    element.animate(
      [{ transform: `translate(${from.x + m41 - to.x}px, ${from.y + m42 - to.y}px)` }, { transform: 'none' }],
      timing,
    ),
  )
}
