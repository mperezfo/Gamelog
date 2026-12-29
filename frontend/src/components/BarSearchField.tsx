import type { ComponentProps, ReactNode, RefObject } from 'react'

import { BarButton } from './BarButton'
import { ChevronLeftIcon, XIcon } from './icons'

interface BarSearchFieldProps extends Omit<ComponentProps<'input'>, 'value' | 'onChange'> {
  ref: RefObject<HTMLInputElement | null>
  label: string
  value: string
  onChange: (text: string) => void
  onBack: () => void
  /** Beside the text, while there is any. */
  extra?: ReactNode
}

/** A search along a phone's top bar: the way back, the text, and what clears
 * it. */
export function BarSearchField({ ref, label, value, onChange, onBack, extra, ...props }: BarSearchFieldProps) {
  return (
    <>
      <BarButton onClick={onBack} aria-label="Back">
        <ChevronLeftIcon className="size-5" />
      </BarButton>
      <input
        ref={ref}
        type="text"
        enterKeyHint="search"
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={`${label}…`}
        aria-label={label}
        className="h-full min-w-0 flex-1 bg-transparent pl-1 text-[17px] text-ink outline-none placeholder:text-ink-faint"
        {...props}
      />
      {value && (
        <>
          {extra}
          <BarButton
            // The field keeps the focus, and the keyboard up.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onChange('')
              ref.current?.focus()
            }}
            aria-label="Clear search"
            className="text-ink-faint!"
          >
            <XIcon className="size-4" />
          </BarButton>
        </>
      )}
    </>
  )
}
