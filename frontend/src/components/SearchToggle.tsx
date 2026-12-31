import type { ComponentProps } from 'react'

/** A small button inside a search field that changes what is found, blue
 * while it is on: the search box's "Aa", say. */
export function SearchToggle({ on, ...props }: { on: boolean } & Omit<ComponentProps<'button'>, 'type' | 'className'>) {
  return (
    <button
      type="button"
      {...props}
      className={[
        'relative flex h-5 items-center justify-center rounded-[4px] px-1 text-[10px] font-semibold transition-colors duration-75',
        // As easy to press as the icons beside it.
        'max-sm:text-xs max-sm:before:absolute max-sm:before:-inset-2.5',
        on ? 'bg-accent-soft text-accent' : 'text-ink-faint hover:bg-hover hover:text-ink-muted',
      ].join(' ')}
    />
  )
}
