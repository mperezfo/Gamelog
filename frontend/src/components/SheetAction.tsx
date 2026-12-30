import type { ReactNode } from 'react'

interface SheetActionProps {
  icon: ReactNode
  tone?: 'danger'
  /** Why it is disabled, or anything else to know before pressing it. */
  note?: string | null
  /** The page it opens in a new tab, for one that is a link. */
  href?: string
  disabled?: boolean
  onClick?: () => void
  children: ReactNode
}

/** A row that does something, in a sheet from below on a phone. */
export function SheetAction({ icon, tone, note, href, disabled, onClick, children }: SheetActionProps) {
  const className = [
    'flex h-12 w-full items-center gap-3 rounded-control px-3 text-left text-[15px] disabled:opacity-45',
    tone === 'danger' ? 'text-danger' : 'text-ink-muted',
  ].join(' ')
  const content = (
    <>
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {note && <span className="text-xs text-ink-faint">{note}</span>}
    </>
  )

  if (href) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" onClick={onClick} className={className}>
        {content}
      </a>
    )
  }
  return (
    <button type="button" disabled={disabled} onClick={onClick} className={className}>
      {content}
    </button>
  )
}
