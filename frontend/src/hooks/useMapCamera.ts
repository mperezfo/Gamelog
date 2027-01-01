import { useLayoutEffect, useRef, type RefObject } from 'react'

import { swallowNextClick } from '../lib/longPress'
import { EASE_MOVE } from '../lib/motion'
import { apart, between, type Point } from './usePinch'

/** Where the map is seen from: a point of the map is on screen at its place
 * times `scale`, plus `x` and `y`. */
export interface View extends Point {
  scale: number
}

/** How far the camera can go: the part of the map that it shows, and its
 * least and greatest scales. */
export interface Limits {
  left: number
  top: number
  right: number
  bottom: number
  least: number
  most: number
}

export interface Camera {
  view: () => View
  /** Takes it as near to a view as the limits allow, at once or in `ms`
   * milliseconds. */
  go: (view: View, limits: Limits, ms?: number) => void
}

/** How long it takes to get to an island, or back. */
export const TRAVEL_MS = 450

/** How far a pointer moves before it is a drag rather than a press. */
const SLOP_PX = 6
/** How long the last part of a drag is that tells how fast it was. */
const SPEED_MS = 80
/** How long a flick takes to lose about two thirds of its speed, and the
 * speed at which it stops, in pixels per millisecond. */
const SLOWING_MS = 325
const STILL = 0.04

/** How much larger the map gets for each pixel the wheel turns. A pinch on a
 * touchpad comes as a wheel too, that turns much less. */
const WHEEL = 0.0016
const WHEEL_PINCH = 0.01
/** The height of a line, for a wheel that counts in lines. */
const LINE_PX = 32
/** How long the map takes to do most of what the wheel asked for. */
const WHEEL_MS = 60

interface Sample extends Point {
  at: number
}

const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value))

/**
 * Moves over a map that fills `boxRef`: a finger or the mouse drags it, a
 * flick carries it on, and two fingers or the wheel make it larger around
 * them.
 *
 * `onDraw` is called with each view, to draw it by hand rather than through
 * a render, so that it keeps up with the finger. `onRest` is called once it
 * stops.
 */
