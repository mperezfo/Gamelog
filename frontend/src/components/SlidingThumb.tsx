import { useLayoutEffect, useRef, type RefObject } from 'react'

interface SlidingThumbProps {
  /** The value the toggle has selected, so that the thumb moves when it
   * changes. Which button that is, it reads from `data-selected`. */
  selected: unknown
  /** The thumb element, for a toggle that also moves it by hand, as
   * LibraryTabs does while a swipe is under way. */
  thumbRef?: RefObject<HTMLSpanElement | null>
}

/**
 * The raised background behind a segmented toggle's selected option, which
 * slides to the newly selected one instead of jumping there.
 *
 * It goes first inside the toggle's container, which must be `relative`;
 * the options are its siblings, `relative` too so that they paint above it,
 * and the selected one carries `data-selected="true"` and no background of
 * its own. Only a change of selection animates: the first placement, and any
 * re-measure because a label or the window changed width, are instant.
 *
 * The options also carry `data-no-tap`: the slide is their touch feedback,
 * and the ripple installTapFeedback would draw on top of it hides it on a phone.
 */
export function SlidingThumb({ selected, thumbRef }: SlidingThumbProps) {
  const ownRef = useRef<HTMLSpanElement>(null)
  const ref = thumbRef ?? ownRef
  const placed = useRef(false)

  useLayoutEffect(() => {
    const thumb = ref.current
    const container = thumb?.parentElement
    if (!thumb || !container) return

    // What the thumb was last set to, so that a re-measure that finds the
    // same box leaves it alone. The observer below reports every element
    // once as soon as it starts watching, and switching the transition off
    // then would cut a slide that just started short.
    let box = ''

    function place(animate: boolean) {
      if (!thumb || !container) return
      const target = container.querySelector<HTMLElement>(':scope > [data-selected="true"]')
      if (!target) {
        thumb.style.visibility = 'hidden'
        box = ''
        return
      }
      // Read all at once, before anything is written: each read after that
      // would have the browser lay the page out again.
      const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = target
      const next = `${offsetLeft},${offsetTop},${offsetWidth},${offsetHeight}`
      if (next === box) return
      box = next
      thumb.style.visibility = ''
      thumb.style.transition = animate ? '' : 'none'
      thumb.style.width = `${offsetWidth}px`
      thumb.style.height = `${offsetHeight}px`
      thumb.style.transform = `translate(${offsetLeft}px, ${offsetTop}px)`
    }

    place(placed.current)
    placed.current = true

    const observer = new ResizeObserver(() => place(false))
    observer.observe(container)
    for (const child of container.children) if (child !== thumb) observer.observe(child)
    return () => observer.disconnect()
  }, [selected, ref])

  return (
    <span
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none absolute top-0 left-0 rounded-[3px] bg-surface shadow-thumb transition-[transform,width,height] duration-200 ease-out motion-reduce:transition-none"
    />
  )
}
