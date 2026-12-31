/** What counts as tappable. Anything else that is clickable (a table row, a
 * `div` with an `onClick`) opts in with a `data-tap-target` attribute; a
 * button that should stay silent opts out with `data-no-tap`. */
export const TARGETS = 'button, a[href], summary, [role="button"], [role="option"], [role="menuitem"], [data-tap-target]'
const INERT = ':disabled, [aria-disabled="true"], [data-no-tap]'

/** How long a touch waits before its ripple shows, unless it ends first (a
 * quick tap then ripples on release). Most touches that start on a list or a
 * gallery are the beginning of a scroll or a swipe, and the browser takes a
 * while to tell: this has to outlast that, so a scroll does not flash a
 * ripple on everything it started over. */
const SCROLL_GRACE_MS = 110
/** How far a touch can travel and still be a tap. Past it, it is a swipe or
 * a drag (such as swiping between the Library's tabs), which the browser
 * does not cancel the way it cancels a scroll. */
const TAP_SLOP_PX = 10
/** The wave takes this long to reach the farthest corner, and starts at this
 * share of its size: it is there under the finger from the first moment. */
const GROW_MS = 280
const GROW_FROM = 0.35
const GROW_EASING = 'cubic-bezier(0, 0, 0.2, 1)'
/** How much of the wave's radius is its soft edge (see .tap-wave). */
const EDGE = 0.14
/** How long the whole ripple takes to come in, how long a quick tap keeps it,
 * and how long it takes to go. */
const APPEAR_MS = 60
const SHOW_MS = 240
const FADE_MS = 220
/** A round button up to this size has a ripple a little larger than itself. */
const SMALL_PX = 44
const SMALL_SPREAD_PX = 4

interface Press {
  element: HTMLElement
  x: number
  y: number
  started: boolean
  startedAt: number
  ink: HTMLElement | undefined
  startTimer: ReturnType<typeof setTimeout> | undefined
  endTimer: ReturnType<typeof setTimeout> | undefined
}

/**
 * Touch feedback for everything tappable, in one place.
 *
 * Tailwind gates every `hover:` utility behind `@media (hover: hover)`, so on
 * a phone the hover styles that make a button feel alive on a desktop never
 * apply, and a tap changes nothing until the next screen. This puts a ripple
 * in their place: a faint tint over the whole element, and a wave that grows
 * over it from the finger.
 *
 * Both are elements of their own, laid over the pressed one while it lasts
 * (see .tap-ink in index.css), and only their opacity and their transform
 * change. The browser moves those by itself, so a tap that opens something
 * heavy does not make its own ripple stutter.
 *
 * Like installScrollbarFade, this is one delegated listener on `document` rather
 * than a prop on every button. A mouse is ignored on purpose: it has the
 * hover styles already, and a ripple on every desktop click would be noise.
 */
export function installTapFeedback(): void {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let press: Press | null = null

  function start(current: Press, x: number, y: number) {
    const { element } = current
    element.dataset.tap = ''
    current.started = true
    current.startedAt = performance.now()
    // Nothing can be laid over a table's row, which changes its own colour.
    if (element.tagName === 'TR') return

    const ink = document.createElement('span')
    ink.className = 'tap-ink'
    ink.ariaHidden = 'true'
    const corners = getComputedStyle(element).borderRadius
    // Rounded over a link or a row with no box of its own.
    if (corners === '0px') ink.style.borderRadius = 'var(--radius-control)'
    const { offsetWidth: width, offsetHeight: height } = element
    if (width === height && width <= SMALL_PX && parseFloat(corners) >= width / 2) ink.style.inset = `-${SMALL_SPREAD_PX}px`
    element.append(ink)
    current.ink = ink
    ink.animate({ opacity: [0, 1] }, { duration: APPEAR_MS, easing: 'ease-out' })
    if (reducedMotion.matches) return

    const rect = ink.getBoundingClientRect()
    const originX = x - rect.left
    const originY = y - rect.top
    // The part of it before its soft edge just reaches the farthest corner,
    // so the wave covers the whole element wherever it was touched.
    const reach = Math.hypot(Math.max(originX, rect.width - originX), Math.max(originY, rect.height - originY))
    const radius = reach / (1 - EDGE)
    const wave = document.createElement('span')
    wave.className = 'tap-wave'
    Object.assign(wave.style, {
      left: `${originX - radius}px`,
      top: `${originY - radius}px`,
      width: `${2 * radius}px`,
      height: `${2 * radius}px`,
    })
    ink.append(wave)
    wave.animate({ transform: [`scale(${GROW_FROM})`, 'none'] }, { duration: GROW_MS, easing: GROW_EASING })
  }

  function clear({ element, ink }: Press) {
    ink?.remove()
    delete element.dataset.tap
  }

  function abandon(current: Press) {
    clearTimeout(current.startTimer)
    clearTimeout(current.endTimer)
    clear(current)
  }

  /** Lets the ripple show for a moment, then fades it out and tidies up. */
  function release(current: Press) {
    const remaining = Math.max(0, SHOW_MS - (performance.now() - current.startedAt))
    current.endTimer = setTimeout(() => {
      delete current.element.dataset.tap
      current.ink?.animate({ opacity: [1, 0] }, { duration: FADE_MS, easing: 'ease-out', fill: 'forwards' })
      current.endTimer = setTimeout(() => clear(current), FADE_MS)
    }, remaining)
  }

  function handleDown(event: PointerEvent) {
    if (event.pointerType === 'mouse') return
    if (press) abandon(press)
    press = null
    // A second finger makes it a pinch, which was never a tap either.
    if (!event.isPrimary || !(event.target instanceof Element)) return

    const element = event.target.closest<HTMLElement>(TARGETS)
    if (!element || element.matches(INERT)) return

    const current: Press = {
      element,
      x: event.clientX,
      y: event.clientY,
      started: false,
      startedAt: 0,
      ink: undefined,
      startTimer: undefined,
      endTimer: undefined,
    }
    press = current
    current.startTimer = setTimeout(() => start(current, event.clientX, event.clientY), SCROLL_GRACE_MS)
  }

  function handleUp(event: PointerEvent) {
    const current = press
    if (!current || !event.isPrimary) return
    press = null

    clearTimeout(current.startTimer)
    if (!current.started) start(current, event.clientX, event.clientY)
    release(current)
  }

  function handleMove(event: PointerEvent) {
    const current = press
    if (!current || !event.isPrimary) return
    if (Math.hypot(event.clientX - current.x, event.clientY - current.y) <= TAP_SLOP_PX) return
    press = null
    // Like a scroll: this was never a tap, so a ripple already showing goes
    // away at once rather than growing and fading out over the gesture.
    abandon(current)
  }

  function handleCancel(event: PointerEvent) {
    const current = press
    if (!current || !event.isPrimary) return
    press = null

    // The browser took the gesture over, which in practice means a scroll:
    // a touch that never was a tap, so no ripple stays on through it.
    abandon(current)
  }

  document.addEventListener('pointerdown', handleDown, { passive: true })
  document.addEventListener('pointermove', handleMove, { passive: true })
  document.addEventListener('pointerup', handleUp, { passive: true })
  document.addEventListener('pointercancel', handleCancel, { passive: true })
}
