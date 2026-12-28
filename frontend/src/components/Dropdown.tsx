import { useId, useLayoutEffect, useRef, useState, type HTMLAttributes, type KeyboardEvent, type ReactNode, type Ref } from 'react'

import { useFocusReturn } from '../hooks/useFocusReturn'
import { usePressToChoose } from '../hooks/usePressToChoose'
import { foldCase } from '../lib/fuzzy'
import { MAX_LOOKUP_NAME } from '../types/lookup'
import { EasedHeight } from './EasedHeight'
import { ChevronDownIcon } from './icons'
import { CreateRow, NoMatches, OptionRow, OptionSearch } from './OptionList'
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
  /** More for the trigger button, such as a menu (see useGamesLink). */
  triggerProps?: HTMLAttributes<HTMLButtonElement>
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
 * Mouse: a click on the trigger and another on an option, or one press
 * dragged from one to the other (see usePressToChoose).
 *
 * Keyboard: Arrow keys open it and move through it, Enter or Space picks,
 * Escape closes it and returns to the trigger, Tab leaves it. Focus only
 * goes back to the trigger after a keyboard pick: after a tap that would
 * paint the focus ring this component exists to avoid. Opened from
 * elsewhere (the palette), it goes back there instead (see useFocusReturn).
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
  triggerProps,
  ref,
}: DropdownProps<T>) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  // The part of the list that scrolls: under the search field, if it has one.
  const scrollRef = useRef<HTMLDivElement>(null)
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
    const list = scrollRef.current
    const row = list?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!open || !list || !row) return
    const offset = row.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop
    list.scrollTop = offset - (list.clientHeight - row.offsetHeight) / 2
  }, [open])

  const returnFocus = useFocusReturn(open)

  function close(refocus: boolean) {
    setOpen(false)
    setQuery('')
    if (refocus) returnFocus(triggerRef.current)
  }

  const { panelRef: listRef, triggerProps: pressProps } = usePressToChoose({
    open,
    onOpen: () => setOpen(true),
    onClose: () => close(false),
  })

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
        {...triggerProps}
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
        {...pressProps}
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
        onClose={() => close(false)}
        placement={align === 'right' ? 'bottom-end' : 'bottom-start'}
        // With a search field the popover holds more than the list, which
        // is then the part under it.
        role={onCreate ? 'dialog' : 'listbox'}
        id={onCreate ? undefined : listId}
        aria-label={ariaLabel}
        onKeyDown={handleListKeyDown}
        className="w-max max-w-[min(20rem,80vw)] min-w-(--popover-anchor-width) overflow-hidden"
      >
        <EasedHeight>
          {/* The height is the popover's, less its border. */}
          <div className="flex max-h-[calc(min(40vh,var(--popover-available-height,40vh))-2px)] flex-col">
            {onCreate && (
              <OptionSearch
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={handleSearchKeyDown}
                // What is typed here may become a new record's name.
                maxLength={MAX_LOOKUP_NAME}
              />
            )}
            <div
              ref={scrollRef}
              role={onCreate ? 'listbox' : undefined}
              id={onCreate ? listId : undefined}
              aria-label={onCreate ? ariaLabel : undefined}
              className="min-h-0 overflow-y-auto p-1"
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
              {onCreate && shown.length === 0 && !canCreate && <NoMatches />}
              {canCreate && (
                <CreateRow
                  name={trimmedQuery}
                  tabIndex={-1}
                  data-create=""
                  onClick={(event) => create(event.detail === 0)}
                />
              )}
            </div>
          </div>
        </EasedHeight>
      </Popover>
    </>
  )
}