export function useMapCamera(
  boxRef: RefObject<HTMLElement | null>,
  handlers: { onDraw: (view: View) => void; onRest: (view: View) => void },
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

    const scaleWithin = (scale: number) => clamp(scale, limits.least, limits.most)

    /** The nearest view that the limits allow. What is smaller than the box
     * goes in its middle. */
    function within({ x, y, scale }: View): View {
      const hold = (at: number, from: number, to: number, size: number) => {
        const [first, last] = [size - to * scale, -from * scale]
        return first > last ? (first + last) / 2 : clamp(at, first, last)
      }
      return {
        x: hold(x, limits.left, limits.right, box.clientWidth),
        y: hold(y, limits.top, limits.bottom, box.clientHeight),
        scale,
      }
    }

    /** With another scale, and the same point of the map at `point`. */
    function scaledAt(from: View, point: Point, scale: number): View {
      const by = scaleWithin(scale) / from.scale
      return within({ x: point.x - (point.x - from.x) * by, y: point.y - (point.y - from.y) * by, scale: from.scale * by })
    }

    function draw(next: View) {
      view = viewRef.current = next
      // As a page is that can be scrolled up (see PullToSearch).
      box.toggleAttribute('data-scrolled', view.y < -limits.top * view.scale - 1)
      handlersRef.current.onDraw(view)
    }

    function stop() {
      cancelAnimationFrame(frame)
      frame = 0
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
          frame = 0
          handlersRef.current.onRest(view)
        }
      }
      frame = requestAnimationFrame(next)
    }

    function go(goal: View, nextLimits: Limits, ms = 0) {
      limits = limitsRef.current = nextLimits
      const to = within({ ...goal, scale: scaleWithin(goal.scale) })
      if (ms === 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        stop()
        draw(to)
        handlersRef.current.onRest(view)
        return
      }
      const from = view
      // An animation of nothing, which says how far along the curve it is:
      // the islands move along the same one.
      const clock = new Animation(new KeyframeEffect(box, null, { duration: ms, easing: EASE_MOVE, fill: 'forwards' }))
      clock.play()
      run(() => {
        const share = clock.effect!.getComputedTiming().progress ?? 0
        if (view === to) return null
        if (share >= 1) return to
        const along = (key: keyof View) => from[key] + (to[key] - from[key]) * share
        return { x: along('x'), y: along('y'), scale: along('scale') }
      })
    }

    // Any of its own moves, from a finger on.
    let samples: Sample[] = []
    let dragging = false
    let stopped = false

    function press() {
      stopped = frame !== 0
      stop()
      dragging = false
      samples = []
    }

    /** Follows a finger or the mouse. Whether it is a drag by now. */
    function drag(next: Sample): boolean {
      const last = samples.at(-1)
      if (!dragging) {
        if (last && apart(last, next) < SLOP_PX) return false
        if (last) dragging = true
        samples = []
      } else if (last) draw(within({ ...view, x: view.x + next.x - last.x, y: view.y + next.y - last.y }))
      samples = [...samples.filter(({ at }) => next.at - at < SPEED_MS), next]
      return dragging
    }

    function letGo(now: number) {
      const [first, last] = [samples[0], samples.at(-1)]
      samples = []
      if (!dragging) return
      dragging = false
      // Held still before it was let go, it stays there.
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
        // At the edges of the map it is over, or the next tap would do nothing
        // but stop it.
        return way > 0 && next.x === view.x && next.y === view.y ? null : next
      })
    }

    const at = ({ clientX, clientY }: { clientX: number; clientY: number }): Point => {
      const { left, top } = box.getBoundingClientRect()
      return { x: clientX - left, y: clientY - top }
    }

    // Two fingers: where they were, and the view then.
    let pinch: { spread: number; middle: Point; view: View } | null = null

    function startTouch(event: TouchEvent) {
      if (event.touches.length === 2) {
        const [a, b] = [at(event.touches[0]), at(event.touches[1])]
        stop()
        pinch = { spread: apart(a, b), middle: between(a, b), view }
        dragging = true
        samples = []
      } else if (event.touches.length === 1) {
        pinch = null
        press()
        samples = [{ ...at(event.touches[0]), at: event.timeStamp }]
      }
    }

    function moveTouch(event: TouchEvent) {
      if (pinch && event.touches.length >= 2) {
        event.preventDefault()
        const [a, b] = [at(event.touches[0]), at(event.touches[1])]
        const middle = between(a, b)
        const { x, y, scale } = scaledAt(pinch.view, pinch.middle, pinch.view.scale * (apart(a, b) / pinch.spread))
        draw(within({ x: x + middle.x - pinch.middle.x, y: y + middle.y - pinch.middle.y, scale }))
      } else if (event.touches.length === 1 && (samples.length > 0 || dragging)) {
        if (drag({ ...at(event.touches[0]), at: event.timeStamp })) event.preventDefault()
      }
    }

    function endTouch(event: TouchEvent) {
      if (event.touches.length > 0) {
        // The finger that stays goes on dragging, from where it is.
        pinch = null
        samples = []
        return
      }
      // A tap that stops the map does nothing else, nor does a drag.
      if ((stopped || dragging) && event.cancelable) event.preventDefault()
      pinch = null
      letGo(event.timeStamp)
    }

    function startMouse(event: PointerEvent) {
      if (event.pointerType !== 'mouse' || event.button !== 0) return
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

    // What the wheel asked for, which the map follows.
    let asked: View | null = null

    function turnWheel(event: WheelEvent) {
      event.preventDefault()
      if (dragging) return
      const turn = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * LINE_PX : event.deltaY
      const by = Math.exp(-clamp(turn, -240, 240) * (event.ctrlKey ? WHEEL_PINCH : WHEEL))
      const from = frame !== 0 && asked ? asked : view
      const goal = scaledAt(from, at(event), from.scale * by)
      asked = goal
      let last = performance.now()
      run(() => {
        const now = performance.now()
        const share = 1 - Math.exp((last - now) / WHEEL_MS)
        last = now
        if (view === goal) return null
        if (Math.abs(goal.scale / view.scale - 1) < 0.001 && apart(goal, view) < 0.5) return goal
        const along = (key: keyof View) => view[key] + (goal[key] - view[key]) * share
        return { x: along('x'), y: along('y'), scale: along('scale') }
      })
    }

    cameraRef.current = { view: () => view, go }
    box.addEventListener('touchstart', startTouch, { passive: true })
    box.addEventListener('touchmove', moveTouch, { passive: false })
    box.addEventListener('touchend', endTouch, { passive: false })
    box.addEventListener('touchcancel', endTouch)
    box.addEventListener('pointerdown', startMouse)
    box.addEventListener('wheel', turnWheel, { passive: false })
    return () => {
      stop()
      cameraRef.current = null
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
