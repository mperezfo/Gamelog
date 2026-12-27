import { useEffect, useRef, type RefObject } from 'react'

import { bumpRing, glideTo, scrollGoal, slideRing } from '../lib/arrowMotion'
import { ignoreRestingPointer } from '../lib/inputModality'
import { COVERING, HALF_PAGE_DOWN, HALF_PAGE_UP, ROW_END, ROW_START, isPageCovered, isTypingTarget } from '../lib/keyboard'

/** The room kept past the selection on the side it moves towards, so that
 * what comes next shows, as a share of the screen. */
const MARGIN = 0.2

/** How far from the middle of the screen half a page may leave the selection
 * without the page moving, as a share of the screen too. */
const NEAR_MIDDLE = 0.2

/** How long the selection rests on an item before `onRest`. */
const REST_MS = 150

interface ArrowSelection {
  /** What holds the items: each of its children is one, but for a row that
   * has a form open in its place. */
  items: RefObject<HTMLElement | null>
  /** What scrolls them. */
  scroller: RefObject<HTMLElement | null>
  /** The page's search box: Down in it goes to the first result. */
  search: RefObject<HTMLElement | null>
  /** Whether the items already show what is typed in the search box. */
  settled: boolean
  /** Called with the place of an item the selection stays on, not of those
   * it only goes past. */
  onRest?: (index: number) => void
  /** Whether the items go one under another, as a table's rows, rather than
   * in a grid. Left and Right then go through a row's actions (see
   * RowActions), or without any are the browser's, to scroll sideways. */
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
 * either end. Escape clears it, or goes back to it from inside it.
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
    const [first] = itemsIn(items.current)
    // Unless the box was left in the meantime.
    if (first && scroller.current && search.current?.contains(document.activeElement)) select(first, scroller.current)
  }, [settled, items, scroller, search])

  // On every render, any of which may have taken the selected item away, or
  // closed the panel that kept the selection from moving on.
  useEffect(() => {
    const gone = last.current
    if (!gone?.selected || gone.item.isConnected || isPageCovered()) return
    // Whoever is on the pointer has no selection to keep.
    if (document.documentElement.dataset.input !== 'keyboard') return
    const focused = document.activeElement
    if (focused && focused !== document.body && !focused.closest('[inert]')) return
    const list = itemsIn(items.current)
    if (list.length > 0) focusItem(list[Math.min(gone.index, list.length - 1)])
  })

  useEffect(() => {
    let resting: number | undefined
    function handleFocusIn(event: FocusEvent) {
      clearTimeout(resting)
      const target = event.target as HTMLElement
      const list = itemsIn(items.current)
      const index = list.findIndex((item) => item.contains(target))
      if (index < 0) {
        // Still selected under a form open in its place, or the game panel.
        const over = items.current?.contains(target) || target.closest(COVERING)
        if (last.current && !over) last.current.selected = false
        return
      }
      column.current = index % columnsOf(list)
      last.current = { item: list[index], index, selected: true }
      resting = window.setTimeout(() => onRestRef.current?.(index), REST_MS)
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
      const view = scroller.current
      const list = itemsIn(items.current)
      if (!view || list.length === 0 || isPageCovered()) return
      const focused = document.activeElement
      const current = list.findIndex((item) => item.contains(focused))
      // Rather than a link or a button inside it.
      const onItem = current >= 0 && list[current] === focused

      if (event.key === 'Tab') {
        const next = list[current + (event.shiftKey ? -1 : 1)]
        // Past either end it goes on to the rest of the page.
        if (!onItem || !next) return
        // Nor over a link inside an item, which has a stop of its own.
        if ((event.shiftKey ? next : list[current]).querySelector(':is(a, button):not([tabindex="-1"])')) return
        event.preventDefault()
        select(next, view, { previous: list[current], held: event.repeat })
        return
      }
      if (event.shiftKey) return

      if (event.key === 'Escape') {
        if (current < 0) return
        if (!onItem) {
          focusItem(list[current])
          return
        }
        list[current].blur()
        if (last.current) last.current.selected = false
        return
      }
      if (event.key === 'Home' || event.key === 'End') {
        if (!onItem) return
        event.preventDefault()
        const next = event.key === 'Home' ? 0 : list.length - 1
        if (next !== current) select(list[next], view, { previous: list[current], fade: true })
        return
      }
      if (event.key === HALF_PAGE_UP || event.key === HALF_PAGE_DOWN) {
        // With nothing selected on screen, only the page moves.
        if (current < 0 || !isOnScreen(view, list[current])) return
        event.preventDefault()
        const next = halfPageFrom(view, list, current, event.key === HALF_PAGE_DOWN ? 1 : -1)
        if (next !== current) select(list[next], view, { previous: list[current], held: event.repeat, toMiddle: true })
        else if (!event.repeat) bumpRing(list[current], event.key === HALF_PAGE_DOWN ? 'ArrowDown' : 'ArrowUp')
        return
      }
      if (event.key === ROW_START || event.key === ROW_END) {
        // A list has no rows to go along.
        if (isList || current < 0 || !isOnScreen(view, list[current])) return
        event.preventDefault()
        const columns = columnsOf(list)
        const start = current - (current % columns)
        const next = event.key === ROW_START ? start : Math.min(list.length - 1, start + columns - 1)
        if (next !== current) select(list[next], view, { previous: list[current] })
        else if (!event.repeat) bumpRing(list[current], event.key === ROW_START ? 'ArrowLeft' : 'ArrowRight')
        return
      }
      if (!event.key.startsWith('Arrow')) return
      if (isList && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        const actions = list[current]?.querySelector('[data-row-actions]')
        if (!actions) return
        event.preventDefault()
        // It may have been scrolled away since.
        keepInView(list[current], view)
        // The item itself, then each of its actions the browser lets focus.
        const stops = [list[current], ...actions.querySelectorAll<HTMLElement>('button:enabled')]
        const at = Math.max(0, stops.indexOf(focused as HTMLElement))
        const next = stops[at + (event.key === 'ArrowRight' ? 1 : -1)]
        if (next === list[current] || (!next && !onItem && at === 0)) focusItem(list[current])
        else if (next) next.focus({ preventScroll: true })
        else if (!event.repeat) bumpRing(list[current], event.key)
        return
      }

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
      const columns = columnsOf(list)

      if (current >= 0 && isOnScreen(view, list[current])) {
        const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown'
        // Only a shorter last row puts it in another column than its own.
        const inLastRow = Math.floor(current / columns) === Math.floor((list.length - 1) / columns)
        const kept = inLastRow ? Math.min(column.current, columns - 1) : current % columns
        const next = neighbour(list.length, columns, current, kept, event.key)
        if (next === current) {
          if (!onItem) focusItem(list[current])
          else if (!event.repeat) bumpRing(list[current], event.key)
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
      if (current < 0 && recent && list.includes(recent) && isOnScreen(view, recent)) {
        select(recent, view, { previous: recent, fade: true })
        return
      }
      // Not a row with more than half of it cut off at the top.
      const first = list.findIndex((item) => {
        const place = placeIn(view, item)
        return place.top + place.height / 2 > top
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

function itemsIn(container: HTMLElement | null): HTMLElement[] {
  const children = Array.from(container?.children ?? []) as HTMLElement[]
  return children.filter((child) => !child.querySelector('form'))
}

/** A list's rows take focus only while selected: at all times, a click on
 * one would focus it too, and leave its actions showing. */
function focusItem(item: HTMLElement) {
  if (item instanceof HTMLLIElement && !item.hasAttribute('tabindex')) {
    item.tabIndex = -1
    item.addEventListener('blur', () => item.removeAttribute('tabindex'), { once: true })
  }
  item.focus({ preventScroll: true })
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

/** The item half a screen of rows away from the one at `index`, one row at
 * least, in the same column. */
function halfPageFrom(scroller: HTMLElement, list: HTMLElement[], index: number, direction: 1 | -1): number {
  const columns = columnsOf(list)
  const last = list.length - 1
  const lastRow = Math.floor(last / columns)
  const rowHeight = lastRow > 0 ? list[columns].offsetTop - list[0].offsetTop : list[0].offsetHeight
  const rows = Math.max(1, Math.round(scroller.clientHeight / 2 / rowHeight))
  const row = Math.max(0, Math.min(lastRow, Math.floor(index / columns) + direction * rows))
  return Math.min(last, row * columns + (index % columns))
}

function isOnScreen(scroller: HTMLElement, item: HTMLElement): boolean {
  const top = scrollGoal(scroller)
  const place = placeIn(scroller, item)
  return place.top + place.height > top && place.bottom - place.height < top + scroller.clientHeight
}

/** Where `item` is along what `scroller` scrolls, its scroll margin
 * included. */
function placeIn(scroller: HTMLElement, item: HTMLElement) {
  const offset = scroller.scrollTop - scroller.getBoundingClientRect().top
  const { scrollMarginTop, scrollMarginBottom } = getComputedStyle(item)
  const { top, bottom } = item.getBoundingClientRect()
  return {
    top: top + offset - parseFloat(scrollMarginTop),
    bottom: bottom + offset + parseFloat(scrollMarginBottom),
    height: bottom - top,
  }
}

/** Selects `item`. Coming from `previous`, the ring slides across, unless
 * told to `fade`, and the page scrolls as far as it takes to show the item
 * whole. With `toMiddle` it leaves the item in the middle of the screen,
 * and stays still if that is where it nearly is. With no `previous` the
 * item goes to the top. */
function select(
  item: HTMLElement,
  scroller: HTMLElement,
  {
    previous,
    held = false,
    fade = false,
    toMiddle = false,
  }: { previous?: HTMLElement; held?: boolean; fade?: boolean; toMiddle?: boolean } = {},
) {
  ignoreRestingPointer()
  if (previous && !fade) slideRing(previous, item, held)
  focusItem(item)
  if (toMiddle) {
    const { top, bottom } = placeIn(scroller, item)
    const middle = (top + bottom - scroller.clientHeight) / 2
    if (Math.abs(middle - scrollGoal(scroller)) > scroller.clientHeight * NEAR_MIDDLE) glideTo(scroller, middle, held)
    keepInView(item, scroller, held)
  } else if (previous) keepInView(item, scroller, held, item.offsetTop - previous.offsetTop)
  else glideTo(scroller, topOf(scroller, item), held)
}

/** Scrolls as far as it takes to show `item` whole, if at all. Moving down
 * (`towards` above 0) or up (below 0), with some room past it that way. */
function keepInView(item: HTMLElement, scroller: HTMLElement, held = false, towards = 0) {
  const place = placeIn(scroller, item)
  // No more than leaves the item in the middle.
  const most = (scroller.clientHeight - (place.bottom - place.top)) / 2
  const room = Math.max(0, Math.min(scroller.clientHeight * MARGIN, most))
  const top = topOf(scroller, item) - (towards < 0 ? room : 0)
  const bottom = place.bottom + (towards > 0 ? room : 0)
  const goal = scrollGoal(scroller)
  if (top < goal) glideTo(scroller, top, held)
  else if (bottom > goal + scroller.clientHeight) glideTo(scroller, Math.min(top, bottom - scroller.clientHeight), held)
}

/** Where to scroll to for `item` to be at the top. The first one comes with
 * what is above it, such as a table's header. */
function topOf(scroller: HTMLElement, item: HTMLElement): number {
  const { top, bottom } = placeIn(scroller, item)
  return !item.previousElementSibling && bottom <= scroller.clientHeight ? 0 : top
}
