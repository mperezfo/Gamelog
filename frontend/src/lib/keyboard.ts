/** Whether `element` is a place where typing a letter should type it, not
 * trigger a keyboard shortcut. */
export function isTypingTarget(element: Element | null): boolean {
  if (!element) return false
  if (element instanceof HTMLElement && element.isContentEditable) return true
  return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement
}

/** Puts the cursor at the end of a text field, after what is written in it,
 * as a keyboard shortcut that jumps to a search box does. */
export function focusAtEnd(input: HTMLInputElement | null | undefined) {
  if (!input) return
  input.focus()
  input.setSelectionRange(input.value.length, input.value.length)
}
