import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

import { isTypingTarget } from '../lib/keyboard'
import { EASE_MOVE, MOVE_MS } from '../lib/motion'

/** How far a touch travels, in px, before it counts as a swipe (if it moved
 * more sideways) or as a scroll (if it moved more up or down). */
const SLOP = 8

/** On letting go, the panel closes if the finger has moved to the right more
 * than this share of the panel's width, or faster than this speed (in px per
 * ms), however short the move. */
const CLOSE_SHARE = 0.25
const CLOSE_SPEED = 0.4
/** The speed is measured over the last part of the move, this many ms long: a
 * finger slows down as it is lifted, so its speed at the very end would be too
 * low. */
const SPEED_MS = 100

/** What has a drag of its own: a slider moves, the cover's crop pans. */
const OWN_DRAG = '[role="slider"], [data-own-drag]'

interface Swipe {
  id: number
  startX: number
  startY: number
  /** Undecided until the touch has gone past SLOP one way or the other. */
  swiping: boolean | null
  /** How far the panel was from its place, in px, when the swipe started: it
   * may still have been sliding in. */
  from: number
  /** Where the touch started and every position of the swipe since, each with
   * its time. */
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
 * A panel that a finger swipes to the right to close, as the game panel on a
 * phone: it follows the finger from its first move, the backdrop fading as it
 * goes, and once let go it leaves at the finger's speed or slides back.
 * Written to the elements' style directly, so that following the finger costs
 * no render. A mouse does nothing, so that it keeps selecting text.
 *
 * Any swipe counts from the moment the panel is asked for: over the backdrop
 * while the panel slides in, and even one that began on the page, before the
 * panel was there. Hence the listeners on the window.
 *
 * `mayClose` is asked as the finger lets go of a swipe that would close the
 * panel: false keeps it (unsaved changes, say), and it slides back. Otherwise
 * `onClose` is called at once, as the panel starts to slide out: the panel is
 * almost out of sight long before it stops, and by then the page has to
 * respond to touches.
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
    /** The id of the last touch already handled, so that its later moves do
     * not begin a swipe again. */
    let seen: number | null = null
    /** A swipe ends in a click on whatever it started on, which must not count. */
    let swiped = false
    /** On its way out: nothing brings it back now. */
    let leaving = false

    /** Puts the panel `x` px to the right of its place, and fades the backdrop
     * to match. With the transition 'none', the panel follows the finger. */
    function place(x: number, transition: string) {
      panel!.style.transition = transition
      // Overrides the `translate` of its classes, which moves the panel as it
      // slides in or out.
      panel!.style.translate = '0'
      panel!.style.transform = `translateX(${x}px)`
      backdrop!.style.transition = transition.replace('transform', 'opacity')
      backdrop!.style.opacity = String(1 - x / width)
    }
    /** Removes the inline styles, so that the classes control the panel and
     * the backdrop again, as they do outside a swipe. */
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
      // A second finger means a pinch on something in the panel, not a swipe,
      // unless the swipe has already started.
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
      // A touch that was already down when the panel opened.
      if (!swipe && event.pointerType !== 'mouse' && event.isPrimary && event.pointerId !== seen) {
        seen = event.pointerId
        begin(event)
      }
      if (!swipe || swipe.id !== event.pointerId) return
      const dx = event.clientX - swipe.startX
      const dy = event.clientY - swipe.startY
      if (swipe.swiping === null) {
        if (Math.abs(dx) <= SLOP && Math.abs(dy) <= SLOP) return
        // More up or down than sideways: the panel scrolls, and the browser
        // takes over the touch.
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
        // Out at the speed it was let go at, but what is left of the way takes
        // at least 140 ms and at most MOVE_MS.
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

    // If the panel is opened again before it has finished sliding out, it
    // slides back in from where it is.
    release()
    // In the capture phase, to receive every pointerdown, including those
    // whose propagation is stopped.
    window.addEventListener('pointerdown', handleDown, { capture: true })
    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', handleEnd)
    window.addEventListener('pointercancel', handleEnd)
    window.addEventListener('touchmove', handleTouchMove, { passive: false })
    window.addEventListener('click', handleClick, { capture: true })
    panel.addEventListener('transitionend', handleSlid)
    return () => {
      // The panel may have been closed in another way while it was sliding
      // back: its classes take over again.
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
