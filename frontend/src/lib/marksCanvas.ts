import type { Rect } from './geometry'

/** Something to draw over the page. */
export interface Mark {
  rect: Rect
  /** What is wrong, if anything. The mark is then drawn in red, with this text
   * beside it. */
  problem?: string
  /** The parts of the box that are wrong, filled with a stronger red. */
  parts?: Rect[]
  /** Lines of text to write inside the box. */
  text?: string[]
  /** A number to write on the corner of the box. Most of it is outside, so that
   * it hides little of a small button. */
  number?: number
  /** Whether to draw a thicker outline, to tell this mark from the rest. */
  strong?: boolean
}

/** A kind of mark that can be drawn over the page, such as the click areas
 * (see pageMarks.ts). */
export interface PageMarks {
  /** Yields the marks one at a time. It can yield null for an element that
   * needs no mark, so that the search can also pause there (see drawMarks).
   * If some data arrives after the search, `find` has to call `redraw`, which
   * finds and draws the marks again. */
  find: (redraw: () => void) => Iterable<Mark | null>
  /** Logs what is marked on the page. */
  report: () => void | Promise<void>
}

/** How long to wait before drawing the marks again. A scroll or a resize
 * restarts the wait. Other changes do not. */
const SETTLE_MS = 120

/** How long the search runs before it pauses to keep the page responsive. */
const SLICE_MS = 10

/** Above everything the app draws. */
const ON_TOP = '2147483647'

/**
 * Draws the marks that `find` yields over the page, and draws them again each
 * time something moves or changes. The canvas ignores the pointer, so presses
 * and `elementFromPoint` reach the page under it. Returns a function that
 * removes the marks.
 */
export function drawMarks(find: PageMarks['find']): () => void {
  const canvas = document.createElement('canvas')
  canvas.ariaHidden = 'true'
  Object.assign(canvas.style, {
    position: 'fixed',
    inset: '0',
    width: '100%',
    height: '100%',
    pointerEvents: 'none',
    zIndex: ON_TOP,
  })
  // Outside the body, so that the observer below does not react to it.
  document.documentElement.append(canvas)

  let timer: ReturnType<typeof setTimeout> | undefined
  /** The search in progress, if any. A scroll or a resize cancels it. */
  let search: symbol | undefined
  async function draw() {
    timer = undefined
    // The search in progress has to finish first. Otherwise, a page that never
    // stops changing would never get its marks.
    if (search) {
      drawSoon()
      return
    }
    const current = (search = Symbol())
    const marks: Mark[] = []
    let pause = performance.now() + SLICE_MS
    for (const mark of find(drawSoon)) {
      if (mark) marks.push(mark)
      if (performance.now() < pause) continue
      await new Promise(requestAnimationFrame)
      if (current !== search) return
      pause = performance.now() + SLICE_MS
    }
    search = undefined
    paint(canvas, marks)
  }
  function drawSoon() {
    timer ??= setTimeout(draw, SETTLE_MS)
  }
  /** Hides the marks until the page stops moving. Otherwise, they would stay in
   * place while the page scrolls. */
  function drawOnceStill() {
    search = undefined
    clearTimeout(timer)
    timer = setTimeout(draw, SETTLE_MS)
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height)
  }

  const observer = new MutationObserver(drawSoon)
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
  const listening = new AbortController()
  const { signal } = listening
  document.addEventListener('scroll', drawOnceStill, { capture: true, passive: true, signal })
  window.addEventListener('resize', drawOnceStill, { signal })
  for (const event of ['transitionend', 'animationend', 'load', 'focusin', 'focusout']) {
    document.addEventListener(event, drawSoon, { capture: true, signal })
  }
  void draw()

  return () => {
    search = undefined
    clearTimeout(timer)
    observer.disconnect()
    listening.abort()
    canvas.remove()
  }
}

