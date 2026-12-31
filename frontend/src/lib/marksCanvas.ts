/** A box on the screen, in CSS pixels from its top left corner. */
export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

/** Something to draw over the page. */
export interface Mark {
  rect: Rect
  /** Drawn in red, with what is wrong beside it. */
  problem?: string
  /** The part of it that is wrong, filled in. */
  parts?: Rect[]
}

/** One of the things that can be drawn (see pageMarks.ts). */
export interface PageMarks {
  /** One at a time, with a null for each thing looked at that has none, so
   * that the search can stop halfway (see drawMarks). */
  find: () => Iterable<Mark | null>
  /** Says in the console what there is to see. */
  report: () => void
}

/** How long the page has to be still before what is drawn over it is worked
 * out again. */
const SETTLE_MS = 120

/** How long the search goes on before it lets the page go on. */
const SLICE_MS = 10

/** Above everything the app draws. */
const ON_TOP = '2147483647'

/**
 * Draws over the page what `find` finds on it, and again each time something
 * moves or changes. A press goes through it, and so does what `find` asks
 * the browser about a point. Answers with a function that takes it off.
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
  // Outside the body, whose changes are watched below.
  document.documentElement.append(canvas)

  let timer: ReturnType<typeof setTimeout> | undefined
  /** The search going on, dropped once the page moves. */
  let search: symbol | undefined
  async function draw() {
    timer = undefined
    // It finishes first, or a page that never stops changing would get
    // nothing drawn.
    if (search) {
      drawSoon()
      return
    }
    const current = (search = Symbol())
    const marks: Mark[] = []
    let pause = performance.now() + SLICE_MS
    for (const mark of find()) {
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
  /** What is drawn would be left behind while the page scrolls. */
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
  for (const event of ['transitionend', 'animationend', 'load']) {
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
  // Setting its size clears it too.
  canvas.width = Math.round(window.innerWidth * scale)
  canvas.height = Math.round(window.innerHeight * scale)
  context.scale(scale, scale)

  const theme = getComputedStyle(document.documentElement)
  const fine = theme.getPropertyValue('--gl-accent')
  const wrong = theme.getPropertyValue('--gl-danger')

  // What is wrong goes last, over the rest.
  const problems = marks.filter((mark) => mark.problem)
  for (const { rect } of marks.filter((mark) => !mark.problem)) box(context, rect, fine, 0.1)
  for (const { rect, parts = [] } of problems) {
    box(context, rect, wrong, 0.15)
    for (const part of parts) box(context, part, wrong, 0.5)
  }
  const taken = problems.map((mark) => mark.rect)
  for (const { rect, problem } of problems) taken.push(label(context, rect, problem!, wrong, taken))
}

function box(context: CanvasRenderingContext2D, { left, top, right, bottom }: Rect, colour: string, fill: number) {
  context.fillStyle = context.strokeStyle = colour
  context.globalAlpha = fill
  context.fillRect(left, top, right - left, bottom - top)
  context.globalAlpha = 1
  // A light line inside the coloured one, to tell it from a cover.
  context.lineWidth = 1
  context.strokeStyle = 'rgb(255 255 255 / 0.7)'
  context.strokeRect(left + 1.5, top + 1.5, right - left - 3, bottom - top - 3)
  context.strokeStyle = colour
  context.strokeRect(left + 0.5, top + 0.5, right - left - 1, bottom - top - 1)
}

const LABEL_HEIGHT = 13

/** Beside the box, on the first side where it covers none of what is `taken`,
 * or above it when there is none. Answers with where it is. */
function label(context: CanvasRenderingContext2D, rect: Rect, text: string, colour: string, taken: Rect[]): Rect {
  context.font = '600 10px system-ui, sans-serif'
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
