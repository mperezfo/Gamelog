import { useEffect, useLayoutEffect, useRef, type PointerEvent, type RefObject } from 'react'

import { EASE_MOVE, MOVE_MS } from '../lib/motion'

/** How far a touch travels before it counts as a swipe or a scroll,
 * whichever way it went more. */
const SLOP = 8

/** Let go past this share of the width, or on a flick this fast (px per
 * ms), however short, the panel goes. */
const CLOSE_SHARE = 0.25
const CLOSE_SPEED = 0.4

/** Where a swipe does not start: what has a drag of its own. A field
 * selects text with it, a slider moves, the cover's crop pans. */
const OWN_DRAG = 'input, textarea, select, [contenteditable="true"], [role="slider"], [data-own-drag]'

interface Swipe {
  id: number
  startX: number
  startY: number
  /** Undecided until the touch has gone past SLOP one way or the other. */
  swiping: boolean | null
  x: number
  width: number
  lastX: number
  lastT: number
  speed: number
}

/** Whether something between the touch and the panel scrolls sideways and
 * can still go the way a swipe to the right would take it. */
function rowScrollsBack(target: Element, panel: Element): boolean {
  for (let node: Element | null = target; node && node !== panel; node = node.parentElement) {
    if (node.scrollLeft > 0 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true
  }
  return false
}

/**
 * A panel that a finger swipes to the right to close, as the game panel on
 * a phone: it follows the finger from its first move, the backdrop fading
 * as it goes, and once let go it leaves at the finger's speed or slides
 * back. Written to the elements' style directly, so that following the
 * finger costs no render. A mouse does nothing, so that it keeps selecting
 * text.
 *
 * `mayClose` is asked as the finger lets go of a swipe that would close the
 * panel: false keeps it (unsaved changes, say), and it slides back. Otherwise
 * `onClose` closes it there and then, as it starts to slide out: it is all but
 * out of sight long before it stops, and the page is to answer by then.
 */
export function useSwipeToClose(
  panelRef: RefObject<HTMLElement | null>,
  backdropRef: RefObject<HTMLElement | null>,
  { closing, mayClose, onClose }: { closing: boolean; mayClose: () => boolean; onClose: () => void },
) {
  const swipe = useRef<Swipe | null>(null)
  // A swipe ends in a click on whatever it started on, which must not count.
  const swiped = useRef(false)
  // On its way out: nothing brings it back now.
  const leaving = useRef(false)

  /** Puts the panel `x` px to the right of its place, and fades the
   * backdrop to match. An empty transition follows the finger. */
  function place(x: number, transition: string) {
    const panel = panelRef.current
    const backdrop = backdropRef.current
    if (panel) {
      panel.style.transition = transition
      panel.style.transform = x ? `translateX(${x}px)` : ''
    }
    if (backdrop) {
      backdrop.style.transition = transition.replace('transform', 'opacity')
      backdrop.style.opacity = x > 0 ? String(Math.max(0, 1 - x / (panel?.offsetWidth || 1))) : ''
    }
  }

  // Opened again before it was gone: from where it had got to.
  useLayoutEffect(() => {
    if (closing || !leaving.current) return
    leaving.current = false
    place(0, '')
    panelRef.current?.style.removeProperty('translate')
    // `place` reads refs only.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [closing, panelRef])

  // Once a swipe has started, the panel must not scroll under it. Touch
  // events are the only way to say so mid-gesture, and React only listens to
  // them passively (see useSwipePager).
  useEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    function handleTouchMove(event: TouchEvent) {
      if (swipe.current?.swiping && event.cancelable) event.preventDefault()
    }
    panel.addEventListener('touchmove', handleTouchMove, { passive: false })
    return () => panel.removeEventListener('touchmove', handleTouchMove)
  }, [panelRef])

  function onPointerDown(event: PointerEvent<HTMLElement>) {
    swiped.current = false
    if (event.pointerType === 'mouse' || !event.isPrimary || swipe.current || leaving.current) return
    const panel = panelRef.current
    const target = event.target as Element
    // React passes on the touches of what the panel opened in a portal (a
    // menu, a dialog, the image search): those are not on the panel.
    if (!panel?.contains(target) || target.closest(OWN_DRAG) || rowScrollsBack(target, panel)) return
    swipe.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      swiping: null,
      x: 0,
      width: panel.offsetWidth,
      lastX: event.clientX,
      lastT: event.timeStamp,
      speed: 0,
    }
  }

  function onPointerMove(event: PointerEvent<HTMLElement>) {
    const current = swipe.current
    if (!current || current.id !== event.pointerId) return
    const dx = event.clientX - current.startX
    const dy = event.clientY - current.startY
    if (current.swiping === null) {
      if (Math.abs(dx) <= SLOP && Math.abs(dy) <= SLOP) return
      // Down first: the panel scrolls, and the browser takes the touch over.
      if (Math.abs(dy) >= Math.abs(dx)) {
        swipe.current = null
        return
      }
      current.swiping = true
      swiped.current = true
      try {
        event.currentTarget.setPointerCapture(event.pointerId)
      } catch {
        // A pointer that is already gone: the move still works without it.
      }
    }
    const elapsed = event.timeStamp - current.lastT
    if (elapsed > 0) current.speed = (event.clientX - current.lastX) / elapsed
    current.lastX = event.clientX
    current.lastT = event.timeStamp
    // Never the other way, which would show the page behind it.
    current.x = Math.max(0, dx)
    place(current.x, 'none')
  }

  function onPointerEnd(event: PointerEvent<HTMLElement>) {
    const current = swipe.current
    if (!current || current.id !== event.pointerId) return
    swipe.current = null
    if (!current.swiping) return
    // Only the click this touch ends in is the swipe's: one from the keyboard
    // later on is not.
    setTimeout(() => {
      swiped.current = false
    })

    const far = current.x > current.width * CLOSE_SHARE
    const flicked = current.speed > CLOSE_SPEED && current.x > 0
    if (event.type === 'pointerup' && (far || flicked) && mayClose()) {
      onClose()
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
      // Out at the speed it was let go at, never slower than a brisk 140 ms
      // for what is left of the way.
      const rest = current.width - current.x
      const duration = Math.min(MOVE_MS, Math.max(140, rest / Math.max(current.speed, 0.01)))
      leaving.current = true
      place(current.width, `transform ${duration}ms ${EASE_MOVE}`)
      // Not the way out it has when closed otherwise, from its place.
      panelRef.current?.style.setProperty('translate', '0')
      return
    }
    place(0, `transform ${MOVE_MS}ms ${EASE_MOVE}`)
    // Back to the classes' own transitions once in place: one for
    // `transform` alone would not slide the panel out on its next close,
    // which moves `translate`.
    afterSlide(() => {
      if (!swipe.current && !leaving.current) place(0, '')
    })
  }

  /** Runs `then` once the panel's own slide is over: a transition inside it
   * (a button's colour, say) ends with the same event. */
  function afterSlide(then: () => void) {
    const panel = panelRef.current
    if (!panel) return
    function listener(event: TransitionEvent) {
      if (event.target !== panel) return
      panel?.removeEventListener('transitionend', listener)
      then()
    }
    panel.addEventListener('transitionend', listener)
  }

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: onPointerEnd,
    onPointerCancel: onPointerEnd,
    onClickCapture: (event: { preventDefault: () => void; stopPropagation: () => void }) => {
      if (!swiped.current) return
      swiped.current = false
      event.preventDefault()
      event.stopPropagation()
    },
  }
}