function paint(canvas: HTMLCanvasElement, marks: Mark[]) {
  const context = canvas.getContext('2d')
  if (!context) return
  const scale = window.devicePixelRatio
  // Setting the size of the canvas also clears it.
  canvas.width = Math.round(window.innerWidth * scale)
  canvas.height = Math.round(window.innerHeight * scale)
  context.scale(scale, scale)

  const theme = getComputedStyle(document.documentElement)
  const fine = theme.getPropertyValue('--gl-accent')
  const wrong = theme.getPropertyValue('--gl-danger')

  // The marks with a problem are drawn last, on top of the rest.
  const problems = marks.filter((mark) => mark.problem)
  for (const { rect, strong } of marks.filter((mark) => !mark.problem)) {
    box(context, rect, fine, strong ? 0.25 : 0.1)
    if (strong) outline(context, rect, fine)
  }
  for (const { rect, parts = [] } of problems) {
    box(context, rect, wrong, 0.15)
    for (const part of parts) box(context, part, wrong, 0.5)
  }
  for (const { rect, text, number } of marks) {
    if (text) write(context, rect.left + 2, rect.top + 2, text)
    if (number) write(context, Math.max(0, rect.left - 8), Math.max(0, rect.top - 9), [String(number)])
  }
  const taken = problems.map((mark) => mark.rect)
  for (const { rect, problem } of problems) taken.push(label(context, rect, problem!, wrong, taken))
}

function box(context: CanvasRenderingContext2D, { left, top, right, bottom }: Rect, colour: string, fill: number) {
  context.fillStyle = context.strokeStyle = colour
  context.globalAlpha = fill
  context.fillRect(left, top, right - left, bottom - top)
  context.globalAlpha = 1
  // A light line inside the coloured one, so that the box stands out against
  // the cover of a game.
  context.lineWidth = 1
  context.strokeStyle = 'rgb(255 255 255 / 0.7)'
  context.strokeRect(left + 1.5, top + 1.5, right - left - 3, bottom - top - 3)
  context.strokeStyle = colour
  context.strokeRect(left + 0.5, top + 0.5, right - left - 1, bottom - top - 1)
}

/** Draws a thick line around the box, on the outside. */
function outline(context: CanvasRenderingContext2D, { left, top, right, bottom }: Rect, colour: string) {
  context.lineWidth = 3
  context.strokeStyle = colour
  context.strokeRect(left - 1.5, top - 1.5, right - left + 3, bottom - top + 3)
}

const LABEL_HEIGHT = 13
const LABEL_FONT = '600 10px system-ui, sans-serif'

/** Writes lines of text on a dark background, with its top left corner at the
 * given point. */
function write(context: CanvasRenderingContext2D, left: number, top: number, lines: string[]) {
  context.font = LABEL_FONT
  context.textBaseline = 'middle'
  const width = Math.max(...lines.map((line) => context.measureText(line).width)) + 8
  context.fillStyle = 'rgb(0 0 0 / 0.75)'
  context.fillRect(left, top, width, lines.length * LABEL_HEIGHT + 2)
  context.fillStyle = '#fff'
  lines.forEach((line, i) => context.fillText(line, left + 4, top + 1.5 + (i + 0.5) * LABEL_HEIGHT))
}

/** Draws `text` next to the box, on the first side where it fits on the screen
 * without covering anything in `taken`, or above the box if there is no such
 * side. Returns the area that the text takes up. */
function label(context: CanvasRenderingContext2D, rect: Rect, text: string, colour: string, taken: Rect[]): Rect {
  context.font = LABEL_FONT
  context.textBaseline = 'middle'
  const width = context.measureText(text).width + 6
  const at = (left: number, top: number): Rect => ({ left, top, right: left + width, bottom: top + LABEL_HEIGHT })
  const along = Math.max(0, Math.min(rect.left, window.innerWidth - width))
  const middle = (rect.top + rect.bottom - LABEL_HEIGHT) / 2
  const above = at(along, Math.max(0, rect.top - LABEL_HEIGHT))
  const sides = [above, at(along, rect.bottom), at(rect.right, middle), at(rect.left - width, middle)]
  const place = sides.find((side) => isOnScreen(side) && !taken.some((other) => meet(side, other))) ?? above

  context.fillStyle = colour
  context.fillRect(place.left, place.top, width, LABEL_HEIGHT)
  context.fillStyle = '#fff'
  context.fillText(text, place.left + 3, place.top + LABEL_HEIGHT / 2 + 0.5)
  return place
}

function isOnScreen({ left, top, right, bottom }: Rect): boolean {
  return left >= 0 && top >= 0 && right <= window.innerWidth && bottom <= window.innerHeight
}

function meet(a: Rect, b: Rect): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
}
