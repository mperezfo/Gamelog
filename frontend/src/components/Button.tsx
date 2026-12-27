import type { ButtonHTMLAttributes, Ref } from 'react'

import { Dots } from './Dots'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'

/**
 * Flat, small, square-ish. Nothing here has a gradient or a shadow: a button
 * reads as a button because of its weight and its hover, not its decoration.
 */
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-accent text-accent-ink enabled:hover:bg-accent-strong',
  secondary: 'bg-sunken text-ink enabled:hover:bg-hover',
  ghost: 'text-ink-muted enabled:hover:bg-hover enabled:hover:text-ink',
  danger: 'text-danger enabled:hover:bg-danger-soft',
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: Ref<HTMLButtonElement>
  variant?: Variant
  /** Stretches the button, which is how it wants to look on a phone. */
  block?: boolean
  /** Its request is under way: disabled, with moving dots over its label once
   * that has lasted long enough to notice. The label only fades out, which
   * keeps the button's size, and leaves it to be read by a screen reader. */
  pending?: boolean
}

export function Button({
  variant = 'secondary',
  block = false,
  pending = false,
  className = '',
  type = 'button',
  disabled,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      className={[
        'relative inline-flex h-8 items-center justify-center gap-1.5 rounded-control px-3',
        'text-sm font-medium transition-colors duration-75',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
        // Still under the pointer when disabled, so that the not-allowed
        // cursor (index.css) shows, but without the hover. Not faded while
        // pending: a quick request would only make it flicker.
        pending ? 'cursor-progress' : 'disabled:opacity-45',
        VARIANTS[variant],
        block ? 'w-full' : '',
        className,
      ].join(' ')}
      {...props}
    >
      {pending ? (
        <>
          <span className="pending-label inline-flex items-center gap-1.5">{children}</span>
          <span className="pending-dots absolute inset-0 flex items-center justify-center">
            <Dots />
          </span>
        </>
      ) : (
        children
      )}
    </button>
  )
}
