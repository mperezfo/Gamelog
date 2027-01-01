import { useLayoutEffect, useRef, type RefObject } from 'react'

import { swallowNextClick } from '../lib/longPress'
import { isPageCovered } from '../lib/keyboard'
import { startMove, wantsLessMotion } from '../lib/motion'
import { apart, between, type Point } from './usePinch'

/** Where the map is seen from: a point of the map is on screen at its place
 * times `scale`, plus `x` and `y`. */
export interface View extends Point {
  scale: number
}

/** How far the camera can go: the part of the map that it can show, and its
 * least and greatest scales. */
export interface Limits {
  left: number
  top: number
  right: number
  bottom: number
  least: number
  most: number
}

interface Camera {
  view: () => View
  /** Takes it as near to a view as the limits allow, at once or in `ms`
   * milliseconds. */
  go: (view: View, limits: Limits, ms?: number) => void
  /** Applies new limits to where it is, or to where it is going. */
  stay: (limits: Limits) => void
}

/** How long it takes to get to an island, or back. */
export const TRAVEL_MS = 450

/** How far a pointer moves before it is a drag rather than a press. */
const SLOP_PX = 6
/** How long the last part of a drag is, in milliseconds, from which its speed
 * is measured. */
const SPEED_MS = 80
/** How long a flick takes to lose about two thirds of its speed, and the
 * speed at which it stops, in pixels per millisecond. */
const SLOWING_MS = 325
const STILL = 0.04

/** How much larger the map gets for each pixel the wheel turns. A pinch on a
 * touchpad also comes as turns of the wheel, which are much smaller. */
const WHEEL = 0.0016
const WHEEL_PINCH = 0.01
/** The most that one turn counts for, in pixels. A mouse whose wheel turns with
 * Ctrl pressed looks like a pinch, but turns as much as ever. */
const WHEEL_MOST = 240
const WHEEL_PINCH_MOST = 20
/** The height of a line, for a wheel that counts in lines. */
const LINE_PX = 32
/** How long the map takes to do most of what the wheel asked for. */
const WHEEL_MS = 60
/** How long the wheel has to stop for the next turn to count as a new one. */
const WHEEL_PAUSE_MS = 220

/** The fraction of its least scale below which zooming out is a way out, and
 * how long the map takes to go back if it did not get there. */
const WAY_OUT = 0.75
const BACK_MS = 200

interface Sample extends Point {
  at: number
}

/** Whether all of the map is in view, or so nearly that it looks the same. */
export const isWhole = (scale: number, least: number) => scale <= least * 1.02

const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value))

/**
 * Moves over a map that fills `boxRef`: a finger or the mouse drags it, a flick
 * carries it on, and two fingers or the wheel zoom it around them.
 *
 * `onDraw` is called with each view, to draw it by hand rather than through a
 * render, so that it keeps up with the finger. `onRest` is called once it
 * stops.
 *
 * With `onOut`, trying to zoom out past the least scale is a way out. The map
 * yields a little, and goes back if the gesture does not go far enough. Only a
 * pinch or a turn of the wheel that starts with the whole map in view counts,
 * so as not to leave by zooming out too far after a closer look.
 */
