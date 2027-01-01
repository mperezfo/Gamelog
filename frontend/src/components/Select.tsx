import { useId, type HTMLAttributes } from 'react'

import type { NotLoaded } from '../lib/notLoaded'
import { Dropdown, type DropdownOption, type SecondChoice } from './Dropdown'

interface SelectProps<T extends string, S extends string> {
  label: string
  value: T
  onChange: (value: T) => void
  options: DropdownOption<T>[]
  /** See Dropdown. */
  second?: SecondChoice<S>
  /** Sizing and layout classes, landing on the wrapper so a caller's
   * `w-auto` sizes the whole control. */
  className?: string
  align?: 'left' | 'right'
  /** See Dropdown. */
  onCreate?: (name: string) => void
  /** See Dropdown. */
  notLoaded?: NotLoaded
  /** See Dropdown. */
  triggerProps?: HTMLAttributes<HTMLButtonElement> & { ref?: (node: HTMLButtonElement | null) => void }
}

/** A labelled dropdown, styled to match Field. See Dropdown for why this is
 * not a native `<select>`. */
export function Select<T extends string, S extends string = T>({
  label,
  value,
  onChange,
  options,
  second,
  className = '',
  align,
  onCreate,
  notLoaded,
  triggerProps,
}: SelectProps<T, S>) {
  const id = useId()

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium text-ink-muted">
        {label}
      </label>
      <div className={['h-9 w-full', className].join(' ')}>
        <Dropdown
          id={id}
          value={value}
          onChange={onChange}
          options={options}
          second={second}
          align={align}
          onCreate={onCreate}
          notLoaded={notLoaded}
          title={label}
          triggerProps={triggerProps}
          ref={triggerProps?.ref}
          className="h-9 w-full rounded-control bg-field shadow-field px-2.5 text-sm text-ink transition-colors duration-75"
        />
      </div>
    </div>
  )
}
