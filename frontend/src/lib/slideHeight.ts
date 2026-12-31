/** How a list folds back to its first rows. Longer than the app's other
 * moves, as it may go a whole screen. */
export const FOLD_TIMING: KeyframeAnimationOptions = { duration: 250, easing: 'cubic-bezier(0.2, 0, 0, 1)' }

/** How it opens: slower and more even than folding, since most of what
 * opens is below the button, at the foot of the screen, where a quick slide
 * goes unseen. */
export const OPEN_TIMING: KeyframeAnimationOptions = { duration: 350, easing: 'ease-in-out' }

/** Where a page was scrolled to. */
export interface Scrolled {
  scroller: Element
  top: number
}

/**
 * Slides a box from one height to another, cutting off what is past it. With
 * `along`, the page scrolls with it from where it was, so that what is under
 * the box stays in its place on the screen.
 */
export function slideHeight(
  box: HTMLElement,
  from: number,
  to: number,
  timing: KeyframeAnimationOptions,
  along?: Scrolled | null,
): Animation {
  const animation = box.animate(
    [
      { height: `${from}px`, overflow: 'hidden' },
      { height: `${to}px`, overflow: 'hidden' },
    ],
    timing,
  )
  if (!along) return animation
  function follow() {
    if (animation.playState !== 'running') return
    scrollAlong(along!, from - box.offsetHeight)
    requestAnimationFrame(follow)
  }
  follow()
  animation.finished.then(
    () => scrollAlong(along, from - to),
    () => {},
  )
  return animation
}

/** Scrolls a page up by as much as something above has shrunk. */
export function scrollAlong({ scroller, top }: Scrolled, shrunk: number) {
  scroller.scrollTop = top - shrunk
}

/** What an element scrolls in, if anything. */
export function scrollerOf(element: HTMLElement | null | undefined): HTMLElement | null {
  let scroller = element?.parentElement ?? null
  while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement
  return scroller
}
