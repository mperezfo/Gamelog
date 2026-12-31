import type { ReactNode } from 'react'

interface SectionProps {
  title: string
  /** A line or two under the title, a link to say more included. */
  description?: ReactNode
  /** Named as its page, whose title a phone's top bar shows already. */
  asPage?: boolean
  /** A button for the whole section, across from its title. */
  action?: ReactNode
  /** Left out for a section that its description says all of. */
  children?: ReactNode
}

/** A titled block of the page. The whole layout is these, stacked. */
export function Section({ title, description, asPage = false, action, children }: SectionProps) {
  return (
    <section className="flex flex-col gap-4">
      <div className={`flex flex-col gap-1 ${asPage ? 'max-sm:contents' : ''}`}>
        <div className="flex items-center justify-between gap-3">
          <h2 className={`text-base font-semibold tracking-tight text-ink ${asPage ? 'max-sm:sr-only' : ''}`}>{title}</h2>
          {action}
        </div>
        {description && <p className="text-[13px] text-ink-muted">{description}</p>}
      </div>
      {children}
    </section>
  )
}
