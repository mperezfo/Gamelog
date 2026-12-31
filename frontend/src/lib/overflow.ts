import { info, printElements } from './console'
import type { Mark, PageMarks } from './marksCanvas'

/** What scrolls sideways on purpose. By its class, since the styles of the
 * page cannot tell: `overflow-y-auto` leaves the other axis on `auto` too. */
const SIDEWAYS = '.overflow-x-auto, .overflow-auto'

/** Less than this is a rounding of the layout. */
const ROUNDING_PX = 1

interface Overflowing extends Mark {
  element: Element
}

export const overflow: PageMarks = {
  find: findOverflowing,

  report() {
    const found = findOverflowing()
    if (found.length === 0) {
      info('Nothing sticks out of the page')
      return
    }
    info('Marking what sticks out of the page', { elements: found.length })
    printElements(found.map(({ element, problem }) => [problem!, element]))
  },
}

/** What goes past the right edge of the page, or of anything that scrolls
 * up and down: it makes that scroll sideways, or is cut off. */
function findOverflowing(): Overflowing[] {
  const app = document.getElementById('root')?.firstElementChild
  const scrollers = [...document.body.querySelectorAll('*')].filter(
    (element) => element === app || (/auto|scroll/.test(getComputedStyle(element).overflowY) && !element.matches(SIDEWAYS)),
  )
  return [document.documentElement, ...scrollers].flatMap((scroller) => {
    if (scroller.scrollWidth <= scroller.clientWidth + ROUNDING_PX) return []
    const edge = scroller.getBoundingClientRect().left + scroller.clientLeft + scroller.clientWidth
    return pastEdge(scroller, edge)
  })
}

/** The outermost elements in `parent` that go past `edge`. */
function pastEdge(parent: Element, edge: number): Overflowing[] {
  return [...parent.children].flatMap((element) => {
    const { position, overflowX } = getComputedStyle(element)
    // Out of the layout of what scrolls.
    if (position === 'fixed') return []
    const { left, top, right, bottom } = element.getBoundingClientRect()
    if (right > edge + ROUNDING_PX) {
      return { element, rect: { left, top, right, bottom }, problem: `${Math.round(right - edge)} px out` }
    }
    // Whatever is in it is cut off, or scrolls, on its own.
    return overflowX === 'visible' ? pastEdge(element, edge) : []
  })
}
