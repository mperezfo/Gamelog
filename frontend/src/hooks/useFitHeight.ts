import { useLayoutEffect, type RefObject } from 'react'

/** Keeps a multi-line field as tall as its text, from its `rows` lines up to
 * its maximum height. */
export function useFitHeight(ref: RefObject<HTMLTextAreaElement | null>, value: unknown) {
  // Measured from `auto`, which falls back to `rows`, so that it shrinks
  // again as text is deleted. Before paint, so it never shows a frame at
  // the old height. A change of width rewraps the text, so that is
  // measured again too.
  useLayoutEffect(() => {
    const textarea = ref.current
    if (!textarea) return
    function fit() {
      if (!textarea) return
      // Collapsing it for a moment can shorten whatever scrolls around it,
      // which would pull a form scrolled to its end back up.
      const scrolled: [Element, number][] = []
      for (let element = textarea.parentElement; element; element = element.parentElement) {
        if (element.scrollTop > 0) scrolled.push([element, element.scrollTop])
      }
      textarea.style.height = 'auto'
      const border = textarea.offsetHeight - textarea.clientHeight
      textarea.style.height = `${textarea.scrollHeight + border}px`
      for (const [element, top] of scrolled) element.scrollTop = top
    }
    fit()
    let width = textarea.offsetWidth
    const observer = new ResizeObserver(() => {
      if (textarea.offsetWidth === width) return
      width = textarea.offsetWidth
      fit()
    })
    observer.observe(textarea)
    return () => observer.disconnect()
  }, [ref, value])
}
