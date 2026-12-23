import { useLayoutEffect, type RefObject } from 'react'

/**
 * Keeps `--scrollbar` (or `property`) on a scroll container at the width its
 * scrollbar takes
 * from the content, 0 while it has none, so that its right padding can give
 * that much back (`pr-[max(0px,calc(1.5rem-var(--scrollbar)))]`). Its
 * content then sits the same distance from both sides, and lines up with
 * whatever is above it outside the scroll container.
 *
 * Measured rather than assumed: the scrollbar is 10px in Chromium (see
 * index.css), thinner in Firefox, and takes no room at all where scrollbars
 * are drawn over the content, as on a phone. It appears and goes as the
 * content grows past the container and back, which resizes the container's
 * content box: that is what the observer catches.
 */
export function useScrollbarWidth(
  ref: RefObject<HTMLElement | null>,
  property = '--scrollbar',
  /** Where the width is written, when what sits beside the scroll container
   * needs it too: an element around both. */
  on?: RefObject<HTMLElement | null>,
) {
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const target = on?.current ?? element
    function measure() {
      if (!element) return
      const style = getComputedStyle(element)
      const borders = parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth)
      const width = Math.max(0, element.offsetWidth - element.clientWidth - borders)
      target.style.setProperty(property, `${width}px`)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref, property, on])
}
