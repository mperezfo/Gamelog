import { useId, useLayoutEffect, useRef, useState, type HTMLAttributes, type KeyboardEvent, type ReactNode, type Ref } from 'react'

import { useFocusReturn } from '../hooks/useFocusReturn'
import { usePressToChoose } from '../hooks/usePressToChoose'
import { foldCase } from '../lib/fuzzy'
import type { NotLoaded } from '../lib/notLoaded'
import { handleOptionKeys } from '../lib/optionKeys'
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

/** Another value chosen from the same list, after a line and under a title of
 * its own: the same setting for somewhere else. */
export interface SecondChoice<T extends string> {
  title: string
  value: T
  onChange: (value: T) => void
  options: DropdownOption<T>[]
}

interface DropdownProps<T extends string, S extends string> {
  id?: string
  value: T
  onChange: (value: T) => void
  options: DropdownOption<T>[]
  /** The trigger does not show it, and the search field leaves it alone. */
  second?: SecondChoice<S>
  /** Shown, dimmed, while `value` matches none of the options. */
  placeholder?: string
  'aria-label'?: string
  /** What the list is about, over it on a phone (see Popover). */
  title?: string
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
  /** Why some of the options are not there yet, if so: until they are,
   * nothing is offered as new. */
  notLoaded?: NotLoaded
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
export function Dropdown<T extends string, S extends string = T>({
  id,
  value,
  onChange,
  options,
  second,
  placeholder = '',
  'aria-label': ariaLabel,
  title = ariaLabel,
  disabled,
  className = '',
  align = 'left',
  chevron = true,
  onCreate,
  notLoaded,
  triggerProps,
  ref,
}: DropdownProps<T, S>) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  // The part of the list that scrolls: under the search field, if it has one.
  const scrollRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const secondTitleId = useId()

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
    Boolean(onCreate) && !notLoaded && trimmedQuery !== '' && !options.some((option) => foldCase(option.label) === foldedQuery)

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

  function create(refocus: boolean) {
    onCreate?.(trimmedQuery)
    close(refocus)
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

  /** The rows of a choice. `focused` is the one the list opens on. */
  function rows<V extends string>(choice: Omit<SecondChoice<V>, 'title'>, focused?: V) {
    return choice.options.map((option) => (
      <OptionRow
        key={option.value}
        role="option"
        aria-selected={option.value === choice.value}
        // Out of the Tab order: the arrow keys move through the list, and Tab
        // leaves it (see Popover).
        tabIndex={-1}
        data-autofocus={option.value === focused ? '' : undefined}
        label={option.label}
        marker={option.marker}
        active={option.value === choice.value}
        onClick={(event) => {
          if (option.value !== choice.value) choice.onChange(option.value)
          // A keyboard "click" has no pointer position, which is how a pick by
          // Enter or Space is told from a tap.
          close(event.detail === 0)
        }}
      />
    ))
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
        title={title}
        onKeyDown={handleOptionKeys}
        className="w-max max-w-[min(20rem,80vw)] min-w-(--popover-anchor-width) overflow-hidden"
      >
        <EasedHeight>
          {/* The height is the popover's, less its border. */}
          <div className="flex max-h-[calc(min(40vh,var(--popover-available-height,40vh))-2px)] flex-col in-data-sheet:max-h-sheet-list">
            {onCreate && (
              <OptionSearch
                value={query}
                onChange={(event) => setQuery(event.target.value)}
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
              {rows({ value, onChange, options: shown }, onCreate ? undefined : initial)}
              {onCreate && !canCreate && (notLoaded || shown.length === 0) && <NoMatches notLoaded={notLoaded} />}
              {canCreate && (
                <CreateRow
                  name={trimmedQuery}
                  tabIndex={-1}
                  onClick={(event) => create(event.detail === 0)}
                />
              )}
              {second && (
                <div role="group" aria-labelledby={secondTitleId}>
                  <p
                    id={secondTitleId}
                    className="-mx-1 mt-1 border-t border-line px-3 pt-2 pb-1 text-xs font-medium text-ink-faint in-data-sheet:px-4 in-data-sheet:pt-3"
                  >
                    {second.title}
                  </p>
                  {rows(second)}
                </div>
              )}
            </div>
          </div>
        </EasedHeight>
      </Popover>
    </>
  )
}
