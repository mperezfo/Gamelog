import { useEffect, useRef, type RefObject } from 'react'

import { bumpRing, glideTo, scrollGoal, slideRing } from '../lib/arrowMotion'
import { ignoreRestingPointer } from '../lib/inputModality'
import { COVERING, isPageCovered, isTypingTarget } from '../lib/keyboard'

/** How long the selection rests on an item before `onRest`. */
const REST_MS = 150

interface ArrowSelection {
  /** What holds the items: each of its children is one, and takes focus. */
  items: RefObject<HTMLElement | null>
  /** What scrolls them. */
  scroller: RefObject<HTMLElement | null>
  /** The page's search box: Down in it goes to the first result. */
  search: RefObject<HTMLElement | null>
  /** Whether the items already show what is typed in the search box. */
  settled: boolean
  /** Called with the place of an item the selection stays on, not of those
   * it only goes past. */
  onRest: (index: number) => void
  /** Whether the items go one under another, as a table's rows, rather than
   * in a grid. Left and Right are then the browser's, to scroll sideways. */
  isList: boolean
}

/** The item selected last. */
interface Last {
  item: HTMLElement
  index: number
  /** Whether it still is, as far as the user knows: also while something it
   * opened covers the page, and once it is gone from the page. */
  selected: boolean
}

/**
 * Moves a selection through a grid or a list with the arrow keys. The
 * selected item is the focused one, so Enter opens it, and closing the game
 * panel comes back to it. Tab moves it too, and Home and End take it to
 * either end. Escape clears it.
 *
 * With nothing selected, an arrow goes back to the item selected last if it
 * is on screen, or else to the first row on screen, lined up with the top,
 * in the same column. An item that goes away while selected, such as a game
 * deleted, leaves the selection to the one that takes its place.
 */
