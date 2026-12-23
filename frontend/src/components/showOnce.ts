/**
 * A ref for something shown only once, such as new recovery codes or an
 * invite link, as it appears: it is brought into view, which on a phone it
 * may not be, and the focus goes to its Copy button (`data-copy`), so that
 * the keyboard and a screen reader land on it rather than on the page.
 */
export function showOnce(element: HTMLElement | null) {
  if (!element) return
  element.scrollIntoView({ block: 'nearest' })
  element.querySelector<HTMLElement>('[data-copy]')?.focus({ preventScroll: true })
}
