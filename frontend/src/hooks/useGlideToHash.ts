import { useEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

import { recalledScroll, restoreScroll } from '../lib/scrollMemory'
import { useReloadScroll } from './useReloadScroll'

/** Set on a section as it is pointed out, for as long as that lasts (see
 * index.css). */
const POINTED = 'data-pointed-out'

/** Long enough for the slow landing to show, however far the section is. */
const DURATION_MS = 600

/** What means that the user would rather scroll, or do something else. */
const INTERACTIONS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const

/**
 * Follows a link to a section of the page (`/account/guide#details`): glides down to
 * it, from the top when coming from elsewhere, and points it out for a
 * moment. With reduced motion it is there at once.
 *
 * Only for a link followed, or an address opened. A reload, Back and Forward
 * put the page back where it was instead, and the game panel opening over
 * it, which adds a step of its own to the history, leaves it alone.
 */
export function useGlideToHash() {
  const { hash, key, search } = useLocation()
  const navigationType = useNavigationType()
  useReloadScroll(() => document.querySelector('main'), true)

  // The query the page showed last, which the game panel changes.
  const lastSearch = useRef<string | null>(null)

  useEffect(() => {
    const panelOnly = lastSearch.current !== null && lastSearch.current !== search
    lastSearch.current = search
    const main = document.querySelector('main')
    if (!main) return

    if (navigationType === 'POP') {
      const top = recalledScroll(key)
      if (top !== undefined) {
        restoreScroll(main, top)
        return
      }
      // An address just opened is a POP as well, with the key of an entry
      // the app did not add. So is reloading it, which only the browser can
      // tell apart.
      if (key !== 'default' || wasReloaded()) return
    }

    const section = hash && document.getElementById(decodeURIComponent(hash.slice(1)))
    if (!section || panelOnly) return
    // Going on with the keyboard starts from the section, as it does after a
    // plain link to it.
    section.focus({ preventScroll: true })
    return glide(main, section, () => pointOut(section))
    // `key` alone tells one link followed from the next, even to the same
    // section.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, hash])
}

function wasReloaded() {
  const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
  return entry?.type === 'reload'
}

/**
 * Scrolls `main` to `section` in the same time however far it is,
 * where the browser's own smooth scroll takes longer the longer the way.
 * Stops where it is, without `onArrive`, once the user does anything.
 * Returns what cancels it.
 */
function glide(main: HTMLElement, section: HTMLElement, onArrive: () => void) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    section.scrollIntoView()
    onArrive()
    return
  }

  const from = main.scrollTop
  let start: number | undefined
  let frame = requestAnimationFrame(step)
  for (const type of INTERACTIONS) window.addEventListener(type, stop, { capture: true, passive: true })

  function step(now: number) {
    start ??= now
    const progress = Math.min((now - start) / DURATION_MS, 1)
    if (progress === 1) {
      stop()
      section.scrollIntoView()
      onArrive()
      return
    }
    // Measured on every frame, as something above may still be loading.
    const margin = parseFloat(getComputedStyle(section).scrollMarginTop)
    const clear = parseFloat(getComputedStyle(main).scrollPaddingTop) || 0
    const top = main.scrollTop + section.getBoundingClientRect().top - main.getBoundingClientRect().top - margin - clear
    const to = Math.max(0, Math.min(top, main.scrollHeight - main.clientHeight))
    main.scrollTop = from + (to - from) * ease(progress)
    frame = requestAnimationFrame(step)
  }

  function stop() {
    cancelAnimationFrame(frame)
    for (const type of INTERACTIONS) window.removeEventListener(type, stop, { capture: true })
  }

  return stop
}

/** How far to have gone at `progress`, both from 0 to 1: CSS's
 * `cubic-bezier(0.3, 0, 0, 1)`, off quickly and a long, soft landing. */
function ease(progress: number): number {
  // Time only ever grows along the curve, so halving finds the point of it
  // that `progress` is at.
  let low = 0
  let high = 1
  for (let i = 0; i < 20; i++) {
    const middle = (low + high) / 2
    if (0.9 * middle * (1 - middle) ** 2 + middle ** 3 < progress) low = middle
    else high = middle
  }
  return 3 * low ** 2 * (1 - low) + low ** 3
}

/** Points `section` out, from the start if it already was. */
function pointOut(section: HTMLElement) {
  section.addEventListener('animationend', function done(event) {
    if (event.animationName !== 'gl-point-out') return
    section.removeAttribute(POINTED)
    section.removeEventListener('animationend', done)
  })
  section.removeAttribute(POINTED)
  // Read, for the browser to notice that it was gone.
  void section.offsetWidth
  section.setAttribute(POINTED, '')
}
