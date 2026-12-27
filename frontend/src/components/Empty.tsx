import type { ReactNode } from 'react'

interface EmptyProps {
  children: ReactNode
  /** What a search came to, which a screen reader then says. */
  search?: boolean
  /** In the middle of the room it has, with some above: for what is most of
   * a page or a dialog. */
  centred?: boolean
}

/** The quiet line in place of the rows of a list or a search: it has none,
 * or they are still on their way. In a short list, such as a menu's or one
 * among others on a page, it starts where the first row would; a list whose
 * rows are inset insets it as well (see NoMatches). */
export function Empty({ children, search = false, centred = false }: EmptyProps) {
  return (
    <p
      role={search ? 'status' : undefined}
      className={`text-[13px] text-ink-faint ${centred ? 'py-10 text-center text-balance' : 'py-2'}`}
    >
      {children}
    </p>
  )
}
