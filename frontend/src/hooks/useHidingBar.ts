import { useLayoutEffect, type RefObject } from 'react'
import { useLocation } from 'react-router-dom'

import { isTypingTarget } from '../lib/keyboard'

/** How far back up a page goes, in pixels, before the bar starts to return:
 * a small correction while reading does not bring it. */
const SHOW_AFTER = 40

const TOUCHES = ['pointerdown', 'wheel', 'keydown'] as const

/**
 * Lets the bar at the top of a phone leave along with the page as it scrolls
 * down, and come back with it on the way up, as if it were part of the page
 * a little further up. Let go halfway, it goes on to the nearer end. Anything new in it brings it
 * back too.
 *
 * The bar lies over the page, which leaves it its room (`--top-bar`), so
 * that nothing is laid out again as it moves. At rest, `data-bar-away` on
 * the column says that it is out of sight. In between, how far it has gone
 * (`--bar-away`) is set on what moves alone (see `.phone-column` in
 * index.css).
 *
 * With `held` it stays: it is asking something.
 */
export function useHidingBar(
  columnRef: RefObject<HTMLElement | null>,
  barRef: RefObject<HTMLElement | null>,
  { phone, held }: { phone: boolean; held: boolean },
) {
  const { pathname } = useLocation()

  // Started again on another page, which is entered with the bar in place.
  useLayoutEffect(() => {
    const column = columnRef.current
    const bar = barRef.current
    if (!phone || !column || !bar) return
    // What scrolls the page, known once it is touched: a page put back where
    // it was left keeps the bar. A small region of a page is none of it.
    let scroller: HTMLElement | null = null
    let top = 0
    let moving = false
    // Out of sight, how much of the way up is left before it starts to return.
    let slack = SHOW_AFTER

    // The headings at the top of the page go along with the bar.
    const style = (css: string) => {
      bar.style.cssText = css
      for (const heading of column.querySelectorAll<HTMLElement>('.pinned-heading')) heading.style.cssText = css
    }
    function rest(away: boolean) {
      moving = false
      column!.toggleAttribute('data-bar-away', away)
      style('')
    }
    const show = () => rest(false)
    function measure() {
      const computed = getComputedStyle(bar!)
      const length = (name: string) => parseFloat(computed.getPropertyValue(name))
      return { away: length('--bar-away'), travel: length('--bar-travel') }
    }

    function handleTouch(event: Event) {
      const touched = (event.target as Element).closest<HTMLElement>('main, [data-page-scroll]')
      if (!touched || touched === scroller) return
      scroller = touched
      top = touched.scrollTop
    }
    function handleScroll(event: Event) {
      if (!scroller || event.target !== scroller) return
      // Not past either end, where an iPhone bounces.
      const now = Math.max(0, Math.min(scroller.scrollTop, scroller.scrollHeight - scroller.clientHeight))
      let step = now - top
      top = now
      // Not away from its search while it is typed in.
      if (isTypingTarget(document.activeElement) && bar!.contains(document.activeElement)) return
      const { away, travel } = measure()
      if (away < travel) {
        slack = SHOW_AFTER
      } else {
        const left = slack + step
        slack = Math.max(0, Math.min(left, SHOW_AFTER))
        step = Math.min(0, left)
      }
      const next = Math.max(0, Math.min(away + step, travel, now))
      if (next === away) return
      moving = true
      style(`--bar-away: ${next}px; transition: none`)
    }
    function handleScrollEnd() {
      if (!moving) return
      const { away, travel } = measure()
      // Near the top of the page, there would be nothing in its place.
      rest(away > travel / 2 && top >= travel)
    }

    // Taller, it has something to say, such as that the server is away.
    const observer = new ResizeObserver(() => {
      column.style.setProperty('--top-bar', `${bar.getBoundingClientRect().height}px`)
      show()
    })
    observer.observe(bar)
    bar.addEventListener('focusin', show)
    for (const type of TOUCHES) column.addEventListener(type, handleTouch, { capture: true, passive: true })
    if (!held) {
      column.addEventListener('scroll', handleScroll, { capture: true, passive: true })
      column.addEventListener('scrollend', handleScrollEnd, { capture: true })
    }
    return () => {
      observer.disconnect()
      bar.removeEventListener('focusin', show)
      for (const type of TOUCHES) column.removeEventListener(type, handleTouch, { capture: true })
      column.removeEventListener('scroll', handleScroll, { capture: true })
      column.removeEventListener('scrollend', handleScrollEnd, { capture: true })
      show()
    }
  }, [columnRef, barRef, phone, held, pathname])
}
