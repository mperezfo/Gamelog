/** How long a finger rests on something before it counts as a long press.
 * About what a phone waits before treating a touch as one. */
export const LONG_PRESS_MS = 500

/** How far a finger can drift, in pixels, before a long press becomes the
 * start of a scroll instead. */
export const PRESS_SLOP = 10

let swallowTimer: ReturnType<typeof setTimeout> | undefined

function swallow(event: MouseEvent) {
  event.preventDefault()
  event.stopPropagation()
  stopSwallowing()
}

function stopSwallowing() {
  window.removeEventListener('click', swallow, true)
  clearTimeout(swallowTimer)
}

/** Keeps the click a browser may send as a long press's finger lifts from
 * pressing what was held as well. Cancelling the `touchend` is what keeps
 * most from sending one; this is for a browser that sends it anyway. */
export function swallowNextClick() {
  window.addEventListener('click', swallow, true)
  // In case no click comes, so that the next real one is not lost.
  clearTimeout(swallowTimer)
  swallowTimer = setTimeout(stopSwallowing, 600)
}
