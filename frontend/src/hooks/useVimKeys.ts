import { useEffect } from 'react'

import { glideTo, scrollGoal, type Axis } from '../lib/arrowMotion'
import { ignoreRestingPointer } from '../lib/inputModality'
import { COVERING, HALF_PAGE_DOWN, HALF_PAGE_UP, ROW_END, ROW_START, isTypingTarget, openOverPage } from '../lib/keyboard'
import { usePreference } from '../queries/useSession'
import { useShortcutsOn } from './useShortcutsOn'

const ARROWS: Record<string, string> = { h: 'ArrowLeft', j: 'ArrowDown', k: 'ArrowUp', l: 'ArrowRight' }

const HALF_PAGES: Record<string, string> = { d: HALF_PAGE_DOWN, u: HALF_PAGE_UP }

/** What Back leaves open, with no step of its own in history (see
 * useHistoryLayer): a menu, a list, the palette. */
const NOT_IN_HISTORY = '[data-popover], [role="listbox"]:not([inert] *)'

const ROW_ENDS: Record<string, string> = { '0': ROW_START, _: ROW_START, $: ROW_END }

/** How far an arrow scrolls what has nothing to select, about as far as
 * browsers do. */
const LINE_PX = 50

/** Whether the account has the Vim-like keys on (see Preferences), which
 * takes the single-key shortcuts being on too. */
export function useVimKeysOn(): boolean {
  const shortcutsOn = useShortcutsOn()
  return usePreference('vim_keys') === 'on' && shortcutsOn
}

/**
 * The keys borrowed from Vim, for an account that has them on.
 *
 * H, J, K and L are turned into the arrow keys before anything else sees
 * them, so they work wherever the arrows do and nothing has to know about
 * them. Ctrl+J and Ctrl+K are Down and Up for a text field that moves
 * through a list, where the letters type.
 *
 * Ctrl+D and Ctrl+U go half a screen down and up, with what is selected.
 * 0 (or _) and $ go to either end of a row of the grid, or of a table that
 * scrolls sideways.
 *
 * Ctrl+O and Ctrl+I go back and forward, as the browser's own arrows do. A
 * menu left open would stay over the page they go to: both close it as Esc
 * does, and Ctrl+O does nothing else.
 *
 * `active` is false while a sequence, such as `G H`, waits for its next key.
 * Ctrl+O and Ctrl+I work then too, or they would be the browser's, which
 * opens a file or the page's details with them.
 */
export function useVimKeys(active: boolean) {
  const on = useVimKeysOn()

  useEffect(() => {
    if (!on) return
    function handleKeyDown(event: KeyboardEvent) {
      if (!event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return
      const key = event.key.toLowerCase()
      if (key !== 'o' && key !== 'i') return
      event.preventDefault()
      event.stopPropagation()
      if (event.repeat) return
      ignoreRestingPointer()
      const menuOpen = document.querySelector(NOT_IN_HISTORY) !== null
      if (menuOpen && event.target instanceof Element) press(event.target, 'Escape', false)
      if (key === 'i') window.history.forward()
      else if (!menuOpen) window.history.back()
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [on])

  useEffect(() => {
    if (!on || !active) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.altKey || event.metaKey || event.isComposing) return
      if (!(event.target instanceof Element)) return
      // Before Shift is left out: it is what types _ and $ on most layouts.
      const end = ROW_ENDS[event.key]
      if (end && !event.ctrlKey && !isTypingTarget(event.target)) {
        take(event)
        if (!press(event.target, end, event.repeat)) scrollToRowEnd(event.target, end)
        return
      }
      if (event.shiftKey) return
      const key = event.key.toLowerCase()
      if (event.ctrlKey && HALF_PAGES[key]) {
        take(event)
        ignoreRestingPointer()
        if (!press(event.target, HALF_PAGES[key], event.repeat)) scrollHalfPage(event.target, key === 'd' ? 1 : -1, event.repeat)
        return
      }
      const arrow = ARROWS[key]
      if (!arrow) return
      if (event.ctrlKey) {
        if (key === 'j' || key === 'k') moveFromField(event, event.target, arrow)
      } else if (!isTypingTarget(event.target)) {
        take(event)
        if (!press(event.target, arrow, event.repeat)) scroll(event.target, arrow)
      }
    }
    // Capturing on the window, ahead of every other key listener: the
    // palette's is there too, but added only as it opens.
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [on, active])
}

/** Ctrl+J or Ctrl+K. Ctrl+K stays the palette's unless it has a list to move
 * through: a field's, or an open popover's. Ctrl+J is nobody else's, and is
 * always kept from the browser, which would open its downloads. */
function moveFromField(event: KeyboardEvent, target: Element, arrow: string) {
  const popover = target.closest('[data-popover]')
  // Up in a number, such as a year, is the next one, not a list's.
  const field = isTypingTarget(target) && !(target instanceof HTMLInputElement && target.inputMode === 'numeric')
  const moved = (field || popover) && press(target, arrow, event.repeat)
  if (moved || popover || arrow === 'ArrowDown') take(event)
}

function take(event: KeyboardEvent) {
  event.preventDefault()
  event.stopImmediatePropagation()
}

/** Presses `key` on `target`. Whether anything made use of it. */
function press(target: Element, key: string, repeat: boolean): boolean {
  return !target.dispatchEvent(new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true }))
}

/** Scrolls as the browser does with an arrow key nothing made use of, which
 * it only does for a real one. At the same pace with the key held down:
 * there is no selection to keep up with, and it runs smoother. */
function scroll(target: Element, arrow: string) {
  const axis = arrow === 'ArrowLeft' || arrow === 'ArrowRight' ? 'x' : 'y'
  const scroller = axis === 'x' ? closestScroller(target, 'x') : verticalScroller(target)
  const step = arrow === 'ArrowLeft' || arrow === 'ArrowUp' ? -LINE_PX : LINE_PX
  if (scroller) glideTo(scroller, scrollGoal(scroller, axis) + step, false, axis)
}

function scrollToRowEnd(target: Element, end: string) {
  const scroller = closestScroller(target, 'x')
  if (scroller) glideTo(scroller, end === ROW_START ? 0 : scroller.scrollWidth, false, 'x')
}

function scrollHalfPage(target: Element, direction: 1 | -1, held: boolean) {
  const scroller = verticalScroller(target)
  if (scroller) glideTo(scroller, scrollGoal(scroller) + (direction * scroller.clientHeight) / 2, held)
}

/** What scrolls up and down around `target`, or else the page. */
function verticalScroller(target: Element): HTMLElement | null | undefined {
  return closestScroller(target, 'y') ?? mainScroller(target)
}

function closestScroller(target: Element, axis: Axis): HTMLElement | null {
  for (let element: Element | null = target; element; element = element.parentElement) {
    if (element instanceof HTMLElement && scrolls(element, axis)) return element
  }
  return null
}

/** What scrolls the page, or whatever is open over it. */
function mainScroller(target: Element): HTMLElement | undefined {
  const root = target.closest<HTMLElement>(COVERING) ?? openOverPage().at(-1) ?? document.querySelector('main')
  return root ? [root, ...root.querySelectorAll<HTMLElement>('*')].find((element) => scrolls(element, 'y')) : undefined
}

function scrolls(element: HTMLElement, axis: Axis): boolean {
  const [size, room] =
    axis === 'x' ? [element.scrollWidth, element.clientWidth] : [element.scrollHeight, element.clientHeight]
  if (size <= room) return false
  const style = getComputedStyle(element)
  return /auto|scroll/.test(axis === 'x' ? style.overflowX : style.overflowY)
}
