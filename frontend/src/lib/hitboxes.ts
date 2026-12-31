import { info, printElements } from './console'
import type { Mark, PageMarks, Rect } from './marksCanvas'
import { TARGETS } from './tapFeedback'

/** Everything that answers to a press. */
const PRESSABLE = `${TARGETS}, input, textarea, select`
const DISABLED = ':disabled, [aria-disabled="true"]'

/** The smallest an area should be, on its shorter side: for a finger, what
 * the app's own buttons grow to, and for a mouse, the least WCAG 2.2 asks
 * for (2.5.8). */
const FINGER_PX = 44
const MOUSE_PX = 24

/** Less than this in common is a rounding of the layout. */
const TOUCHING_PX = 1

/** Something that can be pressed. */
interface Target {
  element: Element
  /** What is seen of it: its own box. */
  box: Rect
  /** What answers to a press, which is more than its box when it has a
   * pseudo-element to grow it. */
  area: Rect
  /** The same two, without what a scroller or a clipped box cuts off. */
  shownBox: Rect
  shownArea: Rect
  /** What it moves with, or is stacked in (see layerOf). */
  layer: Element | null
}

interface Hitbox extends Mark {
  element: Element
  /** All of it, on screen or not. */
  area: Rect
  small: boolean
  /** What answers in its place on a part of its box. */
  coveredBy: Element[]
}

export const hitboxes: PageMarks = {
  find: findHitboxes,

  report() {
    const found = [...findHitboxes()].filter((hitbox) => hitbox !== null)
    const wrong = found.filter((hitbox) => hitbox.problem)
    info('Drawing what answers to a press', {
      areas: found.length,
      small: found.filter((hitbox) => hitbox.small).length,
      covered: found.filter((hitbox) => hitbox.coveredBy.length > 0).length,
      smallest: `${smallestSide()}px`,
    })
    printElements(
      wrong.map(({ element, small, area, coveredBy }) => [
        [
          small ? `Too small: ${size(area)} px, the minimum is ${smallestSide()}` : '',
          coveredBy.length > 0 ? `Partly covered: the first one, by the ${coveredBy.length > 1 ? 'others' : 'second'}` : '',
        ]
          .filter(Boolean)
          .join('. '),
        element,
        ...coveredBy,
      ]),
    )
  },
}

function smallestSide(): number {
  return window.matchMedia('(pointer: coarse)').matches ? FINGER_PX : MOUSE_PX
}

/** What answers to a press on the part of the page that is on screen, and
 * what is wrong with each. */
function* findHitboxes(): Generator<Hitbox | null> {
  const smallest = smallestSide()
  const targets = findTargets()
  const byElement = new Map(targets.map((target) => [target.element, target]))

  for (const target of targets) {
    const { element, area } = target
    const thieves = targets.filter((other) => takesFrom(other, target))
    const rect = answeringPart(target, byElement) ?? (thieves.length > 0 ? target.shownArea : null)
    if (!rect) {
      yield null
      continue
    }

    // By the whole of it, for what is halfway out of the screen.
    const small = Math.min(width(area), height(area)) < smallest - 0.5 && !isInSentence(element)
    const problem = [small ? size(area) : '', thieves.length > 0 ? 'covered' : ''].filter(Boolean).join(', ')
    yield {
      element,
      area,
      rect,
      small,
      coveredBy: thieves.map((thief) => thief.element),
      problem: problem || undefined,
      parts: thieves.map((thief) => intersection(thief.shownArea, target.shownBox)),
    }
  }
}

function findTargets(): Target[] {
  const screen: Rect = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }
  const targets: Target[] = []
  for (const element of document.querySelectorAll(PRESSABLE)) {
    if (element.matches(DISABLED) || getComputedStyle(element).pointerEvents === 'none') continue
    const box = toRect(element.getBoundingClientRect())
    // Too far off the screen for what grows it to reach.
    if (isEmpty(box) || isEmpty(intersection(grown(box, FINGER_PX), screen))) continue

    const area = pressArea(element, box)
    const clip = intersection(clipOf(element), screen)
    const shownArea = intersection(area, clip)
    if (isEmpty(shownArea)) continue
    targets.push({ element, box, area, shownBox: intersection(box, clip), shownArea, layer: layerOf(element) })
  }
  return targets
}

/** An element's box, with those of the pseudo-elements that grow what
 * answers to a press: the ones laid out against it, which take presses. */
function pressArea(element: Element, box: Rect): Rect {
  const style = getComputedStyle(element)
  // Laid out against something else further up.
  if (style.position === 'static') return box
  let area = box
  for (const name of ['::before', '::after']) {
    const pseudo = getComputedStyle(element, name)
    if (pseudo.content === 'none' || pseudo.position !== 'absolute' || pseudo.pointerEvents === 'none') continue
    area = union(area, {
      left: box.left + parseFloat(style.borderLeftWidth) + parseFloat(pseudo.left),
      top: box.top + parseFloat(style.borderTopWidth) + parseFloat(pseudo.top),
      right: box.right - parseFloat(style.borderRightWidth) - parseFloat(pseudo.right),
      bottom: box.bottom - parseFloat(style.borderBottomWidth) - parseFloat(pseudo.bottom),
    })
  }
  return area
}

