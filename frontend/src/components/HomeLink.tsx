import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { useSectionLink } from '../hooks/useSectionLink'

interface HomeLinkProps {
  className?: string
  children: ReactNode
  /** Run after a click, like the sidebar's rows (see linkHandlers). */
  onNavigate: (stays: boolean) => void
}

/**
 * The app's name and logo as the way back to the dashboard, the way most
 * apps have it. It behaves like the sidebar's own Dashboard row: asks first
 * when leaving unsaved changes, and takes the dashboard back to its top when
 * already there. It looks like the plain name it wraps, nothing more.
 */
export function HomeLink({ className = '', children, onNavigate }: HomeLinkProps) {
  const { linkHandlers } = useSectionLink()

  return (
    <Link
      to="/"
      aria-label="Dashboard"
      {...linkHandlers('/', onNavigate)}
      className={`flex items-center gap-2 rounded-control ${className}`}
    >
      {children}
    </Link>
  )
}
