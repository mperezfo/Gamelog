import { useId, type HTMLAttributes } from 'react'

import { Dropdown, type DropdownOption } from './Dropdown'

interface SelectProps<T extends string> {
  label: string
  value: T
  onChange: (value: T) => void
  options: DropdownOption<T>[]
  /** Sizing and layout classes, landing on the wrapper so a caller's
   * `w-auto` sizes the whole control. */
  className?: string
  align?: 'left' | 'right'
  /** See Dropdown. */
  onCreate?: (name: string) => void
  /** See Dropdown. */
  triggerProps?: HTMLAttributes<HTMLButtonElement> & { ref?: (node: HTMLButtonElement | null) => void }
}

/** A labelled dropdown, styled to match Field. See Dropdown for why this is
 * not a native `<select>`. */
export function Select<T extends string>({
  label,
  value,
  onChange,
  options,
  className = '',
  align,
  onCreate,
  triggerProps,
}: SelectProps<T>) {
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
          align={align}
          onCreate={onCreate}
          title={label}
          triggerProps={triggerProps}
          ref={triggerProps?.ref}
          className="h-9 w-full rounded-control bg-field shadow-field px-2.5 text-sm text-ink transition-colors duration-75"
        />
      </div>
    </div>
  )
}
