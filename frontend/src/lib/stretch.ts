import { EASE_MOVE, MOVE_MS } from './motion'

/** How much wider it gets at most, in pixels. */
const MOST = 12

/** A cover in the hands of a pinch that opens nothing. */
export interface Stretch {
  /** Lets it give a little, less and less the farther the fingers spread, so
   * that the gesture is felt. `spread` is how many times farther apart they
   * are than at first. */
  to: (spread: number) => void
  /** Back to its size. */
  letGo: () => void
}

export function stretch(cover: HTMLElement): Stretch {
  const list = cover.closest<HTMLElement>('[data-page-scroll]')
  const grown = list ? copyOver(cover, list) : cover
  const width = cover.offsetWidth
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  return {
    to(spread) {
      const share = still ? 0 : 1 - Math.exp(2 * (1 - Math.max(1, spread)))
      grown.style.scale = String(1 + (MOST * share) / width)
    },
    letGo() {
      const { scale } = grown.style
      grown.style.scale = ''
      const back = grown.animate([{ scale }, {}], { duration: still ? 0 : MOVE_MS, easing: EASE_MOVE })
      if (list) back.onfinish = () => grown.remove()
    },
  }
}

/** A copy of a cover, right over it. A list cuts off what grows over its
 * scrollbar, and what holds the list does not. */
function copyOver(cover: HTMLElement, list: HTMLElement): HTMLElement {
  const copy = cover.cloneNode(true) as HTMLElement
  delete copy.dataset.coverOf
  copy.inert = true
  const { left, top, width, height } = cover.getBoundingClientRect()
  Object.assign(copy.style, { position: 'absolute', left: '0', top: '0', width: `${width}px`, height: `${height}px` })
  list.parentElement!.append(copy)
  const from = copy.getBoundingClientRect()
  copy.style.left = `${left - from.left}px`
  copy.style.top = `${top - from.top}px`
  return copy
}
