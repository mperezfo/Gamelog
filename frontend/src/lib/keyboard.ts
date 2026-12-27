/** Whether `element` is a place where typing a letter should type it, not
 * trigger a keyboard shortcut. */
export function isTypingTarget(element: Element | null): boolean {
  if (!element) return false
  if (element instanceof HTMLElement && element.isContentEditable) return true
  return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement
}

/** Anything open over the page, the game panel and the game menu's sheet on
 * a touch screen included. */
export const COVERING = '[data-popover], [role="menu"], [role="dialog"]'

/** What is open over the page now. Not the game panel once it is sliding
 * out, when it is inert. */
export function openOverPage(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(COVERING)).filter((element) => !element.closest('[inert]'))
}

/** Whether something open over the page keeps its keys to itself. */
export function isPageCovered(): boolean {
  return openOverPage().length > 0
}

/** Keys of our own, that no keyboard has: useVimKeys presses them, and
 * useArrowSelection answers to them with something selected. */
export const HALF_PAGE_UP = 'HalfPageUp'
export const HALF_PAGE_DOWN = 'HalfPageDown'
export const ROW_START = 'RowStart'
export const ROW_END = 'RowEnd'

/** Puts the cursor at the end of a text field, after what is written in it,
 * as a keyboard shortcut that jumps to a search box does. */
export function focusAtEnd(input: HTMLInputElement | null | undefined) {
  if (!input) return
  input.focus()
  input.setSelectionRange(input.value.length, input.value.length)
}
