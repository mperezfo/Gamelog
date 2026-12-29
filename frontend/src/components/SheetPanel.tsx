import { useEffect, useRef, type ComponentProps, type PointerEvent, type ReactNode, type Ref } from 'react'

import { useSheetPlace } from '../hooks/useSheetPlace'
import { keepTouch } from '../lib/keepTouch'
import { EASE_MOVE, MOVE_MS } from '../lib/motion'

/** How far down a sheet has to be dragged to close it, or how fast, in
 * pixels per millisecond, for a flick; and how far a finger moves down
 * before a press becomes a drag rather than a tap. */
const DISMISS_PX = 80
const FLICK_SPEED = 0.5
const DRAG_SLOP = 6
/** Let go to close, it goes on at about the finger's speed, where one closed
 * any other way starts from still. */
const EASE_THROWN = 'cubic-bezier(0.3, 0.2, 0.7, 1)'

/** Where a drag of the sheet does not start: what has one of its own. A
 * search field has none downwards, except with a mouse, which selects its
 * text. */
const OWN_DRAG = 'textarea, select, input[type="range"], [role="slider"], [data-own-drag]'

/** Whether what is there has been scrolled down, in something within `box`:
 * a finger that moves down from it scrolls it back up. */
function isScrolled(target: Element, box: Element): boolean {
  for (let element: Element | null = target; element && element !== box; element = element.parentElement) {
    if (element.scrollTop > 0) return true
  }
  return false
}

interface SheetPanelProps extends Omit<ComponentProps<'div'>, 'ref'> {
  closing: boolean
  /** Asks to close it. What holds it open (a question, say) brings it back
   * from where it was dragged. */
  onClose: () => void
  /** Once it is out of sight. */
  onClosed: () => void
  /** The sheet and the dimmed page behind it. */
  rootRef: Ref<HTMLDivElement>
  panelRef: Ref<HTMLDivElement>
  /** Above what scrolls. */
  header?: ReactNode
}

/**
 * A sheet that rises from the bottom of the screen, within a thumb's reach,
 * over a dimmed page: a held game's menu (see ContextMenu), and every picker
 * and list on a phone (see Popover). Dragged down from anywhere on it, it
 * follows the finger, and closes once let go far enough down or flicked;
 * short of that, it springs back. A drag that starts on an entry does not
 * also choose it. A touch on the page behind it, moved or not, closes it.
 *
 * It is always as tall as what is in it, up to a share of the screen, and
 * slides to its new height rather than growing to it, which would lay the
 * page out again on every frame (see useSheetPlace). What is in it finds the
 * height there is, less the keyboard, in `--sheet-room`.
 */
