/** `gamelog.focus()`: finds the elements that the Tab key goes through, in
 * order, and the one that has the focus. */

import { info, infoWithElements } from './console'
import { visiblePart } from './geometry'
import type { PageMarks } from './marksCanvas'

/** What the Tab key can stop at. Browsers also stop at some areas that scroll,
 * and Firefox at all of them. Those are left out. */
const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [tabindex]'

export const focusOrder: PageMarks = {
  *find() {
    const focused = focusedElement()
    let count = 0
    for (const element of document.querySelectorAll<HTMLElement>(FOCUSABLE)) {
      const reachable = isReachable(element)
      if (reachable) count += 1
      const strong = element === focused
      const rect = reachable || strong ? visiblePart(element) : null
      yield rect && { rect, strong, number: reachable ? count : undefined }
    }
  },

  report() {
    const order = [...document.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(isReachable)
    const focused = focusedElement()
    const elements = order.length
    if (!focused) {
      info('Showing the tab order', { elements, focused: 'nothing' })
      return
    }
    // Some elements have the focus without being in the order, such as a panel
    // that has just opened.
    const number = order.indexOf(focused) + 1
    infoWithElements('Showing the tab order', { elements, focused: number ? `number ${number}` : 'an element without a number' }, [
      ['Has the focus:', focused],
    ])
  },
}

/** The element that has the focus, or null if there is none. In that case,
 * `document.activeElement` is the body. */
function focusedElement(): HTMLElement | null {
  const focused = document.activeElement
  return focused instanceof HTMLElement && focused !== document.body ? focused : null
}

/** Whether the Tab key stops at an element. The tab order is the same as the
 * document order, because the app never sets a positive tabindex. */
function isReachable(element: HTMLElement): boolean {
  return (
    element.tabIndex >= 0 &&
    !element.matches(':disabled') &&
    !element.closest('[inert]') &&
    element.checkVisibility({ visibilityProperty: true })
  )
}
