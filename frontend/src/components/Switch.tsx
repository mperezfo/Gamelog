import type { ReactNode } from 'react'

interface SwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  children: ReactNode
  /** Names the setting for assistive technology when the text beside the
   * switch only says its state ("On"), the heading above naming it. */
  'aria-label'?: string
}

/**
 * An on/off setting, drawn in the app's own flat, square-ish style instead of
 * the browser's checkbox. The label is part of the button, so the whole line
 * toggles it, which is easier to hit on a phone.
 */
export function Switch({ checked, onChange, disabled = false, children, 'aria-label': ariaLabel }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      // The pseudo-element stretches it to a 44px touch target, and w-fit
      // keeps a column (Account's Preferences) from stretching it across.
      className="group relative inline-flex w-fit items-center gap-2 rounded-control text-xs text-ink-muted transition-colors duration-75 select-none before:absolute before:inset-x-0 before:-inset-y-[14px] hover:text-ink focus-visible:outline-none disabled:opacity-45"
    >
      <span
        aria-hidden="true"
        className={[
          'flex h-4 w-7 shrink-0 items-center rounded-control p-0.5 transition-colors duration-75',
          'group-focus-visible:ring-2 group-focus-visible:ring-accent/40',
          checked ? 'bg-accent' : 'bg-sunken ring-1 ring-line-strong ring-inset',
        ].join(' ')}
      >
        <span
          className={[
            'size-3 rounded-[2px] transition-transform duration-100',
            checked ? 'translate-x-3 bg-accent-ink' : 'bg-ink-faint',
          ].join(' ')}
        />
      </span>
      {children}
    </button>
  )
}