export function SheetPanel({ closing, onClose, onClosed, rootRef, panelRef, header, className = '', children, ...props }: SheetPanelProps) {
  const boxRef = useRef<HTMLDivElement>(null)
  const dimmedRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; time: number; dragging: boolean } | null>(null)
  const draggedRef = useRef(false)
  useSheetPlace(boxRef, closing)

  /** Puts the sheet `y` px down: following the finger, or sliding there. */
  function place(y: number, slide: boolean) {
    const box = boxRef.current!
    box.style.transition = slide ? `translate ${MOVE_MS}ms ${EASE_MOVE}` : ''
    box.style.translate = y ? `0 ${y}px` : ''
  }

  // Pulled down with nothing left to scroll up, the drag is the sheet's: the
  // browser would take it for a scroll, and stop telling where the finger is.
  useEffect(() => {
    const box = boxRef.current!
    let from: { x: number; y: number } | null = null
    let mine = false
    function handleStart(event: TouchEvent) {
      const target = event.target as Element
      const touch = event.touches[0]
      const drags = event.touches.length === 1 && !target.closest(OWN_DRAG) && !isScrolled(target, box)
      mine = false
      from = drags ? { x: touch.clientX, y: touch.clientY } : null
    }
    function handleMove(event: TouchEvent) {
      if (!from) return
      const { clientX, clientY } = event.touches[0]
      const dy = clientY - from.y
      if (!mine && (dy < 0 || Math.abs(clientX - from.x) > Math.abs(dy))) from = null
      else if (dy > 0) mine = true
      if (mine && event.cancelable) event.preventDefault()
    }
    box.addEventListener('touchstart', handleStart, { passive: true })
    box.addEventListener('touchmove', handleMove, { passive: false })
    return () => {
      box.removeEventListener('touchstart', handleStart)
      box.removeEventListener('touchmove', handleMove)
    }
  }, [])

  useEffect(() => keepTouch(dimmedRef.current!), [])

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    draggedRef.current = false
    // Not from a sheet opened over this one, which React passes on too.
    const target = event.target as Element
    if (!event.currentTarget.contains(target) || target.closest(OWN_DRAG)) return
    if (event.pointerType === 'mouse' && target.closest('input')) return
    // With a second finger it is no drag, but a pinch of something in it.
    if (!event.isPrimary) {
      if (drag.current?.dragging) place(0, true)
      drag.current = null
      return
    }
    if (isScrolled(target, event.currentTarget)) return
    drag.current = { x: event.clientX, y: event.clientY, time: performance.now(), dragging: false }
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current
    if (!start) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (!start.dragging) {
      // Down, and more down than sideways: a drag. Anything else is a tap
      // that wobbled, or a scroll, and no longer a drag at all.
      if (dy > DRAG_SLOP && dy > Math.abs(dx)) {
        event.currentTarget.setPointerCapture(event.pointerId)
        start.dragging = true
      } else {
        if (Math.abs(dx) > DRAG_SLOP || dy < -DRAG_SLOP) drag.current = null
        return
      }
    }
    place(Math.max(0, dy), false)
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current
    drag.current = null
    if (!start?.dragging) return
    draggedRef.current = true
    const distance = Math.max(0, event.clientY - start.y)
    const speed = distance / Math.max(1, performance.now() - start.time)
    if (distance <= DISMISS_PX && speed <= FLICK_SPEED) {
      place(0, true)
      return
    }
    const box = boxRef.current!
    box.style.animationTimingFunction = EASE_THROWN
    onClose()
    // It goes on down from where it was let go (see gl-sheet-out), unless
    // it was kept open.
    requestAnimationFrame(() => {
      if (box.closest('[inert]')) return
      box.style.animationTimingFunction = ''
      place(0, true)
    })
  }

  return (
    <div ref={rootRef} className="fixed inset-0 z-[70]" inert={closing}>
      <div
        ref={dimmedRef}
        aria-hidden="true"
        onClick={onClose}
        // A finger that moved leaves too, though that is no click. The click
        // of one that did not would reach the page, now within reach.
        onTouchEnd={(event) => {
          event.preventDefault()
          onClose()
        }}
        className={`absolute inset-0 touch-none bg-black/40 ${closing ? 'animate-layer-out' : 'animate-layer-in'}`}
      />
      <div
        ref={boxRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          if (drag.current?.dragging) place(0, true)
          drag.current = null
        }}
        onClickCapture={(event) => {
          if (!draggedRef.current) return
          draggedRef.current = false
          event.preventDefault()
          event.stopPropagation()
        }}
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget && event.animationName === 'gl-sheet-out') onClosed()
        }}
        className={`sheet-box absolute inset-x-0 sm:mx-auto sm:w-96 ${closing ? 'animate-sheet-out' : 'animate-sheet-in'}`}
      >
        <div
          {...props}
          ref={panelRef}
          tabIndex={-1}
          data-sheet=""
          className={`sheet-panel relative overflow-y-auto overscroll-contain rounded-t-2xl bg-surface shadow-dialog outline-none ${className}`}
        >
          <div aria-hidden="true" className="flex h-6 touch-none items-center justify-center">
            <div className="h-1 w-9 rounded-full bg-line-strong" />
          </div>
          {header}
          {children}
        </div>
        {/* More of the sheet below it, for while it slides from a taller one,
            and for the keyboard to come up over. */}
        <div aria-hidden="true" className="absolute inset-x-0 top-[calc(100%-1px)] h-dvh bg-(--below,var(--gl-surface))" />
      </div>
    </div>
  )
}
