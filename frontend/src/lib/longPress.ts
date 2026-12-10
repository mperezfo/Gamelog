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
  window.removeEventListener('pointerdown', stopSwallowing, true)
  clearTimeout(swallowTimer)
}

/** Keeps the click a browser may send as a long press's finger lifts from
 * pressing what was held as well. Cancelling the `touchend` is what keeps
 * most from sending one; this is for a browser that sends it anyway. Such a
 * click comes with no press of its own, so the next press ends the wait:
 * a quick tap on the menu the long press opened is a click of its own and
 * goes through. */
export function swallowNextClick() {
  window.addEventListener('click', swallow, true)
  window.addEventListener('pointerdown', stopSwallowing, true)
  // In case no click comes, so that the next real one is not lost.
  clearTimeout(swallowTimer)
  swallowTimer = setTimeout(stopSwallowing, 600)
}
