import type { ReactNode } from 'react'

/** The quiet line a list shows in place of what it has none of, such as an
 * empty Library column or a chart with no games. */
export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-1.5 py-3 text-xs text-ink-faint">{children}</p>
}
