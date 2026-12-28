import type { KeyboardEvent } from 'react'

/** The keys of a list of options (see OptionList), as the `onKeyDown` of its
 * popover. The arrow keys, Home and End move the focus through the rows. From
 * the search field, only Down does. Enter there picks the row that creates the
 * typed name, or the only row left. It never submits the form around the
 * list. */
export function handleOptionKeys(event: KeyboardEvent<HTMLElement>) {
  if (event.defaultPrevented) return
  const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-option]'))
  if (event.target instanceof HTMLInputElement && event.key !== 'ArrowDown') {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
    event.preventDefault()
    const row = rows.find((row) => row.dataset.option === 'create') ?? (rows.length === 1 ? rows[0] : undefined)
    row?.click()
    return
  }
  const index = rows.indexOf(document.activeElement as HTMLElement)
  const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: rows.length - 1 }[event.key]
  if (next === undefined) return
  event.preventDefault()
  rows[Math.max(0, Math.min(rows.length - 1, next))]?.focus()
}
