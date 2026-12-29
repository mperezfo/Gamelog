import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

/** Goes back over the history entry being shown, and only over that one: the
 * browser takes a moment to, in which a second tap on what is closing would
 * go back over the entry before it too, and leave the page. */
export function useStepBack() {
  const { key } = useLocation()
  const navigate = useNavigate()
  const leaving = useRef<string | null>(null)
  useEffect(() => {
    leaving.current = null
  }, [key])
  return () => {
    if (leaving.current === key) return
    leaving.current = key
    navigate(-1)
  }
}
