import { useEffect } from 'react'

import { info } from '../lib/console'
import { useHealth } from '../queries/useOffline'
import type { User } from '../types/auth'

/** The account the console last greeted, so that each is greeted once per
 * page load, and the next one to sign in on it is greeted too. */
let greeted: string | null = null

/**
 * Follows the console's welcome (see welcome in lib/console.ts) with what
 * only the server knows: the version it runs and who is signed in, with
 * the size of the library. `gameCount` is undefined until the library has
 * loaded; the admin, who owns none, is greeted without it.
 */
export function useConsoleGreeting(user: User, gameCount?: number) {
  const { data: health } = useHealth()

  useEffect(() => {
    if (greeted === user.username || !health) return
    if (!user.is_admin && gameCount === undefined) return
    greeted = user.username

    info(
      'Signed in.',
      user.is_admin
        ? { user: user.username, role: 'admin', version: health.version }
        : { user: user.username, games: gameCount ?? 0, version: health.version },
    )
  }, [user, health, gameCount])
}
