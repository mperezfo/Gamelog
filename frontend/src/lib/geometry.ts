/** Where the elements of the page are, for the marks drawn over it (see
 * marksCanvas.ts). */

/** A box in CSS pixels, measured from the top left corner of the viewport. */
export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

export function toRect({ left, top, right, bottom }: DOMRect): Rect {
  return { left, top, right, bottom }
}

export function screenRect(): Rect {
  return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }
}

export function width({ left, right }: Rect): number {
  return right - left
}

export function height({ top, bottom }: Rect): number {
  return bottom - top
}

export function isEmpty(rect: Rect): boolean {
  return width(rect) <= 0 || height(rect) <= 0
}

export function intersection(a: Rect, b: Rect): Rect {
  return {
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  }
}

/** The part of the page where an element can be visible, given the ancestors
 * that scroll or clip their content. */
export function clipOf(element: Element): Rect {
  let clip: Rect = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }
  let inner = element
  for (;;) {
    // The ancestors of a fixed element do not cut it off.
    if (getComputedStyle(inner).position === 'fixed') return clip
    const parent = inner.parentElement
    if (!parent) return clip
    if (getComputedStyle(parent).overflowX !== 'visible') {
      clip = intersection(clip, toRect(parent.getBoundingClientRect()))
    }
    inner = parent
  }
}

/** The closest ancestor that scrolls or is stacked above the rest of the page,
 * or null if the element has none. An overlap is only a mistake between
 * elements in the same layer: a menu covers the page on purpose, and so does a
 * bar that the page scrolls under. */
export function layerOf(element: Element): Element | null {
  for (let around = element.parentElement; around; around = around.parentElement) {
    const { zIndex, position, overflowY } = getComputedStyle(around)
    if (zIndex !== 'auto' || position === 'fixed') return around
    if (/auto|scroll/.test(overflowY) && around.scrollHeight > around.clientHeight) return around
  }
  return null
}

/** The part of an element that is on the screen. It is null if there is none, or
 * if something in another layer, such as an open panel, covers its centre. */
export function visiblePart(element: Element): Rect | null {
  const rect = intersection(intersection(toRect(element.getBoundingClientRect()), clipOf(element)), screenRect())
  if (isEmpty(rect)) return null
  const onTop = document.elementFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2)
  return onTop && (element.contains(onTop) || layerOf(onTop) === layerOf(element)) ? rect : null
}
