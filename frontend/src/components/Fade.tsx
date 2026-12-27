import { useState, type ReactNode } from 'react'

import { useClosing } from '../hooks/useClosing'

interface FadeProps {
  className?: string
  /** Comes or goes at once this time, as when one takes another's place. */
  instant?: boolean
  /** Nothing, or anything falsy, while there is nothing to show. */
  children: ReactNode
}

/** Something small that comes and goes in its place, such as the × of a
 * search box: it fades in, and out as it last was. There from the start, it
 * is just there. What makes room for itself is a Reveal instead. */
export function Fade({ className = '', instant = false, children }: FadeProps) {
  const show = Boolean(children)
  const [closing, closed] = useClosing(show, instant)
  const [last, setLast] = useState(children)
  if (show && children !== last) setLast(children)
  const [shown, setShown] = useState(show)
  const [fadesIn, setFadesIn] = useState(false)
  if (show !== shown) {
    setShown(show)
    if (show) setFadesIn(!instant)
  }
  if (!show && !closing) return null

  const motion = closing ? 'animate-disappear' : fadesIn ? 'animate-appear' : ''
  return (
    <span inert={closing} onAnimationEnd={closing ? closed : undefined} className={`${motion} ${className}`}>
      {last}
    </span>
  )
}
