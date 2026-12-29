import { useLayoutEffect, type RefObject } from 'react'
import { useLocation } from 'react-router-dom'

import { isTypingTarget } from '../lib/keyboard'
import { EASE_MOVE, MOVE_MS } from '../lib/motion'

const TOUCHES = ['pointerdown', 'wheel', 'keydown'] as const

/**
 * Lets the bar at the top of a phone leave along with the page as it scrolls
 * down, and come back with it on the way up, as if it were part of the page.
 * Let go halfway, it goes on to the nearer end. Anything new in it brings it
 * back too.
 *
 * The bar lies over the page, which leaves it its room (`--top-bar`). At
 * rest, `data-bar-away` on the column says that it is out of sight, and
 * index.css puts it there (see `.phone-column`). In between, it is tied to
 * the scroll itself: the browser moves both at once, however busy the app
 * is, and a bar moved from here would always be a frame behind.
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
    let timeline: AnimationTimeline | undefined
    let top = 0
    /** How far the bar goes. */
    let travel = 0
    /** Tied to the scroll, how far down it is that the bar is still whole. */
    let whole: number | null = null
    let moves: Animation[] = []

    const headings = () => Array.from(column.querySelectorAll<HTMLElement>('.pinned-heading'))

    function rest(away: boolean) {
      whole = null
      column!.toggleAttribute('data-bar-away', away)
      for (const move of moves) move.cancel()
      moves = []
    }

    /** At rest, sliding there from wherever it is. */
    function slide(away: boolean) {
      const pieces = [bar!, ...headings()]
      const before = pieces.map((piece) => piece.getBoundingClientRect().top)
      rest(away)
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const after = pieces.map((piece) => piece.getBoundingClientRect().top)
      pieces.forEach((piece, index) => {
        const by = before[index] - after[index]
        const to = piece === bar && away ? -travel : 0
        // Chrome may start it a little after the frame it is made in, which
        // would show the piece already there: hence the fill.
        const timing = { duration: MOVE_MS, easing: EASE_MOVE, fill: 'backwards' } as const
        if (by) moves.push(piece.animate({ translate: [`0 ${to + by}px`, `0 ${to}px`] }, timing))
      })
    }
    function show() {
      if (whole !== null || column!.hasAttribute('data-bar-away')) slide(false)
    }

    /** Ties the bar to the scroll, whole at `from`. All is put where it goes
     * out of sight, and held down from there by what is left of the way. */
    function follow(from: number) {
      rest(true)
      whole = from
      const gone = from + travel
      function hold(piece: HTMLElement, by: number, to: number) {
        moves.push(
          piece.animate(
            { translate: [`0 ${to + by}px`, `0 ${to}px`] },
            { duration: by, fill: 'both', timeline, rangeStart: `${gone - by}px`, rangeEnd: `${gone}px` },
          ),
        )
      }
      hold(bar!, travel, -travel)
      // The heading at the top of the page, and any that the bar is over.
      for (const heading of headings().reverse()) {
        const by = Math.min(travel, gone - pinnedFrom(heading, scroller!))
        if (by > 0) hold(heading, by, 0)
        if (by === travel) break
      }
    }

    /** Moves them by hand where the browser cannot tie them itself: Firefox,
     * and an older iPhone. Their time is counted in pixels. */
    function moveTo(now: number) {
      for (const move of moves) {
        move.pause()
        move.currentTime = now - whole! - travel + Number(move.effect!.getTiming().duration)
      }
    }

    function handleTouch(event: Event) {
      const touched = (event.target as Element).closest<HTMLElement>('main, [data-page-scroll]')
      if (!touched || touched === scroller) return
      scroller = touched
      timeline = 'ScrollTimeline' in window ? new ScrollTimeline({ source: touched }) : undefined
      top = touched.scrollTop
    }
    function handleScroll(event: Event) {
      if (!scroller || event.target !== scroller) return
      // Not past either end, where an iPhone bounces.
      const now = Math.max(0, Math.min(scroller.scrollTop, scroller.scrollHeight - scroller.clientHeight))
      const before = top
      top = now
      // Not away from its search while it is typed in.
      if (now === before || (isTypingTarget(document.activeElement) && bar!.contains(document.activeElement))) return
      if (whole === null) {
        travel = parseFloat(getComputedStyle(bar!).getPropertyValue('--bar-travel'))
        const away = -bar!.getBoundingClientRect().top
        if (now > before ? away > travel - 0.5 : away < 0.5) return
        follow(Math.max(0, before - away))
      }
      if (now <= whole!) rest(false)
      else if (now >= whole! + travel) rest(true)
      else if (!timeline) moveTo(now)
    }
    function handleScrollEnd() {
      if (whole === null) return
      // Near the top of the page, there would be nothing in its place.
      slide(top - whole > travel / 2 && top >= travel)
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

/** How far down the page is when `heading` gets to the top of it. Told from
 * what comes right after it, as the heading itself may be held there already. */
function pinnedFrom(heading: HTMLElement, scroller: HTMLElement): number {
  const place = heading.nextElementSibling!.getBoundingClientRect().top - heading.getBoundingClientRect().height
  const pinnedAt = parseFloat(getComputedStyle(scroller).paddingTop) + parseFloat(getComputedStyle(heading).top)
  return scroller.scrollTop + place - scroller.getBoundingClientRect().top - pinnedAt
}
