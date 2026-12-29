import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

import { isTypingTarget } from '../lib/keyboard'
import { EASE_MOVE, MOVE_MS } from '../lib/motion'

/** How far a touch travels before it counts as a swipe or a scroll,
 * whichever way it went more. */
const SLOP = 8

/** Let go past this share of the width, or on a flick this fast (px per
 * ms), however short, the panel goes. */
const CLOSE_SHARE = 0.25
const CLOSE_SPEED = 0.4
/** The speed is that of the last stretch, this long: a finger slows down as
 * it is lifted. */
const SPEED_MS = 100

/** What has a drag of its own: a slider moves, the cover's crop pans. */
const OWN_DRAG = '[role="slider"], [data-own-drag]'

interface Swipe {
  id: number
  startX: number
  startY: number
  /** Undecided until the touch has gone past SLOP one way or the other. */
  swiping: boolean | null
  /** Where the panel was as it was caught: on its way in, it may be. */
  from: number
  /** Where the finger has been lately. */
  trail: { x: number; t: number }[]
}

/** Whether something between the touch and the panel scrolls sideways and
 * can still go the way a swipe to the right would take it. */
function rowScrollsBack(target: Element, panel: Element): boolean {
  for (let node: Element | null = target; node && node !== panel; node = node.parentElement) {
    if (node.scrollLeft > 0 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true
  }
  return false
}

/** Whether the swipe is `target`'s own: in the field being typed in, a finger
 * moves the caret. */
function hasOwnDrag(target: Element, panel: Element): boolean {
  if (target.closest(OWN_DRAG) || rowScrollsBack(target, panel)) return true
  return isTypingTarget(target) && target === document.activeElement
}

/**
 * A panel that a finger swipes to the right to close, as the game panel on
 * a phone: it follows the finger from its first move, the backdrop fading
 * as it goes, and once let go it leaves at the finger's speed or slides
 * back. Written to the elements' style directly, so that following the
 * finger costs no render. A mouse does nothing, so that it keeps selecting
 * text.
 *
 * Any swipe counts from the moment the panel is asked for: over the backdrop
 * while the panel slides in, and even one that began on the page, before the
 * panel was there. Hence the listeners on the window.
 *
 * `mayClose` is asked as the finger lets go of a swipe that would close the
 * panel: false keeps it (unsaved changes, say), and it slides back. Otherwise
 * `onClose` closes it there and then, as it starts to slide out: it is all but
 * out of sight long before it stops, and the page is to answer by then.
 */
export function useSwipeToClose(
  panelRef: RefObject<HTMLElement | null>,
  backdropRef: RefObject<HTMLElement | null>,
  { closing, ...callbacks }: { closing: boolean; mayClose: () => boolean; onClose: () => void },
) {
  const latest = useRef(callbacks)
  useEffect(() => {
    latest.current = callbacks
  })

  useLayoutEffect(() => {
    const panel = panelRef.current
    const backdrop = backdropRef.current
    if (closing || !panel || !backdrop) return
    let width = 0
    let swipe: Swipe | null = null
    /** The last touch seen from its start. */
    let seen: number | null = null
    /** A swipe ends in a click on whatever it started on, which must not count. */
    let swiped = false
    /** On its way out: nothing brings it back now. */
    let leaving = false

    /** Puts the panel `x` px to the right of its place, and fades the
     * backdrop to match. An empty transition follows the finger. */
    function place(x: number, transition: string) {
      panel!.style.transition = transition
      // Not where its classes have it, on its way in or out.
      panel!.style.translate = '0'
      panel!.style.transform = `translateX(${x}px)`
      backdrop!.style.transition = transition.replace('transform', 'opacity')
      backdrop!.style.opacity = String(1 - x / width)
    }
    /** Back to its classes, which open and close it otherwise. */
    function release() {
      for (const { style } of [panel!, backdrop!]) {
        for (const name of ['transition', 'translate', 'transform', 'opacity']) style.removeProperty(name)
      }
    }

    function begin(event: PointerEvent) {
      swipe = {
        id: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        swiping: null,
        from: 0,
        trail: [{ x: event.clientX, t: event.timeStamp }],
      }
    }

    function handleDown(event: PointerEvent) {
      swiped = false
      // With a second finger it is no swipe, but a pinch of something in it.
      if (!event.isPrimary) {
        if (swipe?.swiping === null) swipe = null
        return
      }
      swipe = null
      seen = event.pointerId
      const target = event.target as Element
      // Not what the panel opened over itself: a menu, a dialog, a sheet.
      const ours = target === backdrop || panel!.contains(target)
      if (event.pointerType !== 'mouse' && ours && !hasOwnDrag(target, panel!)) begin(event)
    }

    function handleMove(event: PointerEvent) {
      if (leaving) return
      // One that was already down as the panel came.
      if (!swipe && event.pointerType !== 'mouse' && event.isPrimary && event.pointerId !== seen) {
        seen = event.pointerId
        begin(event)
      }
      if (!swipe || swipe.id !== event.pointerId) return
      const dx = event.clientX - swipe.startX
      const dy = event.clientY - swipe.startY
      if (swipe.swiping === null) {
        if (Math.abs(dx) <= SLOP && Math.abs(dy) <= SLOP) return
        // Down first: the panel scrolls, and the browser takes the touch over.
        if (Math.abs(dy) >= Math.abs(dx)) {
          swipe = null
          return
        }
        swipe.swiping = true
        swiped = true
        width = panel!.offsetWidth
        swipe.from = panel!.getBoundingClientRect().right - panel!.parentElement!.getBoundingClientRect().right
        try {
          panel!.setPointerCapture(event.pointerId)
        } catch {
          // A pointer that is already gone: the move still works without it.
        }
      }
      swipe.trail.push({ x: event.clientX, t: event.timeStamp })
      // Never the other way, which would show the page behind it.
      place(Math.min(width, Math.max(0, swipe.from + dx)), 'none')
    }

    function handleEnd(event: PointerEvent) {
      const current = swipe
      if (!current || current.id !== event.pointerId) return
      swipe = null
      if (!current.swiping) return
      // Only the click this touch ends in is the swipe's: one from the keyboard
      // later on is not.
      setTimeout(() => {
        swiped = false
      })

      const { trail } = current
      const last = trail.pop()!
      const since = trail.find(({ t }) => event.timeStamp - t <= SPEED_MS) ?? trail[trail.length - 1]
      const speed = (last.x - since.x) / Math.max(1, event.timeStamp - since.t)
      const dx = last.x - current.startX
      const goes = dx > width * CLOSE_SHARE || (speed > CLOSE_SPEED && dx > 0)
      if (event.type === 'pointerup' && goes && latest.current.mayClose()) {
        leaving = true
        latest.current.onClose()
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
        // Out at the speed it was let go at, never slower than a brisk 140 ms
        // for what is left of the way.
        const rest = width - Math.max(0, current.from + dx)
        place(width, `transform ${Math.min(MOVE_MS, Math.max(140, rest / Math.max(speed, 0.01)))}ms ${EASE_MOVE}`)
        return
      }
      place(0, `transform ${MOVE_MS}ms ${EASE_MOVE}`)
    }

    /** Back in its place after a swipe. */
    function handleSlid(event: TransitionEvent) {
      if (event.target === panel && !swipe?.swiping && !leaving) release()
    }
    // Once a swipe has started, nothing scrolls under it.
    function handleTouchMove(event: TouchEvent) {
      if (swipe?.swiping && event.cancelable) event.preventDefault()
    }
    function handleClick(event: MouseEvent) {
      if (!swiped) return
      swiped = false
      event.preventDefault()
      event.stopPropagation()
    }

    // Opened again before it was gone: from where it had got to.
    release()
    // All of them, those kept from going any further too.
    window.addEventListener('pointerdown', handleDown, { capture: true })
    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', handleEnd)
    window.addEventListener('pointercancel', handleEnd)
    window.addEventListener('touchmove', handleTouchMove, { passive: false })
    window.addEventListener('click', handleClick, { capture: true })
    panel.addEventListener('transitionend', handleSlid)
    return () => {
      // Closed otherwise as it was sliding back.
      if (!leaving) release()
      window.removeEventListener('pointerdown', handleDown, { capture: true })
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', handleEnd)
      window.removeEventListener('pointercancel', handleEnd)
      window.removeEventListener('touchmove', handleTouchMove)
      window.removeEventListener('click', handleClick, { capture: true })
      panel.removeEventListener('transitionend', handleSlid)
    }
  }, [closing, panelRef, backdropRef])
}
