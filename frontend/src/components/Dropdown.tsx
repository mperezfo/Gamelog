import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react'

import { foldCase } from '../lib/fuzzy'
import { MAX_LOOKUP_NAME } from '../types/lookup'
import { ChevronDownIcon, PlusIcon } from './icons'
import { OptionRow } from './OptionRow'
import { Popover } from './Popover'

export interface DropdownOption<T extends string> {
  value: T
  label: string
  /** Shown after the label, on the trigger and in the list, and never cut:
   * the label truncates first (see OptionRow). */
  marker?: ReactNode
}

interface DropdownProps<T extends string> {
  id?: string
  value: T
  onChange: (value: T) => void
  options: DropdownOption<T>[]
  /** Shown, dimmed, while `value` matches none of the options. */
  placeholder?: string
  'aria-label'?: string
  disabled?: boolean
  /** Sizes and colours the trigger button; its layout is fixed. */
  className?: string
  /** Which edge of the trigger the list lines up with, for a trigger near
   * the right edge of a screen whose list is wider than it is. */
  align?: 'left' | 'right'
  /** The small arrow on the trigger. Off for a trigger that sits inside a
   * larger control, which already reads as one. */
  chevron?: boolean
  /** Puts a search field at the top of the list, which narrows it down, and
   * lets what is typed there become a new option when none has that name,
   * ignoring case and accents (a platform the library does not have yet).
   * What the new option is, and when it is created, is the caller's. */
  onCreate?: (name: string) => void
  ref?: Ref<HTMLButtonElement>
}

/**
 * Our own replacement for a native `<select>`, in the style of the filter
 * popovers on the Games page.
 *
 * A native select hands the picking over to the operating system, which on a
 * phone is a separate sheet this app cannot style, cannot give tap feedback
 * to, and which leaves the select itself ringed as if it were keyboard
 * focused once it closes. This one is ordinary markup instead: a trigger
 * button and a list in a Popover under it.
 *
 * Keyboard: Arrow keys open it and move through it, Enter or Space picks,
 * Escape closes it and returns to the trigger, Tab leaves it. Focus only
 * goes back to the trigger after a keyboard pick: after a tap that would
 * paint the focus ring this component exists to avoid.
 */
