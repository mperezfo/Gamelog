import type { ComponentProps, ReactNode } from 'react'

interface SheetActionProps extends ComponentProps<'button'> {
  icon: ReactNode
  tone?: 'danger'
  /** Why it is disabled, or anything else to know before pressing it. */
  note?: string | null
}

/** A row that does something, in a sheet from below on a phone. */
export function SheetAction({ icon, tone, note, children, ...props }: SheetActionProps) {
  return (
    <button
      type="button"
      {...props}
      className={[
        'flex h-12 w-full items-center gap-3 rounded-control px-3 text-left text-[15px] disabled:opacity-45',
        tone === 'danger' ? 'text-danger' : 'text-ink-muted',
      ].join(' ')}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {note && <span className="text-xs text-ink-faint">{note}</span>}
    </button>
  )
}
