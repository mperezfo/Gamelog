import { useLayoutEffect, useRef, type ReactNode } from 'react'

/**
 * A box as tall as what is in it, which eases to its new height as that
 * grows or shrinks: a list narrowed by what is typed, say. It goes on from
 * wherever it has got to, so that fast typing is one move rather than
 * several.
 *
 * Only the box is animated, to a height in pixels, since Firefox has no
 * `interpolate-size` to animate to `auto`. What is in it has its full height
 * at once, up to a maximum of its own if it scrolls: it never shows a
 * scrollbar it does not need while the box catches up. With reduced motion
 * the box simply follows it, and in a sheet too, which slides instead (see
 * SheetPanel).
 */
export function EasedHeight({ children }: { children: ReactNode }) {
  const boxRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const box = boxRef.current
    const content = contentRef.current
    if (!box || !content) return
    // Not animated until it has been drawn once: a popover only learns how
    // much room there is, and so how tall its list can be, as it is placed.
    let drawn = false
    const fit = () => {
      box.style.transitionProperty = drawn ? '' : 'none'
      box.style.height = `${content.getBoundingClientRect().height}px`
    }
    fit()
    const observer = new ResizeObserver(() => {
      fit()
      drawn = true
    })
    observer.observe(content)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={boxRef} className="overflow-clip transition-[height] duration-100 ease-out in-data-sheet:h-auto! motion-reduce:h-auto!">
      <div ref={contentRef}>{children}</div>
    </div>
  )
}