/** What is left of the page for an element once everything around it that
 * scrolls or clips has cut it. */
function clipOf(element: Element): Rect {
  let clip: Rect = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }
  let inner = element
  for (;;) {
    // Fixed to the screen, whatever it is in.
    if (getComputedStyle(inner).position === 'fixed') return clip
    const parent = inner.parentElement
    if (!parent) return clip
    if (getComputedStyle(parent).overflowX !== 'visible') {
      clip = intersection(clip, toRect(parent.getBoundingClientRect()))
    }
    inner = parent
  }
}

/** The closest thing around an element that scrolls, or that is laid over
 * the rest. One thing over another is only a mistake within the same one: a
 * menu covers the page on purpose, and so does a bar the page scrolls under. */
function layerOf(element: Element): Element | null {
  for (let around = element.parentElement; around; around = around.parentElement) {
    const { zIndex, position, overflowY } = getComputedStyle(around)
    if (zIndex !== 'auto' || position === 'fixed') return around
    if (/auto|scroll/.test(overflowY) && around.scrollHeight > around.clientHeight) return around
  }
  return null
}

/** Whether `thief` answers to a press on a part of what is seen of `target`,
 * and is not there on purpose. */
function takesFrom(thief: Target, target: Target): boolean {
  if (thief === target || thief.layer !== target.layer) return false
  const common = intersection(thief.shownArea, target.shownBox)
  if (width(common) <= TOUCHING_PX || height(common) <= TOUCHING_PX) return false
  if (thief.element.contains(target.element) || target.element.contains(thief.element)) return false
  if (isOn(thief, target)) return false
  return pressableAt((common.left + common.right) / 2, (common.top + common.bottom) / 2) === thief.element
}

/** Whether one is drawn on the other: a button on a card, or the one that
 * clears a text field. */
function isOn({ box }: Target, { box: under }: Target): boolean {
  const x = (box.left + box.right) / 2
  const y = (box.top + box.bottom) / 2
  return x > under.left && x < under.right && y > under.top && y < under.bottom
}

function pressableAt(x: number, y: number): Element | null {
  return document.elementFromPoint(x, y)?.closest(PRESSABLE) ?? null
}

/** The part of a target's area that does answer to a press, without what
 * something over it covers: null when that is all of it. */
function answeringPart(target: Target, byElement: Map<Element, Target>): Rect | null {
  const { left, top, right, bottom } = target.shownArea
  const answers = (x: number, y: number) => {
    const pressed = pressableAt(x, y)
    if (!pressed) return false
    if (target.element.contains(pressed)) return true
    const other = byElement.get(pressed)
    return other !== undefined && other.layer === target.layer && isOn(other, target)
  }

  const inset = 0.5
  const across = [(left + right) / 2, left + inset, right - inset]
  const down = [(top + bottom) / 2, top + inset, bottom - inset]
  const start = down.flatMap((y) => across.map((x) => ({ x, y }))).find(({ x, y }) => answers(x, y))
  if (!start) return null

  /** From an edge towards a point that answers, where it starts to. */
  const edge = (from: number, to: number, answersAt: (at: number) => boolean) => {
    if (answersAt(from + Math.sign(to - from) * inset)) return from
    let [out, inside] = [from, to]
    while (Math.abs(inside - out) > inset) {
      const middle = (out + inside) / 2
      if (answersAt(middle)) inside = middle
      else out = middle
    }
    return inside
  }
  return {
    left: edge(left, start.x, (x) => answers(x, start.y)),
    top: edge(top, start.y, (y) => answers(start.x, y)),
    right: edge(right, start.x, (x) => answers(x, start.y)),
    bottom: edge(bottom, start.y, (y) => answers(start.x, y)),
  }
}

/** A link, or a button, among the words of a sentence is as tall as its
 * line, which WCAG leaves out too. */
function isInSentence(element: Element): boolean {
  if (!getComputedStyle(element).display.startsWith('inline')) return false
  const around = [...(element.parentNode?.childNodes ?? [])]
  return around.some((node) => node.nodeType === Node.TEXT_NODE && /\p{L}/u.test(node.textContent ?? ''))
}

function toRect({ left, top, right, bottom }: DOMRect): Rect {
  return { left, top, right, bottom }
}

function width({ left, right }: Rect): number {
  return right - left
}

function height({ top, bottom }: Rect): number {
  return bottom - top
}

function size(rect: Rect): string {
  return `${Math.round(width(rect))} × ${Math.round(height(rect))}`
}

function isEmpty(rect: Rect): boolean {
  return width(rect) <= 0 || height(rect) <= 0
}

function grown({ left, top, right, bottom }: Rect, by: number): Rect {
  return { left: left - by, top: top - by, right: right + by, bottom: bottom + by }
}

function intersection(a: Rect, b: Rect): Rect {
  return {
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  }
}

function union(a: Rect, b: Rect): Rect {
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  }
}
