import { useState, type ReactNode } from 'react'

import { useClosing } from '../hooks/useClosing'

interface FadeProps {
  show: boolean
  className?: string
  children: ReactNode
}

/** Something small that comes and goes in its place, such as the × of a
 * search box: it fades in, and out before it leaves. There from the start,
 * it is just there. What makes room for itself is a Reveal instead. */
export function Fade({ show, className = '', children }: FadeProps) {
  const [closing, closed] = useClosing(show)
  const [cameLater, setCameLater] = useState(!show)
  if (!show && !cameLater) setCameLater(true)
  if (!show && !closing) return null

  const motion = closing ? 'animate-disappear' : cameLater ? 'animate-appear' : ''
  return (
    <span inert={closing} onAnimationEnd={closing ? closed : undefined} className={`${motion} ${className}`}>
      {children}
    </span>
  )
}