export function useArrowSelection({ items, scroller, search, settled, onRest, isList }: ArrowSelection) {
  // Down was pressed in the search box before the results caught up with it.
  const waiting = useRef(false)
  const last = useRef<Last | null>(null)
  // The column Up and Down keep to, through a shorter last row.
  const column = useRef(0)
  const onRestRef = useRef(onRest)
  useEffect(() => {
    onRestRef.current = onRest
  })

  useEffect(() => {
    if (!settled || !waiting.current) return
    waiting.current = false
    const first = items.current?.children[0]
    // Unless the box was left in the meantime.
    if (first && scroller.current && search.current?.contains(document.activeElement)) {
      select(first as HTMLElement, scroller.current)
    }
  }, [settled, items, scroller, search])

  // On every render, any of which may have taken the selected item away, or
  // closed the panel that kept the selection from moving on.
  useEffect(() => {
    const gone = last.current
    if (!gone?.selected || gone.item.isConnected || isPageCovered()) return
    const focused = document.activeElement
    if (focused && focused !== document.body && !focused.closest('[inert]')) return
    const list = items.current?.children
    const next = list?.[Math.min(gone.index, list.length - 1)]
    if (next) (next as HTMLElement).focus({ preventScroll: true })
  })

  useEffect(() => {
    let resting: number | undefined
    function handleFocusIn(event: FocusEvent) {
      clearTimeout(resting)
      const target = event.target as HTMLElement
      if (target.parentElement !== items.current) {
        if (last.current && !target.closest(COVERING)) last.current.selected = false
        return
      }
      const list = Array.from(items.current!.children) as HTMLElement[]
      const index = list.indexOf(target)
      column.current = index % columnsOf(list)
      last.current = { item: target, index, selected: true }
      resting = window.setTimeout(() => onRestRef.current(index), REST_MS)
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
      const view = scroller.current
      const list = Array.from(items.current?.children ?? []) as HTMLElement[]
      if (!view || list.length === 0 || isPageCovered()) return
      const focused = document.activeElement
      const current = list.findIndex((item) => item === focused)

      if (event.key === 'Tab') {
        const next = list[current + (event.shiftKey ? -1 : 1)]
        // Past either end it goes on to the rest of the page.
        if (current < 0 || !next) return
        // Nor over a link inside an item, which has a stop of its own.
        if ((event.shiftKey ? next : list[current]).querySelector('a, button')) return
        event.preventDefault()
        select(next, view, { previous: list[current], held: event.repeat })
        return
      }
      if (event.shiftKey) return

      if (event.key === 'Escape') {
        if (current < 0) return
        list[current].blur()
        if (last.current) last.current.selected = false
        return
      }
      if (event.key === 'Home' || event.key === 'End') {
        if (current < 0) return
        event.preventDefault()
        const next = event.key === 'Home' ? 0 : list.length - 1
        if (next !== current) select(list[next], view, { previous: list[current], fade: true })
        return
      }
      if (!event.key.startsWith('Arrow')) return
      if (isList && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) return

      if (focused instanceof HTMLInputElement && search.current?.contains(focused)) {
        if (event.key !== 'ArrowDown') return
        event.preventDefault()
        if (settled) select(list[0], view)
        else waiting.current = true
        return
      }
      if (isTypingTarget(focused)) return

      event.preventDefault()
      const top = scrollGoal(view)
      const onScreen = (item: HTMLElement) => {
        const place = placeIn(view, item)
        return place.bottom > top && place.top < top + view.clientHeight
      }
      const columns = columnsOf(list)

      if (current >= 0 && onScreen(list[current])) {
        const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown'
        // Only a shorter last row puts it in another column than its own.
        const inLastRow = Math.floor(current / columns) === Math.floor((list.length - 1) / columns)
        const kept = inLastRow ? Math.min(column.current, columns - 1) : current % columns
        const next = neighbour(list.length, columns, current, kept, event.key)
        if (next === current) {
          if (!event.repeat) bumpRing(list[current], event.key)
          return
        }
        select(list[next], view, {
          previous: list[current],
          held: event.repeat,
          // From the end of a row to the start of the next, or back.
          fade: !vertical && Math.floor(next / columns) !== Math.floor(current / columns),
        })
        if (vertical) column.current = kept
        return
      }

      const recent = last.current?.item
      if (current < 0 && recent && list.includes(recent) && onScreen(recent)) {
        select(recent, view, { previous: recent, fade: true })
        return
      }
      // Not a row with more than half of it cut off at the top.
      const first = list.findIndex((item) => {
        const place = placeIn(view, item)
        return (place.top + place.bottom) / 2 > top
      })
      if (first >= 0) select(list[Math.min(list.length - 1, first + Math.min(column.current, columns - 1))], view)
    }
    document.addEventListener('focusin', handleFocusIn)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      clearTimeout(resting)
      document.removeEventListener('focusin', handleFocusIn)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [items, scroller, search, settled, isList])
}

function columnsOf(list: HTMLElement[]): number {
  const wrap = list.findIndex((item) => item.offsetTop > list[0].offsetTop)
  return wrap === -1 ? list.length : wrap
}

/** The item an arrow goes to from the one at `index`, of `count`. Left and
 * Right run on from one row to the next. Up and Down keep to `column`, or
 * the last one of a shorter last row. */
function neighbour(count: number, columns: number, index: number, column: number, key: string): number {
  const last = count - 1
  const row = Math.floor(index / columns)
  switch (key) {
    case 'ArrowLeft':
      return Math.max(0, index - 1)
    case 'ArrowRight':
      return Math.min(last, index + 1)
    case 'ArrowUp':
      return row > 0 ? (row - 1) * columns + column : index
    default:
      return row < Math.floor(last / columns) ? Math.min(last, (row + 1) * columns + column) : index
  }
}

/** Where `item` is along what `scroller` scrolls, its scroll margin
 * included. */
function placeIn(scroller: HTMLElement, item: HTMLElement) {
  const offset = scroller.scrollTop - scroller.getBoundingClientRect().top
  const { scrollMarginTop, scrollMarginBottom } = getComputedStyle(item)
  const { top, bottom } = item.getBoundingClientRect()
  return { top: top + offset - parseFloat(scrollMarginTop), bottom: bottom + offset + parseFloat(scrollMarginBottom) }
}

/** Selects `item`. Coming from `previous`, the ring slides across, unless
 * told to `fade`, and the page scrolls as far as it takes to show the item
 * whole; otherwise the item goes to the top. */
function select(
  item: HTMLElement,
  scroller: HTMLElement,
  { previous, held = false, fade = false }: { previous?: HTMLElement; held?: boolean; fade?: boolean } = {},
) {
  const { top, bottom } = placeIn(scroller, item)
  const goal = scrollGoal(scroller)
  ignoreRestingPointer()
  if (previous && !fade) slideRing(previous, item, held)
  item.focus({ preventScroll: true })
  if (!previous || top < goal) glideTo(scroller, top, held)
  else if (bottom > goal + scroller.clientHeight) glideTo(scroller, Math.min(top, bottom - scroller.clientHeight), held)
}
