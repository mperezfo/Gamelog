import type { ReactNode, Ref } from 'react'

import { Fade } from './Fade'
import { Field } from './Field'
import { SearchIcon, XIcon } from './icons'

interface SearchBoxProps {
  /** What it searches, as its name: "Search games". */
  label: string
  value: string
  onChange: (value: string) => void
  'aria-keyshortcuts'?: string
  /** Controls inside the box, before the clear button, such as Exact match. */
  extra?: ReactNode
  /** The wrapper's placement and width. */
  className?: string
  /** The field's own width. */
  fieldClassName?: string
  /** The wrapper, whose input a shortcut puts the cursor in. */
  ref?: Ref<HTMLDivElement>
}

/** A page's search box: a glass in front, an × to clear it once there is
 * text, and Escape to leave it. */
export function SearchBox({
  label,
  value,
  onChange,
  'aria-keyshortcuts': ariaKeyshortcuts,
  extra,
  className = '',
  fieldClassName = '',
  ref,
}: SearchBoxProps) {
  // Room on the right for what sits there: the × (2.25rem), the extra
  // controls (2.5rem), or both.
  const padding = extra ? (value ? 'pr-[4.5rem]' : 'pr-10') : value ? 'pr-9' : ''

  return (
    <div ref={ref} className={`relative ${className}`}>
      <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-faint" />
      <Field
        label=""
        aria-label={label}
        aria-keyshortcuts={ariaKeyshortcuts}
        autoComplete="off"
        spellCheck={false}
        placeholder={`${label}…`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => event.key === 'Escape' && event.currentTarget.blur()}
        className={`pl-7 ${padding} ${fieldClassName}`}
      />
      <div className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-0.5">
        {extra}
        <Fade>
          {value && (
            <button
              type="button"
              onClick={() => onChange('')}
              aria-label="Clear search"
              className={[
                'relative flex size-5 items-center justify-center rounded-full text-ink-faint transition-colors duration-75 hover:bg-hover hover:text-ink',
                // What answers to a press is larger, up to the extra controls.
                'before:absolute before:-inset-3',
                extra ? 'before:-left-0.5' : '',
              ].join(' ')}
            >
              <XIcon className="size-3.5" />
            </button>
          )}
        </Fade>
      </div>
    </div>
  )
}
