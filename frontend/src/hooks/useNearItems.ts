import { startTransition, useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'

/** How far past the screen, each way, items are drawn whole ahead of being
 * scrolled to, and how little of that can be left before going on. In
 * screens, like the one below. */
const AHEAD = 1.5
const LEAST = 0.75

/** The same for what cannot wait, as the list shows or the page jumps. */
const EDGE = 0.25

/** The items from `from` up to `to`, which is not one of them. */
interface Range {
  from: number
  to: number
}

const NONE: Range = { from: 0, to: 0 }

/**
 * Which items of a long list are on the screen or near it, for a list that
 * draws only those whole and leaves the rest as a lighter element with the
 * same text and the same height. Every item stays in the page that way: the
 * browser's own search finds it, the arrow keys go to it, and the scrollbar
 * knows how long the list is.
 *
 * `listRef` is the element whose children are the items, one under another
 * or in rows. What scrolls it is the page (see `data-page-scroll`), or the
 * list itself with `data-list-scroll`.
 *
 * What is on the screen is there from the first frame, also after a jump to
 * the other end. The rest is drawn while nothing else needs doing. With
 * `first`, that many are taken to be on the screen as the list appears (see
 * useOpening), rather than looking for them, which has the browser lay the
 * page out twice.
 */
export function useNearItems(listRef: RefObject<HTMLElement | null>, items: readonly unknown[], first = 0) {
  const [near, setNear] = useState<Range>(first > 0 && first < Infinity ? { from: 0, to: first } : NONE)
  // The last range asked for, which may still be on its way.
  const asked = useRef(near)

  const drawAhead = useCallback(() => {
    if (!listRef.current) return
    const next = itemsWithin(listRef.current, AHEAD)
    // One of several lists on the page, left behind.
    const left = next === NONE && asked.current !== NONE
    if (!left && covers(asked.current, itemsWithin(listRef.current, LEAST))) return
    asked.current = next
    startTransition(() => setNear(next))
  }, [listRef])

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    let drawn = near

    /** Draws what is on the screen, if any of it is not. */
    function drawScreen(draw: (update: () => void) => void) {
      if (covers(drawn, itemsWithin(list!, 0))) return
      drawn = joined(drawn, itemsWithin(list!, EDGE), itemsWithin(list!, AHEAD))
      asked.current = drawn
      draw(() => setNear(drawn))
    }
    // Before anything is painted, as React does with what an effect sets.
    drawScreen((update) => update())

    function handleMove() {
      drawScreen(flushSync)
      drawAhead()
    }
    const scroller = scrollerOf(list)
    scroller.addEventListener('scroll', handleMove, { passive: true })
    // Another width, or another size of cover, puts other items there.
    const observer = new ResizeObserver(handleMove)
    observer.observe(list)
    observer.observe(scroller)
    return () => {
      scroller.removeEventListener('scroll', handleMove)
      observer.disconnect()
    }
  }, [listRef, items, near, drawAhead])

  useEffect(drawAhead, [drawAhead, items, near])

  return (index: number) => index >= near.from && index < near.to
}

function covers(range: Range, wanted: Range): boolean {
  return wanted.from === wanted.to || (range.from <= wanted.from && range.to >= wanted.to)
}

/** `wanted`, with what is drawn next to it already, as far as `limit`. */
function joined(drawn: Range, wanted: Range, limit: Range): Range {
  if (drawn.to < wanted.from || drawn.from > wanted.to) return wanted
  return {
    from: Math.max(limit.from, Math.min(drawn.from, wanted.from)),
    to: Math.min(limit.to, Math.max(drawn.to, wanted.to)),
  }
}

function scrollerOf(list: HTMLElement): HTMLElement {
  return list.closest<HTMLElement>('[data-list-scroll], [data-page-scroll], main') ?? document.documentElement
}

/** The items on the screen, and within `reach` screens of it. */
function itemsWithin(list: HTMLElement, reach: number): Range {
  const screen = scrollerOf(list).getBoundingClientRect()
  const top = screen.top - reach * screen.height
  const bottom = screen.bottom + reach * screen.height
  const all = list.getBoundingClientRect()
  if (all.bottom <= top || all.top >= bottom) return NONE
  return {
    from: firstItem(list, (item) => item.bottom > top),
    to: firstItem(list, (item) => item.top >= bottom),
  }
}

/** The place of the first item that `is` true of, as of all those after it,
 * or how many there are. */
function firstItem(list: HTMLElement, is: (item: DOMRect) => boolean): number {
  let from = 0
  let to = list.children.length
  while (from < to) {
    const middle = (from + to) >> 1
    if (is(list.children[middle].getBoundingClientRect())) to = middle
    else from = middle + 1
  }
  return from
}
