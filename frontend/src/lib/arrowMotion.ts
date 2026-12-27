/** How long the ring and the page take to get to the next item. */
const MOVE_MS = 160

/** While a key is held down: quick enough for the page and the ring to keep
 * up with it. */
const HELD_MS = 80

/** Longer than the ring's own fade in index.css, which a slide stands in
 * for. */
const FADE_OVER_MS = 200

/** The keys that scroll the page themselves, and end a glide as the wheel
 * and a finger do. */
const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End'])

/** The scroll under way: what it scrolls, and where it is going. */
let glide: { scroller: HTMLElement; to: number; stop: () => void } | null = null

export function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Where `scroller` is, or will be once the glide under way is over. */
export function scrollGoal(scroller: HTMLElement): number {
  return glide?.scroller === scroller ? glide.to : scroller.scrollTop
}

/** Scrolls `scroller` to `top`, from wherever a glide under way has it. Ends
 * as soon as the page is scrolled some other way. */
export function glideTo(scroller: HTMLElement, top: number, held: boolean) {
  const to = Math.max(0, Math.min(top, scroller.scrollHeight - scroller.clientHeight))
  if (to === scrollGoal(scroller)) return
  glide?.stop()
  if (reducedMotion()) {
    scroller.scrollTop = to
    return
  }

  const duration = held ? HELD_MS : MOVE_MS
  const from = scroller.scrollTop
  const start = performance.now()
  let frame = requestAnimationFrame(step)

  function step(now: number) {
    const progress = Math.max(0, Math.min((now - start) / duration, 1))
    scroller.scrollTop = from + (to - from) * (1 - (1 - progress) ** 3)
    if (progress < 1) frame = requestAnimationFrame(step)
    else stop()
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (SCROLL_KEYS.has(event.key)) stop()
  }

  function stop() {
    cancelAnimationFrame(frame)
    window.removeEventListener('wheel', stop)
    window.removeEventListener('touchstart', stop)
    window.removeEventListener('pointerdown', stop)
    window.removeEventListener('keydown', handleKeyDown, true)
    glide = null
  }

  window.addEventListener('wheel', stop, { passive: true })
  window.addEventListener('touchstart', stop, { passive: true })
  window.addEventListener('pointerdown', stop)
  window.addEventListener('keydown', handleKeyDown, true)
  glide = { scroller, to, stop }
}

/** The ring's animations, on the pseudo-element that draws it (see
 * `[data-arrows]` in index.css). */
const RING = { id: 'ring', pseudoElement: '::before', easing: 'cubic-bezier(0.215, 0.61, 0.355, 1)' }

/** The element whose pseudo-element draws the ring. In a table it is a row's
 * first cell: one on the row itself would take up a cell of its own. */
function ringOf(item: HTMLElement): HTMLElement {
  return item instanceof HTMLTableRowElement ? item.cells[0] : item
}

/** Slides the ring from `from` to `to`, about to be focused. On its own the
 * ring fades out of one item and into the other: this holds both fades. */
export function slideRing(from: HTMLElement, to: HTMLElement, held: boolean) {
  if (reducedMotion()) return
  const start = from.getBoundingClientRect()
  const end = to.getBoundingClientRect()
  const [left, reached] = [ringOf(from), ringOf(to)]
  // Where the ring is now, which may still be on its way to `from`.
  const underWay = new DOMMatrix(getComputedStyle(left, '::before').transform)
  const x = start.left - end.left + underWay.e
  const y = start.top - end.top + underWay.f

  stopRing(left)
  stopRing(reached)
  left.animate({ opacity: [0, 0] }, { ...RING, duration: FADE_OVER_MS })
  reached.animate({ opacity: [1, 1] }, { ...RING, duration: FADE_OVER_MS })
  reached.animate({ transform: [`translate(${x}px, ${y}px)`, 'none'] }, { ...RING, duration: held ? HELD_MS : MOVE_MS })
}

/** Nudges the ring towards where `key` points and back: nothing further
 * that way. */
export function bumpRing(item: HTMLElement, key: string) {
  if (reducedMotion()) return
  const [x, y] = { ArrowLeft: [-4, 0], ArrowRight: [4, 0], ArrowUp: [0, -4] }[key] ?? [0, 4]
  ringOf(item).animate({ transform: ['none', `translate(${x}px, ${y}px)`, 'none'] }, { ...RING, duration: 200, easing: 'ease-out' })
}

function stopRing(ring: HTMLElement) {
  for (const animation of ring.getAnimations({ subtree: true })) if (animation.id === RING.id) animation.cancel()
}
