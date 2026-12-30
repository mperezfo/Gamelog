import { startTransition, useEffect, useState } from 'react'
import { useNavigationType } from 'react-router-dom'

/**
 * True until a page's first frame is on the screen, for a long list to draw
 * only what the screen has room for in it, and the rest right after: the page
 * opens as fast as if the list were a short one.
 *
 * For the page and not for each list in it: one that takes the place of
 * another half way down, as the views of the Games page do, has to be whole
 * from the start, or the page would jump to its top. Nor for a page that
 * Back, Forward or a reload returns to, which goes to where it was left.
 */
export function useOpening(): boolean {
  const returning = useNavigationType() === 'POP'
  const [opening, setOpening] = useState(!returning)
  useEffect(() => {
    // The first frame is the one that paints it.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => startTransition(() => setOpening(false)))
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  return opening
}
