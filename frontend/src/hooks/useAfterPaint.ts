import { useEffect, useState } from 'react'

/** A value, once what it changed on the page has been painted: for an
 * animation that goes with a change slow to draw, such as the one between
 * the grid and the table of a large library. Firefox counts the drawing as
 * part of the animation, which would be over by the time it is seen. */
export function useAfterPaint<T>(value: T): T {
  const [painted, setPainted] = useState(value)
  useEffect(() => {
    // The first frame may be the one that draws the change.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setPainted(value))
    })
    return () => cancelAnimationFrame(frame)
  }, [value])
  return painted
}
