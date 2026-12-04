import type { MouseEvent, ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { useSectionLink } from '../hooks/useSectionLink'

interface HomeLinkProps {
  className?: string
  children: ReactNode
  /** Run after the link's own handling, like the sidebar's rows do. */
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void
  onAuxClick?: (event: MouseEvent<HTMLAnchorElement>) => void
}

/**
 * The app's name and logo as the way back to the dashboard, the way most
 * apps have it. It behaves like the sidebar's own Dashboard row: asks first
 * when leaving unsaved changes, and takes the dashboard back to its top when
 * already there. It looks like the plain name it wraps, nothing more.
 */
export function HomeLink({ className = '', children, onClick, onAuxClick }: HomeLinkProps) {
  const { guardLeave, scrollIfCurrent } = useSectionLink()

  return (
    <Link
      to="/"
      aria-label="Dashboard"
      onClick={(event) => {
        guardLeave(event, '/')
        scrollIfCurrent('/')
        onClick?.(event)
      }}
      onAuxClick={onAuxClick}
      className={`flex items-center gap-2 rounded-control ${className}`}
    >
      {children}
    </Link>
  )
}
