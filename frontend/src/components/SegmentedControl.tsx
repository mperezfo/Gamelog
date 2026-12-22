import type { ComponentType, RefObject } from 'react'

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
}: SegmentedControlProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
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
            aria-pressed={selected}
            data-selected={selected}
            data-no-tap
            onClick={() => onChange(option.value)}
            className={[
              'relative h-full shrink-0 rounded-[3px] transition-colors duration-75',
              Icon ? 'flex aspect-square items-center justify-center' : 'px-2.5 py-1 text-xs font-medium',
              selected ? 'text-ink' : 'text-ink-faint hover:text-ink-muted',
            ].join(' ')}
          >
            {Icon ? <Icon className="size-4" /> : option.label}
          </button>
        )
      })}
    </div>
  )
}
