import { useState } from 'react'

import { useMediaQuery } from './useMediaQuery'

/** Keeps a panel on screen while it plays its closing animation: `closing`
 * from the moment it is closed until `closed` is called, as the animation
 * ends. Never with reduced motion, where there is none to wait for, nor when
 * closed with `instant`. */
export function useClosing(open: boolean, instant = false) {
  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const [closing, setClosing] = useState(false)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    setClosing(!open && !reduceMotion && !instant)
  }
  return [closing, () => setClosing(false)] as const
}
