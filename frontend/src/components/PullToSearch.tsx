import { useEffect, useRef, type RefObject } from 'react'

import { COMMANDS } from '../commands/catalogue'
import { isPageCovered } from '../lib/keyboard'
import { EASE_MOVE, FADE_MS, LAYER_MS, MOVE_MS } from '../lib/motion'
import { SearchIcon } from './icons'

/** How far down the page comes, in pixels, for the search to open: enough to
 * show the whole field. From there on it gives way less and less. */
const OPENS_AT = 60
const MOST = 88
/** How much of the finger's way the page follows. */
const SHARE = 0.5

/** What a finger drags, or selects text in, by itself. */
const OWN_DRAG = 'input, textarea, select, [role="slider"]'

/**
 * Pulls the page down, bar and all, to search everything, where a browser
 * would reload it: the installed app on a phone only. The field that comes up
 * in the room it leaves is a picture of the one in the search screen, which
 * takes its place.
 */
export function PullToSearch({ pageRef, onOpen }: { pageRef: RefObject<HTMLElement | null>; onOpen: () => void }) {
  const fieldRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const page = pageRef.current
    const field = fieldRef.current
    if (!page || !field) return
    let start: { x: number; y: number } | null = null
    let pulling = false
    // How far down the page was: it may still be on its way back.
    let from = 0
    let pulled = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    function place(y: number, ms = 0) {
      if (pulled < OPENS_AT && y >= OPENS_AT) navigator.vibrate?.(8)
      pulled = y
      const share = Math.min(1, y / OPENS_AT)
      const timing = `${ms}ms ${EASE_MOVE}`
      // Less the room it leaves for the clock, which would cover the field,
      // and what would come down over the bar at the bottom.
      page!.style.cssText = `translate: 0 ${y}px;
        clip-path: inset(min(${y}px, env(safe-area-inset-top)) 0 ${y}px);
        transition: translate ${timing}, clip-path ${timing}`
      field!.style.cssText = `visibility: visible;
        scale: ${0.86 + 0.14 * share};
        opacity: ${Math.max(0, share * 1.4 - 0.4)};
        transition: scale ${timing}, opacity ${timing}, color ${FADE_MS}ms`
      field!.toggleAttribute('data-ready', y >= OPENS_AT)
    }
    function rest() {
      pulled = 0
      page!.style.cssText = ''
      field!.style.cssText = ''
      field!.removeAttribute('data-ready')
    }
    function letGo(opens: boolean) {
      start = null
      if (!pulling) return
      pulling = false
      if (opens) onOpen()
      else if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) rest()
      else place(0, MOVE_MS)
      // The page stays where it is until the search has covered it.
      timer = setTimeout(rest, opens ? LAYER_MS + 50 : MOVE_MS)
    }

    function handleStart(event: TouchEvent) {
      if (event.touches.length > 1) {
        letGo(false)
        return
      }
      const target = event.target as Element
      if (target.closest(OWN_DRAG)) return
      for (let node: Element | null = target; node && node !== page; node = node.parentElement) {
        // The genre map has no scroll, so it sets this attribute (see
        // useMapCamera).
        if (node.scrollTop > 0 || node.hasAttribute('data-scrolled')) return
      }
      const { clientX: x, clientY: y } = event.touches[0]
      start = { x, y }
    }
    function handleMove(event: TouchEvent) {
      if (!start) return
      const dx = event.touches[0].clientX - start.x
      const dy = event.touches[0].clientY - start.y
      if (!pulling) {
        if (!dx && !dy) return
        // To the side or up, already a scroll, or with the menu open that a
        // held finger brings.
        if (dy <= Math.abs(dx) || !event.cancelable || isPageCovered()) {
          start = null
          return
        }
        pulling = true
        from = page!.getBoundingClientRect().top
        clearTimeout(timer)
      }
      event.preventDefault()
      const way = Math.max(0, from + dy * SHARE)
      place(way < OPENS_AT ? way : OPENS_AT + (MOST - OPENS_AT) * (1 - Math.exp((OPENS_AT - way) / 60)))
    }
    const handleEnd = () => letGo(pulled >= OPENS_AT)
    const handleCancel = () => letGo(false)

    page.addEventListener('touchstart', handleStart, { passive: true })
    page.addEventListener('touchmove', handleMove, { passive: false })
    page.addEventListener('touchend', handleEnd)
    page.addEventListener('touchcancel', handleCancel)
    return () => {
      page.removeEventListener('touchstart', handleStart)
      page.removeEventListener('touchmove', handleMove)
      page.removeEventListener('touchend', handleEnd)
      page.removeEventListener('touchcancel', handleCancel)
      clearTimeout(timer)
      rest()
    }
  }, [pageRef, onOpen])

  return (
    <div aria-hidden="true" className="pad-top-safe pointer-events-none absolute inset-x-0 top-0 z-10">
      <div
        ref={fieldRef}
        className="invisible mx-3 my-1.5 flex h-10 items-center gap-2.5 rounded-[10px] bg-sunken pl-2.5 text-[17px] text-ink-faint data-ready:text-ink"
      >
        <SearchIcon className="size-[18px]" />
        {COMMANDS.search.label}…
      </div>
    </div>
  )
}
