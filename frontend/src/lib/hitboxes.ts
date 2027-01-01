import { infoWithElements } from './console'
import { clipOf, height, intersection, isEmpty, layerOf, screenRect, toRect, width, type Rect } from './geometry'
import type { Mark, PageMarks } from './marksCanvas'
import { TARGETS } from './tapFeedback'

/** Everything that responds to a press. */
const PRESSABLE = `${TARGETS}, input, textarea, select`
const DISABLED = ':disabled, [aria-disabled="true"]'

/** The minimum size of a click area, on its shorter side. For touch, it is the
 * size that the app's own buttons are extended to. For a mouse, it is the
 * minimum in WCAG 2.2 (criterion 2.5.8). */
const FINGER_PX = 44
const MOUSE_PX = 24

/** An overlap of this size or less is only a rounding error in the layout. */
const TOUCHING_PX = 1

/** Something that can be pressed. */
interface Target {
  element: Element
  /** The box of the element, including any part that is cut off. */
  box: Rect
  /** The area that responds to a press. It is larger than the box when a
   * pseudo-element extends it. */
  area: Rect
  /** The same two, without the parts that are off screen or that an ancestor
   * cuts off. */
  shownBox: Rect
  shownArea: Rect
  /** The closest ancestor that scrolls or is stacked above the rest of the
   * page, if any (see layerOf). */
  layer: Element | null
}

interface Hitbox extends Mark {
  element: Element
  /** The whole click area, including any part that is off screen. */
  area: Rect
  small: boolean
  /** The other elements that receive the presses on part of the box of this
   * one. */
  coveredBy: Element[]
}

export const hitboxes: PageMarks = {
  find: findHitboxes,

  report() {
    const found = [...findHitboxes()].filter((hitbox) => hitbox !== null)
    const wrong = found.filter((hitbox) => hitbox.problem)
    infoWithElements(
      'Showing the click areas',
      {
        areas: found.length,
        small: found.filter((hitbox) => hitbox.small).length,
        covered: found.filter((hitbox) => hitbox.coveredBy.length > 0).length,
        minimum: `${smallestSide()}px`,
      },
      wrong.map(({ element, small, area, coveredBy }) => [
        [
          small ? `Too small: ${size(area)} px, the minimum is ${smallestSide()}` : '',
          coveredBy.length > 0 ? `Partly covered: the ${coveredBy.length > 1 ? 'other elements cover' : 'second element covers'} part of the first` : '',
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

/** Finds the elements on screen that respond to a press, and what is wrong
 * with each one, if anything. */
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

    // Measures the whole area, so that an element that is partly off screen
    // does not count as too small.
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
  const screen = screenRect()
  const targets: Target[] = []
  for (const element of document.querySelectorAll(PRESSABLE)) {
    if (element.matches(DISABLED) || getComputedStyle(element).pointerEvents === 'none') continue
    const box = toRect(element.getBoundingClientRect())
    // Empty, or too far off screen for a pseudo-element to extend it into view.
    if (isEmpty(box) || isEmpty(intersection(grown(box, FINGER_PX), screen))) continue

    const area = pressArea(element, box)
    const clip = intersection(clipOf(element), screen)
    const shownArea = intersection(area, clip)
    if (isEmpty(shownArea)) continue
    targets.push({ element, box, area, shownBox: intersection(box, clip), shownArea, layer: layerOf(element) })
  }
  return targets
}

/** The box of an element, extended with its `::before` and `::after` when they
 * are positioned relative to it and respond to a press. */
function pressArea(element: Element, box: Rect): Rect {
  const style = getComputedStyle(element)
  // Its pseudo-elements are positioned relative to an ancestor instead.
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

/** Whether `thief` receives the presses on a visible part of the box of
 * `target`, without being there on purpose. */
function takesFrom(thief: Target, target: Target): boolean {
  if (thief === target || thief.layer !== target.layer) return false
  const common = intersection(thief.shownArea, target.shownBox)
  if (width(common) <= TOUCHING_PX || height(common) <= TOUCHING_PX) return false
  if (thief.element.contains(target.element) || target.element.contains(thief.element)) return false
  if (isOn(thief, target)) return false
  return pressableAt((common.left + common.right) / 2, (common.top + common.bottom) / 2) === thief.element
}

/** Whether the centre of the first target is inside the second, as with a
 * button on a card or the button that clears a text field. */
function isOn({ box }: Target, { box: under }: Target): boolean {
  const x = (box.left + box.right) / 2
  const y = (box.top + box.bottom) / 2
  return x > under.left && x < under.right && y > under.top && y < under.bottom
}

function pressableAt(x: number, y: number): Element | null {
  return document.elementFromPoint(x, y)?.closest(PRESSABLE) ?? null
}

/** The part of a target's area that responds to a press, without the parts
 * that other elements cover. An element that is on the target, such as a
 * button on a card, does not count as covering it. Null when the whole area is
 * covered. */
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

  /** Searches from an edge towards a point that responds to a press, and
   * returns where the area starts to respond. */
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

/** Whether a link or a button is part of a sentence. It is then only as tall
 * as its line of text, and WCAG makes an exception for it. */
function isInSentence(element: Element): boolean {
  if (!getComputedStyle(element).display.startsWith('inline')) return false
  const around = [...(element.parentNode?.childNodes ?? [])]
  return around.some((node) => node.nodeType === Node.TEXT_NODE && /\p{L}/u.test(node.textContent ?? ''))
}

function size(rect: Rect): string {
  return `${Math.round(width(rect))} × ${Math.round(height(rect))}`
}

function grown({ left, top, right, bottom }: Rect, by: number): Rect {
  return { left: left - by, top: top - by, right: right + by, bottom: bottom + by }
}

function union(a: Rect, b: Rect): Rect {
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  }
}
