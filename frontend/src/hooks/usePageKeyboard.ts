import { useEffect, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'

import { keyboardCut } from '../lib/phoneKeyboard'

/**
 * Whether a phone's keyboard is up for a field of the page, which then has
 * better uses for the little room left than the bar along the bottom.
 *
 * Up for a field of something over the page (a sheet, the game panel, the
 * search), the page behind stays as tall as it was: laying it out again would
 * hold up what is moving over it.
 */
export function usePageKeyboard(pageRef: RefObject<HTMLElement | null>): boolean {
  const [up, setUp] = useState(false)
  useEffect(() => {
    function handleResize() {
      const page = pageRef.current
      if (!page) return
      const cut = keyboardCut()
      const ours = page.contains(document.activeElement)
      page.style.height = cut && !ours ? `${window.innerHeight + cut}px` : ''
      // Within the frame that has the new height: a moment later, the bar
      // would show halfway up the screen first.
      flushSync(() => setUp(cut > 0 && ours))
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [pageRef])
  return up
}
