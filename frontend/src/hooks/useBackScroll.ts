import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

import { recalledScroll, rememberScroll, restoreScroll } from '../lib/scrollMemory'

/**
 * Puts a page that scrolls a region of its own (like the Games list) back
 * where it was when Back or Forward returns to it. The shell does the same
 * for `main`, which most pages scroll in (see AppShell).
 *
 * `scroller` is the element that scrolls, read when it is needed; `ready`
 * says its content is there to scroll to.
 */
export function useBackScroll(scroller: () => HTMLElement | null | undefined, ready: boolean) {
  const { key } = useLocation()
  const navigationType = useNavigationType()
  const scrollerRef = useRef(scroller)
  useEffect(() => {
    scrollerRef.current = scroller
  })

  // Read as it scrolls: by the time the page is left, its element may be
  // gone already.
  const top = useRef(0)
  useEffect(() => {
    function handleScroll(event: Event) {
      const element = scrollerRef.current()
      if (element && event.target === element) top.current = element.scrollTop
    }
    document.addEventListener('scroll', handleScroll, { capture: true, passive: true })
    return () => document.removeEventListener('scroll', handleScroll, { capture: true })
  }, [])

  // Written down against the entry it was at, as that entry is left: for
  // another page, or for the game panel opening over this one.
  useEffect(() => () => rememberScroll(key, top.current), [key])

  // Where the entry the page was entered on had been left, read as the page
  // is entered: before the effect above, run and undone once on mounting as
  // React's strict mode does, writes the new page's top over it. Put back
  // once, so that a second run does not undo it either.
  const [target] = useState(() => (navigationType === 'POP' ? recalledScroll(key) : undefined))
  const restored = useRef(false)
  useEffect(() => {
    if (!ready || restored.current) return
    restored.current = true
    const element = scrollerRef.current()
    if (element && target !== undefined) restoreScroll(element, target)
  }, [ready, target])
}
