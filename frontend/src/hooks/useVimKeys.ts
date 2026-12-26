import { useEffect } from 'react'

import { glideTo, scrollGoal } from '../lib/arrowMotion'
import { COVERING, isTypingTarget } from '../lib/keyboard'
import { usePreference } from '../queries/useSession'
import { useShortcutsOn } from './useShortcutsOn'

const ARROWS: Record<string, string> = { h: 'ArrowLeft', j: 'ArrowDown', k: 'ArrowUp', l: 'ArrowRight' }

/** How far an arrow scrolls what has nothing to select, about as far as
 * browsers do. */
const LINE_PX = 50

/**
 * The keys borrowed from Vim, for an account that has them on (see
 * Preferences), which takes the single-key shortcuts being on too.
 *
 * H, J, K and L are turned into the arrow keys before anything else sees
 * them, so they work wherever the arrows do and nothing has to know about
 * them. Ctrl+J and Ctrl+K are Down and Up for a text field that moves
 * through a list, where the letters type.
 *
 * `active` is false while a sequence, such as `G H`, waits for its next key.
 */
export function useVimKeys(active: boolean) {
  const shortcutsOn = useShortcutsOn()
  const on = usePreference('vim_keys') === 'on' && shortcutsOn && active

  useEffect(() => {
    if (!on) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.altKey || event.metaKey || event.shiftKey || event.isComposing) return
      const key = event.key.toLowerCase()
      const arrow = ARROWS[key]
      if (!arrow || !(event.target instanceof Element)) return
      if (event.ctrlKey) {
        if (key === 'j' || key === 'k') moveFromField(event, event.target, arrow)
      } else if (!isTypingTarget(event.target)) {
        take(event)
        if (!press(event.target, arrow, event.repeat)) scroll(event.target, arrow, event.repeat)
      }
    }
    // Capturing on the window, ahead of every other key listener.
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [on])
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
 * it only does for a real one. */
function scroll(target: Element, arrow: string, held: boolean) {
  if (arrow === 'ArrowLeft' || arrow === 'ArrowRight') {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    closestScroller(target, 'x')?.scrollBy({
      left: arrow === 'ArrowLeft' ? -LINE_PX : LINE_PX,
      behavior: held || reducedMotion ? 'auto' : 'smooth',
    })
    return
  }
  const scroller = closestScroller(target, 'y') ?? mainScroller(target)
  if (scroller) glideTo(scroller, scrollGoal(scroller) + (arrow === 'ArrowUp' ? -LINE_PX : LINE_PX), held)
}

function closestScroller(target: Element, axis: 'x' | 'y'): HTMLElement | null {
  for (let element: Element | null = target; element; element = element.parentElement) {
    if (element instanceof HTMLElement && scrolls(element, axis)) return element
  }
  return null
}

/** What scrolls the page, or whatever is open over it. */
function mainScroller(target: Element): HTMLElement | undefined {
  const open = Array.from(document.querySelectorAll<HTMLElement>(COVERING)).filter((element) => !element.closest('[inert]'))
  const root = target.closest<HTMLElement>(COVERING) ?? open.at(-1) ?? document.querySelector('main')
  return root ? [root, ...root.querySelectorAll<HTMLElement>('*')].find((element) => scrolls(element, 'y')) : undefined
}

function scrolls(element: HTMLElement, axis: 'x' | 'y'): boolean {
  const [size, room] =
    axis === 'x' ? [element.scrollWidth, element.clientWidth] : [element.scrollHeight, element.clientHeight]
  if (size <= room) return false
  const style = getComputedStyle(element)
  return /auto|scroll/.test(axis === 'x' ? style.overflowX : style.overflowY)
}
