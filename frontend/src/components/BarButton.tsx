import type { ComponentProps } from 'react'

/** An icon in a phone's top bar. */
export function BarButton({ className = '', ...props }: ComponentProps<'button'>) {
  return (
    <button
      type="button"
      {...props}
      className={`relative flex size-10 shrink-0 items-center justify-center rounded-full text-ink ${className}`}
    />
  )
}
