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
  /** What holds the items: a `[data-arrows]` list, or several one after
   * another. Each child of one is an item, but for a row that has a form
   * open in its place. */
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
  // The column Up and Down keep to, through shorter rows.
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
      column.current = placeOf(rowsOf(list), list[index]).column
      last.current = { item: list[index], index, selected: true }
      resting = window.setTimeout(() => onRestRef.current?.(index), REST_MS)
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
      const view = scroller.current
      if (!view || isPageCovered()) return
      const list = itemsIn(items.current)
      const focused = document.activeElement

      if (focused instanceof HTMLInputElement && search.current?.contains(focused)) {
        if (event.key !== 'ArrowDown' || event.shiftKey) return
        event.preventDefault()
        // What was typed last may not be on screen yet.
        if (!settled) waiting.current = true
        else if (list.length > 0) select(list[0], view)
        return
      }
      if (list.length === 0) return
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
        const rows = rowsOf(list)
        const kept = keptColumn(rows, list[current], column.current)
        const row = halfPageFrom(view, rows, placeOf(rows, list[current]).row, event.key === HALF_PAGE_DOWN ? 1 : -1)
        const next = itemAt(rows, row, kept)
        if (next !== list[current]) select(next, view, { previous: list[current], held: event.repeat, toMiddle: true })
        else if (!event.repeat) bumpRing(list[current], event.key === HALF_PAGE_DOWN ? 'ArrowDown' : 'ArrowUp')
        column.current = kept
        return
      }
      if (event.key === ROW_START || event.key === ROW_END) {
        // A list has no rows to go along.
        if (isList || current < 0 || !isOnScreen(view, list[current])) return
        event.preventDefault()
        const rows = rowsOf(list)
        const row = rows[placeOf(rows, list[current]).row]
        const next = event.key === ROW_START ? row[0] : row[row.length - 1]
        if (next !== list[current]) select(next, view, { previous: list[current] })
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

      if (isTypingTarget(focused)) return

      event.preventDefault()
      const top = scrollGoal(view)
      const rows = rowsOf(list)

      if (current >= 0 && isOnScreen(view, list[current])) {
        const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown'
        const step = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1
        const { row } = placeOf(rows, list[current])
        const kept = keptColumn(rows, list[current], column.current)
        // Left and Right run on from one row to the next.
        const next = vertical ? rows[row + step] && itemAt(rows, row + step, kept) : list[current + step]
        if (!next) {
          if (!onItem) focusItem(list[current])
          else if (!event.repeat) bumpRing(list[current], event.key)
          return
        }
        select(next, view, {
          previous: list[current],
          held: event.repeat,
          // From the end of a row to the start of the next, or back.
          fade: !vertical && !rows[row].includes(next),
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
      const first = rows.findIndex(([item]) => {
        const place = placeIn(view, item)
        return place.top + place.height / 2 > top
      })
      if (first >= 0) select(itemAt(rows, first, column.current), view)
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
  const lists = container?.matches('[data-arrows]') ? [container] : container?.querySelectorAll('[data-arrows]')
  const children = Array.from(lists ?? []).flatMap((list) => Array.from(list.children) as HTMLElement[])
  return children.filter((child) => !child.querySelector('form'))
}

/** A list's rows take focus only while selected: at all times, a click on
 * one would focus it too, and leave its actions showing. */
function focusItem(item: HTMLElement) {
  if (item instanceof HTMLLIElement && !item.hasAttribute('tabindex')) {
    item.tabIndex = -1
    item.addEventListener('blur', function handleBlur() {
      // Not for the palette or the game panel, which give focus back to it,
      // nor for another window.
      if (isPageCovered() || document.activeElement === item) return
      item.removeAttribute('tabindex')
      item.removeEventListener('blur', handleBlur)
    })
  }
  item.focus({ preventScroll: true })
}

/** The items as the screen shows them, row by row. The last row of a grid
 * may be shorter than the others, and so may that of each section. */
function rowsOf(list: HTMLElement[]): HTMLElement[][] {
  const rows: HTMLElement[][] = []
  let top = -Infinity
  for (const item of list) {
    if (item.offsetTop > top) rows.push([])
    rows[rows.length - 1].push(item)
    top = item.offsetTop
  }
  return rows
}

function placeOf(rows: HTMLElement[][], item: HTMLElement) {
  const row = rows.findIndex((items) => items.includes(item))
  return { row, column: rows[row].indexOf(item) }
}

/** The one in `column`, or the last of a shorter row. */
function itemAt(rows: HTMLElement[][], row: number, column: number): HTMLElement {
  return rows[row][Math.min(column, rows[row].length - 1)]
}

/** The column `item` is in, or the one it came from (`last`) if its row is
 * too short for it. */
function keptColumn(rows: HTMLElement[][], item: HTMLElement, last: number): number {
  const { row, column } = placeOf(rows, item)
  const columns = Math.max(...rows.map((items) => items.length))
  return column === rows[row].length - 1 ? Math.max(column, Math.min(last, columns - 1)) : column
}

/** The row nearest to half a screen away from `row`, one away at least. */
function halfPageFrom(scroller: HTMLElement, rows: HTMLElement[][], row: number, direction: 1 | -1): number {
  const goal = rows[row][0].offsetTop + (direction * scroller.clientHeight) / 2
  const away = (index: number) => Math.abs(rows[index][0].offsetTop - goal)
  let next = row + direction
  while (rows[next + direction] && away(next + direction) <= away(next)) next += direction
  return rows[next] ? next : row
}

function isOnScreen(scroller: HTMLElement, item: HTMLElement): boolean {
  const top = scrollGoal(scroller)
  const place = placeIn(scroller, item)
  return place.top + place.height > top && place.bottom - place.height < top + scroller.clientHeight
}

/** Where `item` is along what `scroller` scrolls, its scroll margin
 * included, and what the scroller keeps clear at its top. */
function placeIn(scroller: HTMLElement, item: HTMLElement) {
  const offset = scroller.scrollTop - scroller.getBoundingClientRect().top
  const { scrollMarginTop, scrollMarginBottom } = getComputedStyle(item)
  const clear = parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0
  const { top, bottom } = item.getBoundingClientRect()
  return {
    top: top + offset - parseFloat(scrollMarginTop) - clear,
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