export function Dropdown<T extends string>({
  id,
  value,
  onChange,
  options,
  placeholder = '',
  'aria-label': ariaLabel,
  disabled,
  className = '',
  align = 'left',
  chevron = true,
  onCreate,
  ref,
}: DropdownProps<T>) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const listId = useId()

  const selected = options.find((option) => option.value === value)
  // Where focus lands on opening, so the arrow keys continue from there.
  // Focusing is harmless after a tap: a script focusing a button right
  // after a pointer press does not count as keyboard focus, so no ring
  // appears.
  const initial = selected?.value ?? options[0]?.value

  const trimmedQuery = query.trim()
  const foldedQuery = foldCase(trimmedQuery)
  const shown = foldedQuery ? options.filter((option) => foldCase(option.label).includes(foldedQuery)) : options
  const canCreate =
    Boolean(onCreate) && trimmedQuery !== '' && !options.some((option) => foldCase(option.label) === foldedQuery)

  // The current choice in the middle of the list, for a long one such as
  // the years of the date picker. Before paint, so it never shows a frame
  // scrolled to the top.
  useLayoutEffect(() => {
    // With a search field, the list under it is what scrolls.
    const list = listRef.current?.querySelector<HTMLElement>('[role="listbox"]') ?? listRef.current
    const row = list?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!open || !list || !row) return
    const offset = row.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop
    list.scrollTop = offset - (list.clientHeight - row.offsetHeight) / 2
  }, [open])

  function close(refocus: boolean) {
    setOpen(false)
    setQuery('')
    if (refocus) triggerRef.current?.focus()
  }

  function pick(next: T, refocus: boolean) {
    if (next !== value) onChange(next)
    close(refocus)
  }

  function create(refocus: boolean) {
    onCreate?.(trimmedQuery)
    close(refocus)
  }

  /** Enter in the search field picks the one option left, or creates the
   * name typed, and never submits the form around the dropdown. */
  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    if (canCreate) create(true)
    else if (shown.length === 1) pick(shown[0].value, true)
  }

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
    } else if (event.key === 'Escape' && open) {
      // Before focus has moved into the list, which waits a frame for it
      // to be placed (see Popover), an Escape still closes the list alone.
      event.stopPropagation()
      setOpen(false)
    }
  }

  function handleListKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const rows = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[role="option"], [data-create]') ?? [])
    const index = rows.indexOf(document.activeElement as HTMLElement)
    // In the search field, Home, End and Up move the caret instead.
    if (event.target instanceof HTMLInputElement && event.key !== 'ArrowDown') return

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        rows[Math.min(rows.length - 1, index + 1)]?.focus()
        break
      case 'ArrowUp':
        event.preventDefault()
        rows[Math.max(0, index - 1)]?.focus()
        break
      case 'Home':
        event.preventDefault()
        rows[0]?.focus()
        break
      case 'End':
        event.preventDefault()
        rows[rows.length - 1]?.focus()
        break
    }
  }

  return (
    <>
      <button
        id={id}
        ref={(node) => {
          triggerRef.current = node
          if (typeof ref === 'function') ref(node)
          else if (ref) ref.current = node
        }}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={handleTriggerKeyDown}
        className={[
          'group/trigger flex items-center justify-between gap-1.5 text-left outline-none',
          'focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-50',
          className,
        ].join(' ')}
      >
        <span className={`flex min-w-0 items-baseline gap-1.5 ${selected ? '' : 'text-ink-faint'}`}>
          <span className="truncate">{selected?.label ?? placeholder}</span>
          {selected?.marker}
        </span>
        {chevron && (
          <ChevronDownIcon className="size-3.5 shrink-0 text-ink-faint transition-colors duration-75 group-hover/trigger:text-ink group-disabled/trigger:text-ink-faint" />
        )}
      </button>

      <Popover
        ref={listRef}
        anchorRef={triggerRef}
        open={open}
        onClose={() => {
          setOpen(false)
          setQuery('')
        }}
        placement={align === 'right' ? 'bottom-end' : 'bottom-start'}
        // With a search field the popover holds more than the list, which
        // is then the part under it.
        role={onCreate ? 'dialog' : 'listbox'}
        id={onCreate ? undefined : listId}
        aria-label={ariaLabel}
        onKeyDown={handleListKeyDown}
        className={[
          'max-h-[min(40vh,var(--popover-available-height,40vh))] w-max min-w-(--popover-anchor-width)',
          'max-w-[min(20rem,80vw)]',
          onCreate ? 'flex flex-col overflow-hidden' : 'overflow-y-auto p-1',
        ].join(' ')}
      >
        {onCreate && (
          <input
            autoComplete="off"
            spellCheck={false}
            data-autofocus=""
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleSearchKeyDown}
            // What is typed here may become a new record's name.
            maxLength={MAX_LOOKUP_NAME}
            placeholder="Search…"
            aria-label="Search"
            className="w-full shrink-0 border-b border-line bg-transparent px-2.5 py-2 text-sm text-ink outline-none placeholder:text-ink-faint"
          />
        )}
        <div
          role={onCreate ? 'listbox' : undefined}
          id={onCreate ? listId : undefined}
          aria-label={onCreate ? ariaLabel : undefined}
          className={onCreate ? 'min-h-0 overflow-y-auto p-1' : 'contents'}
        >
          {shown.map((option) => (
            <OptionRow
              key={option.value}
              role="option"
              aria-selected={option.value === value}
              // Out of the Tab order: the arrow keys move through the list,
              // and Tab leaves it (see Popover).
              tabIndex={-1}
              data-autofocus={!onCreate && option.value === initial ? '' : undefined}
              label={option.label}
              marker={option.marker}
              active={option.value === value}
              // A keyboard "click" has no pointer position, which is how a
              // pick by Enter or Space is told from a tap.
              onClick={(event) => pick(option.value, event.detail === 0)}
            />
          ))}
          {onCreate && shown.length === 0 && !canCreate && (
            <p className="px-2 py-2 text-xs text-ink-faint">No matches.</p>
          )}
          {canCreate && (
            <button
              type="button"
              tabIndex={-1}
              data-create=""
              onClick={(event) => create(event.detail === 0)}
              className="flex w-full items-center gap-1.5 rounded-control px-2 py-1.5 text-left text-sm text-accent transition-colors duration-75 hover:bg-hover focus-visible:bg-hover focus-visible:outline-none"
            >
              <PlusIcon className="size-3.5 shrink-0" />
              <span className="truncate">{`Create "${trimmedQuery}"`}</span>
            </button>
          )}
        </div>
      </Popover>
    </>
  )
}
