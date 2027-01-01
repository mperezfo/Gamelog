import { info, infoWithElements } from './console'
import type { Mark, PageMarks } from './marksCanvas'

/** Elements that scroll sideways on purpose. They are matched by class,
 * because their computed styles do not show the intention: `overflow-y-auto`
 * sets the other axis to `auto` too. */
const SIDEWAYS = '.overflow-x-auto, .overflow-auto'

/** An overflow of this size or less is only a rounding error in the layout. */
const ROUNDING_PX = 1

interface Overflowing extends Mark {
  element: Element
}

export const overflow: PageMarks = {
  find: findOverflowing,

  report() {
    const found = findOverflowing()
    if (found.length === 0) {
      info('Nothing overflows the page')
      return
    }
    infoWithElements(
      'Highlighting the elements that overflow the page',
      { elements: found.length },
      found.map(({ element, problem }) => [problem!, element]),
    )
  },
}

/** Finds the elements that go past the right edge of the page, or of an
 * element that scrolls vertically. They either cause horizontal scrolling or
 * are cut off. */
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
    // A fixed element is not part of the content that scrolls.
    if (position === 'fixed') return []
    const { left, top, right, bottom } = element.getBoundingClientRect()
    if (right > edge + ROUNDING_PX) {
      return { element, rect: { left, top, right, bottom }, problem: `${Math.round(right - edge)} px past the edge` }
    }
    // An element whose overflow is not visible clips or scrolls its own content.
    return overflowX === 'visible' ? pastEdge(element, edge) : []
  })
}
