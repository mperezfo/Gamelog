import { useEffect, useState } from 'react'

import { today } from '../lib/dates'

/** Today's day key (see `today`), kept current past midnight: for an app
 * left open overnight. Checked every minute rather than timed to midnight,
 * since a sleeping phone or laptop does not wake a timer up on time. */
export function useToday(): string {
  const [key, setKey] = useState(today)

  useEffect(() => {
    const check = () => setKey(today())
    const timer = setInterval(check, 60_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])

  return key
}
