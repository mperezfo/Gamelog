import type { ComponentType, KeyboardEvent, RefObject } from 'react'

import { SlidingThumb } from './SlidingThumb'

export interface SegmentedOption<T> {
  value: T
  /** The option's words, or, for an option shown as an icon, its name. */
  label: string
  /** Shown in place of the label: a square button with the label as its name. */
  icon?: ComponentType<{ className?: string }>
  /** On hover. An icon's defaults to its label. */
  tooltip?: string
}

interface SegmentedControlProps<T> {
  options: readonly SegmentedOption<T>[]
  value: T
  onChange: (value: T) => void
  'aria-label'?: string
  /** Placement, and the height, which an icon control needs (`h-8`, `h-9`):
   * its square buttons fill it. */
  className?: string
  /** For tabs that a swipe moves between (see useSwipePager): the thumb,
   * and each option, by its place. */
  thumbRef?: RefObject<HTMLSpanElement | null>
  optionRef?: (index: number) => (element: HTMLElement | null) => void
  /** Spreads the options over the whole width, as the Dashboard's status
   * tabs do on a phone (see LibraryTabs). */
  fill?: boolean
  /** For options that are tabs, each showing a panel: the options are then
   * `${tabsId}-${index}` and their panels `${tabsId}-panel-${index}`, and
   * the arrow keys move between them, as in LibraryTabs. */
  tabsId?: string
}

/**
 * A few mutually exclusive options side by side, the chosen one raised: for
 * a choice whose current answer should read without opening anything (the
 * Games page's view, a sort, a chart's breakdown).
 */
export function SegmentedControl<T>({
  options,
  value,
  onChange,
  'aria-label': ariaLabel,
  className = '',
  thumbRef,
  optionRef,
  fill = false,
  tabsId,
}: SegmentedControlProps<T>) {
  // As tabs, one stop for Tab, and the arrows, Home and End to move.
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const last = options.length - 1
    const current = options.findIndex((option) => option.value === value)
    const next =
      event.key === 'ArrowRight'
        ? (current + 1) % options.length
        : event.key === 'ArrowLeft'
          ? (current - 1 + options.length) % options.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null
    if (next === null) return
    event.preventDefault()
    onChange(options[next].value)
    document.getElementById(`${tabsId}-${next}`)?.focus()
  }

  return (
    <div
      role={tabsId ? 'tablist' : 'group'}
      aria-label={ariaLabel}
      onKeyDown={tabsId ? handleKeyDown : undefined}
      className={`relative flex items-center gap-0.5 rounded-control bg-sunken p-0.5 ${className}`}
    >
      <SlidingThumb selected={value} thumbRef={thumbRef} />
      {options.map((option, index) => {
        const selected = option.value === value
        const Icon = option.icon
        return (
          <button
            key={String(option.value)}
            ref={optionRef?.(index)}
            type="button"
            aria-label={Icon ? option.label : undefined}
            data-tooltip={option.tooltip ?? (Icon ? option.label : undefined)}
            {...(tabsId
              ? {
                  id: `${tabsId}-${index}`,
                  role: 'tab',
                  'aria-selected': selected,
                  'aria-controls': `${tabsId}-panel-${index}`,
                  tabIndex: selected ? 0 : -1,
                }
              : { 'aria-pressed': selected })}
            data-selected={selected}
            data-no-tap
            onClick={() => onChange(option.value)}
            className={[
              'relative rounded-[3px] transition-colors duration-75',
              // As in LibraryTabs: sized to their labels, with what is left
              // shared out, and a pseudo-element that stretches the 32px tab
              // to a 44px touch target.
              fill
                ? 'flex h-8 min-w-0 flex-auto items-center justify-center px-0.5 before:absolute before:inset-x-0 before:-inset-y-1.5'
                : 'h-full shrink-0',
              Icon ? 'flex aspect-square items-center justify-center' : fill ? 'text-xs font-medium' : 'px-2.5 py-1 text-xs font-medium',
              selected ? 'text-ink' : 'text-ink-faint hover:text-ink-muted',
            ].join(' ')}
          >
            {Icon ? <Icon className="size-4" /> : fill ? <span className="truncate">{option.label}</span> : option.label}
          </button>
        )
      })}
    </div>
  )
}
