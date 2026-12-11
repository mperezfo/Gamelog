import type { ReactNode } from 'react'

import { useEdgeFade } from '../hooks/useEdgeFade'

/** A horizontally scrolling strip of cover cards: Top rated, Best of each
 * genre, and the Coming up panel's other upcoming releases. */
export function Gallery({ children }: { children: ReactNode }) {
  const fadeRef = useEdgeFade('x')
  // The padding leaves room around the cards for a tap ripple that spreads
  // beyond them, which the scroll container would otherwise clip; the
  // negative margins take it back out of the layout.
  return (
    <div ref={fadeRef} className="-mx-2 -mt-2 -mb-1 flex gap-3 overflow-x-auto p-2">
      {children}
    </div>
  )
}