export function useMapCamera(
  boxRef: RefObject<HTMLElement | null>,
  handlers: { onDraw: (view: View) => void; onRest: (view: View) => void; onOut?: () => void },
): RefObject<Camera | null> {
  const cameraRef = useRef<Camera>(null)
  const viewRef = useRef<View>({ x: 0, y: 0, scale: 1 })
  const limitsRef = useRef<Limits>({ left: 0, top: 0, right: 0, bottom: 0, least: 1, most: 1 })
  const handlersRef = useRef(handlers)
  useLayoutEffect(() => {
    handlersRef.current = handlers
  })

  useLayoutEffect(() => {
    const box = boxRef.current!
    let view = viewRef.current
    let limits = limitsRef.current
    let frame = 0
    // The frame that will draw what a finger or the mouse did.
    let due = 0
    // Whether it goes on by itself after a flick.
    let flicked = false
    // What the wheel asked for, which the map follows.
    let asked: View | null = null
    // Where it is on its way to, if it is going somewhere.
    let goal: View | null = null

    const scaleWithin = (scale: number) => clamp(scale, limits.least, limits.most)

    // Where the box is. Measured as a movement starts, rather than each time it
    // is needed, because measuring it forces a reflow.
    let place = box.getBoundingClientRect()
    const measure = () => {
      place = box.getBoundingClientRect()
    }

    /** The nearest view that the limits allow. What is smaller than the box
     * goes in its middle. */
    function within({ x, y, scale }: View): View {
      const hold = (at: number, from: number, to: number, size: number) => {
        const [first, last] = [size - to * scale, -from * scale]
        return first > last ? (first + last) / 2 : clamp(at, first, last)
      }
      return {
        x: hold(x, limits.left, limits.right, place.width),
        y: hold(y, limits.top, limits.bottom, place.height),
        scale,
      }
    }

    /** The scale on the way out, which yields less and less. */
    const yielding = (scale: number) => (scale < limits.least ? limits.least * (scale / limits.least) ** 0.4 : scaleWithin(scale))

    /** With another scale, and the same point of the map at `point`. */
    function scaledAt(from: View, point: Point, scale: number, hold = scaleWithin): View {
      const by = hold(scale) / from.scale
      return within({ x: point.x - (point.x - from.x) * by, y: point.y - (point.y - from.y) * by, scale: from.scale * by })
    }

    function draw(next: View) {
      view = viewRef.current = next
      // Tells PullToSearch that the map is not at its top, as a page does with
      // its scroll.
      box.toggleAttribute('data-scrolled', view.y < -limits.top * view.scale - 1)
      handlersRef.current.onDraw(view)
    }

    /** Draws it in the next frame, as a finger may move more than once in
     * each. */
    function follow(next: View) {
      view = viewRef.current = next
      if (due === 0) due = requestAnimationFrame(catchUp)
    }

    function catchUp() {
      if (due === 0) return
      cancelAnimationFrame(due)
      due = 0
      draw(view)
    }

    function stop() {
      catchUp()
      cancelAnimationFrame(frame)
      frame = 0
      flicked = false
      asked = null
      goal = null
    }

    /** Draws what `step` returns in each frame, until it returns null. */
    function run(step: (now: number) => View | null) {
      stop()
      const next = (now: number) => {
        const to = step(now)
        if (to) {
          draw(to)
          frame = requestAnimationFrame(next)
        } else {
          stop()
          handlersRef.current.onRest(view)
        }
      }
      frame = requestAnimationFrame(next)
    }

    function go(next: View, nextLimits: Limits, ms = 0) {
      limits = limitsRef.current = nextLimits
      measure()
      // Cancels the way back that a turn of the wheel may have left pending.
      clearTimeout(pause)
      wheelBy = null
      const to = within({ ...next, scale: scaleWithin(next.scale) })
      const same = to.x === view.x && to.y === view.y && to.scale === view.scale
      if (ms === 0 || same || wantsLessMotion()) {
        stop()
        draw(to)
        handlersRef.current.onRest(view)
        return
      }
      const from = view
      const shareOf = startMove(ms)
      run(() => {
        const share = shareOf()
        if (view === to) return null
        if (share >= 1) return to
        const along = (key: keyof View) => from[key] + (to[key] - from[key]) * share
        return { x: along('x'), y: along('y'), scale: along('scale') }
      })
      goal = to
    }

    function stay(nextLimits: Limits) {
      const to = goal ?? view
      // If all of the map was in view, it still is.
      go(isWhole(to.scale, limits.least) ? { ...to, scale: nextLimits.least } : to, nextLimits, goal ? TRAVEL_MS : 0)
    }

    /** Ends an attempt to zoom out past the least scale: leaves, or goes back.
     * `by` is the scale that was asked for, as a fraction of the least one. */
    function leaveOrReturn(by: number) {
      catchUp()
      if (by < WAY_OUT && handlersRef.current.onOut) handlersRef.current.onOut()
      else if (by < 1) go(view, limits, BACK_MS)
      else handlersRef.current.onRest(view)
    }

    // The finger or the mouse on the map: its latest places, whether it is a
    // drag, and whether it stopped a flick.
    let samples: Sample[] = []
    let dragging = false
    let stopped = false

    /** Stops the map only if a flick left it moving: on its way to an island,
     * the camera goes on unless it is dragged. */
    function press() {
      stopped = flicked
      if (flicked) stop()
      dragging = false
      samples = []
    }

    /** Follows a finger or the mouse. Returns whether it is a drag by now. */
    function drag(next: Sample): boolean {
      const last = samples.at(-1)
      if (!dragging) {
        if (last && apart(last, next) < SLOP_PX) return false
        // Not for the finger that opened a menu with a long press.
        if (isPageCovered()) return false
        if (last) {
          dragging = true
          stop()
        }
        samples = []
      } else if (last) follow(within({ ...view, x: view.x + next.x - last.x, y: view.y + next.y - last.y }))
      samples = [...samples.filter(({ at }) => next.at - at < SPEED_MS), next]
      return dragging
    }

    function letGo(now: number) {
      const [first, last] = [samples[0], samples.at(-1)]
      samples = []
      catchUp()
      if (!dragging) {
        if (stopped) handlersRef.current.onRest(view)
        return
      }
      dragging = false
      // If the pointer was still before it was let go, the map stays where it
      // is.
      if (!first || !last || last.at === first.at || now - last.at > SPEED_MS) {
        handlersRef.current.onRest(view)
        return
      }
      const time = last.at - first.at
      const speed = { x: (last.x - first.x) / time, y: (last.y - first.y) / time }
      const fastest = Math.hypot(speed.x, speed.y)
      const from = view
      const start = performance.now()
      run(() => {
        const left = Math.exp((start - performance.now()) / SLOWING_MS)
        if (fastest * left < STILL) return null
        const way = SLOWING_MS * (1 - left)
        const next = within({ ...from, x: from.x + speed.x * way, y: from.y + speed.y * way })
        // The flick ends at the edges of the map, or the next tap would do
        // nothing but stop it.
        return way > 0 && next.x === view.x && next.y === view.y ? null : next
      })
      flicked = true
    }

    const at = ({ clientX, clientY }: { clientX: number; clientY: number }): Point => ({
      x: clientX - place.left,
      y: clientY - place.top,
    })

    // A pinch: where the two fingers were as it started, and the view then.
    // `by` is the scale they ask for, as a fraction of the least one, or null
    // if this pinch is not a way out.
    let pinch: { spread: number; middle: Point; view: View; by: number | null } | null = null
    // Whether a pinch has already left or gone back: what the fingers do is
    // ignored until all of them are off the screen.
    let spent = false

    function startPinch({ touches }: TouchEvent) {
      const [a, b] = [at(touches[0]), at(touches[1])]
      stop()
      const canLeave = handlersRef.current.onOut !== undefined && isWhole(view.scale, limits.least)
      pinch = { spread: apart(a, b), middle: between(a, b), view, by: canLeave ? 1 : null }
      dragging = true
      samples = []
    }

    function startTouch(event: TouchEvent) {
      // The first fingers on the screen: two may come down at once.
      if (event.touches.length === event.changedTouches.length) spent = false
      if (spent) return
      measure()
      if (event.touches.length === 2) startPinch(event)
      else if (event.touches.length === 1) {
        pinch = null
        press()
        samples = [{ ...at(event.touches[0]), at: event.timeStamp }]
      }
    }

    function moveTouch(event: TouchEvent) {
      if (spent) event.preventDefault()
      else if (pinch && event.touches.length >= 2) {
        event.preventDefault()
        const [a, b] = [at(event.touches[0]), at(event.touches[1])]
        const middle = between(a, b)
        const asked = pinch.view.scale * (apart(a, b) / pinch.spread)
        if (pinch.by !== null) pinch.by = asked / limits.least
        const { x, y, scale } = scaledAt(pinch.view, pinch.middle, asked, pinch.by === null ? scaleWithin : yielding)
        follow(within({ x: x + middle.x - pinch.middle.x, y: y + middle.y - pinch.middle.y, scale }))
      } else if (event.touches.length === 1 && (samples.length > 0 || dragging)) {
        if (drag({ ...at(event.touches[0]), at: event.timeStamp })) event.preventDefault()
      }
    }

    function endTouch(event: TouchEvent) {
      if (pinch && pinch.by !== null && pinch.by < 1) {
        const { by } = pinch
        pinch = null
        samples = []
        spent = true
        dragging = event.touches.length > 0
        if (event.cancelable) event.preventDefault()
        leaveOrReturn(by)
        return
      }
      if (spent) {
        if (event.touches.length === 0) dragging = false
        return
      }
      if (event.touches.length > 1) {
        startPinch(event)
        return
      }
      if (event.touches.length > 0) {
        // The finger that stays goes on dragging, from where it is.
        pinch = null
        samples = []
        return
      }
      // No click after a tap that stops the map, nor after a drag.
      if ((stopped || dragging) && event.cancelable) event.preventDefault()
      pinch = null
      letGo(event.timeStamp)
    }

    function startMouse(event: PointerEvent) {
      if (event.pointerType !== 'mouse' || event.button !== 0) return
      measure()
      press()
      samples = [{ ...at(event), at: event.timeStamp }]
      window.addEventListener('pointermove', moveMouse)
      window.addEventListener('pointerup', endMouse)
      window.addEventListener('pointercancel', endMouse)
    }
    function moveMouse(event: PointerEvent) {
      if (!drag({ ...at(event), at: event.timeStamp }) || box.hasPointerCapture(event.pointerId)) return
      box.setPointerCapture(event.pointerId)
      box.toggleAttribute('data-dragged', true)
    }
    function endMouse(event: PointerEvent) {
      window.removeEventListener('pointermove', moveMouse)
      window.removeEventListener('pointerup', endMouse)
      window.removeEventListener('pointercancel', endMouse)
      box.toggleAttribute('data-dragged', false)
      if (dragging) swallowNextClick()
      letGo(event.timeStamp)
    }

    // The last time the wheel turned. Until it pauses, it is the same turn.
    // `wheelBy` is for a turn what `by` is for a pinch, and the rest of a turn
    // is ignored once it is `over`.
    let turned = -Infinity
    let wheelBy: number | null = null
    let over = false
    let pause = 0

    function turnWheel(event: WheelEvent) {
      event.preventDefault()
      if (dragging) return
      if (event.timeStamp - turned > WHEEL_PAUSE_MS) {
        wheelBy = handlersRef.current.onOut && isWhole(view.scale, limits.least) ? 1 : null
        over = false
        measure()
      }
      turned = event.timeStamp
      if (over) return
      const turn = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * LINE_PX : event.deltaY
      const most = event.ctrlKey ? WHEEL_PINCH_MOST : WHEEL_MOST
      const by = Math.exp(-clamp(turn, -most, most) * (event.ctrlKey ? WHEEL_PINCH : WHEEL))
      const from = asked ?? view
      clearTimeout(pause)
      if (wheelBy !== null) wheelBy = (wheelBy < 1 ? wheelBy : from.scale / limits.least) * by
      if (wheelBy !== null && wheelBy < 1) {
        if (wheelBy < WAY_OUT) {
          over = true
          leaveOrReturn(wheelBy)
          return
        }
        pause = window.setTimeout(() => {
          if (wheelBy !== null) leaveOrReturn(wheelBy)
          wheelBy = null
        }, WHEEL_PAUSE_MS)
      }
      const to =
        wheelBy !== null && wheelBy < 1
          ? scaledAt(from, at(event), limits.least * wheelBy, yielding)
          : scaledAt(from, at(event), from.scale * by)
      let last = performance.now()
      run(() => {
        const now = performance.now()
        const share = 1 - Math.exp((last - now) / WHEEL_MS)
        last = now
        if (view === to) return null
        if (Math.abs(to.scale / view.scale - 1) < 0.001 && apart(to, view) < 0.5) return to
        const along = (key: keyof View) => view[key] + (to[key] - view[key]) * share
        return { x: along('x'), y: along('y'), scale: along('scale') }
      })
      asked = to
    }

    cameraRef.current = { view: () => view, go, stay }
    box.addEventListener('touchstart', startTouch, { passive: true })
    box.addEventListener('touchmove', moveTouch, { passive: false })
    box.addEventListener('touchend', endTouch, { passive: false })
    box.addEventListener('touchcancel', endTouch)
    box.addEventListener('pointerdown', startMouse)
    box.addEventListener('wheel', turnWheel, { passive: false })
    return () => {
      cancelAnimationFrame(frame)
      cancelAnimationFrame(due)
      clearTimeout(pause)
      cameraRef.current = null
      box.toggleAttribute('data-scrolled', false)
      box.removeEventListener('touchstart', startTouch)
      box.removeEventListener('touchmove', moveTouch)
      box.removeEventListener('touchend', endTouch)
      box.removeEventListener('touchcancel', endTouch)
      box.removeEventListener('pointerdown', startMouse)
      box.removeEventListener('wheel', turnWheel)
      window.removeEventListener('pointermove', moveMouse)
      window.removeEventListener('pointerup', endMouse)
      window.removeEventListener('pointercancel', endMouse)
    }
  }, [boxRef])

  return cameraRef
}
