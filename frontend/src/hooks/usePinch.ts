import { useRef, type PointerEvent } from 'react'

export interface Point {
  x: number
  y: number
}

export const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export const between = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

/** Where each finger down is, by its pointer's id. */
export type Fingers = Map<number, Point>

/** For an image that a pinch opens over the whole screen: `onPinch` is called
 * as a second finger lands on it, and the pinch goes on there, with these
 * fingers (see CoverViewer). */
export function usePinch(onPinch: () => void) {
  const fingersRef = useRef<Fingers>(new Map())

  const pinchProps = {
    onPointerDown(event: PointerEvent) {
      if (event.pointerType !== 'touch') return
      fingersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
      if (fingersRef.current.size === 2) onPinch()
    },
    onPointerMove(event: PointerEvent) {
      const finger = fingersRef.current.get(event.pointerId)
      if (finger) Object.assign(finger, { x: event.clientX, y: event.clientY })
    },
    onLostPointerCapture: (event: PointerEvent) => fingersRef.current.delete(event.pointerId),
  }

  return { fingersRef, pinchProps }
}
