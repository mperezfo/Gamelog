import { useEffect, type RefObject } from 'react'

/** How far a finger moves before it is a drag rather than a press. */
const SLOP_PX = 6
/** How long the last part of a drag is that tells how fast it was. */
const SPEED_MS = 80
/** How long a flick takes to lose about two thirds of its speed, and the
 * speed at which it stops, in pixels per millisecond. */
const SLOWING_MS = 325
const STILL = 0.02

interface Sample {
  x: number
  y: number
  at: number
}

/**
 * Lets a finger scroll `ref` freely in both directions at once, and a flick
 * carry it on. The browser's own scroll goes only up and down or only
 * sideways, unless the finger moves at about 45 degrees.
 *
 * A touch that stops a flick does nothing else, as in the browser's own.
 */
export function useDragScroll(ref: RefObject<HTMLElement | null>, enabled: boolean) {
  useEffect(() => {
    const box = ref.current
    if (!enabled || !box) return
    let samples: Sample[] = []
    let dragging = false
    let stopped = false
    let frame = 0
    // Its own place, as the element's is rounded.
    let place = { x: 0, y: 0 }

    function moveTo(x: number, y: number) {
      place = {
        x: Math.max(0, Math.min(box!.scrollWidth - box!.clientWidth, x)),
        y: Math.max(0, Math.min(box!.scrollHeight - box!.clientHeight, y)),
      }
      box!.scrollTo(place.x, place.y)
    }

    function glide(speed: { x: number; y: number }) {
      const from = place
      const start = performance.now()
      const fastest = Math.hypot(speed.x, speed.y)
      const step = () => {
        const left = Math.exp((start - performance.now()) / SLOWING_MS)
        const way = SLOWING_MS * (1 - left)
        moveTo(from.x + speed.x * way, from.y + speed.y * way)
        frame = fastest * left > STILL ? requestAnimationFrame(step) : 0
      }
      frame = requestAnimationFrame(step)
    }

    const sampleOf = (event: TouchEvent): Sample => ({
      x: event.touches[0].clientX,
      y: event.touches[0].clientY,
      at: event.timeStamp,
    })

    function handleStart(event: TouchEvent) {
      stopped = frame !== 0
      cancelAnimationFrame(frame)
      frame = 0
      dragging = false
      // A second finger is a pinch, which is the browser's.
      samples = event.touches.length === 1 ? [sampleOf(event)] : []
      place = { x: box!.scrollLeft, y: box!.scrollTop }
    }

    function handleMove(event: TouchEvent) {
      const last = samples.at(-1)
      if (!last) return
      const next = sampleOf(event)
      if (!dragging) {
        if (Math.hypot(next.x - last.x, next.y - last.y) < SLOP_PX) return
        dragging = true
        samples = []
      } else moveTo(place.x + last.x - next.x, place.y + last.y - next.y)
      event.preventDefault()
      samples = [...samples.filter(({ at }) => next.at - at < SPEED_MS), next]
    }

    function handleEnd(event: TouchEvent) {
      const [first, last] = [samples[0], samples.at(-1)]
      samples = []
      if (!dragging) {
        if (stopped) event.preventDefault()
        return
      }
      dragging = false
      // Held still before it was lifted, it stays there.
      if (!first || !last || last.at === first.at || event.timeStamp - last.at > SPEED_MS) return
      const time = last.at - first.at
      glide({ x: (first.x - last.x) / time, y: (first.y - last.y) / time })
    }

    box.addEventListener('touchstart', handleStart, { passive: true })
    box.addEventListener('touchmove', handleMove, { passive: false })
    box.addEventListener('touchend', handleEnd, { passive: false })
    box.addEventListener('touchcancel', handleEnd)
    return () => {
      cancelAnimationFrame(frame)
      box.removeEventListener('touchstart', handleStart)
      box.removeEventListener('touchmove', handleMove)
      box.removeEventListener('touchend', handleEnd)
      box.removeEventListener('touchcancel', handleEnd)
    }
  }, [ref, enabled])
}
