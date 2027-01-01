/** Development only: crashes simulated by `gamelog.crash()` and by the buttons
 * in Account → About, to see the screen that replaces what failed (see
 * CrashScreen). */

export type CrashPart = 'page' | 'app'

const crashes = { page: 0, app: 0 }
const listeners = { page: new Set<() => void>(), app: new Set<() => void>() }

/** Before signing in there is only one screen, without pages in it, so 'page'
 * crashes the whole app, just like 'app'. */
export function simulateCrash(part: CrashPart = 'page') {
  const crashed = part === 'page' && listeners.page.size > 0 ? 'page' : 'app'
  crashes[crashed]++
  listeners[crashed].forEach((listener) => listener())
}

/** How many crashes of that part have been simulated since the app loaded. */
export function simulatedCrashes(part: CrashPart): number {
  return crashes[part]
}

export function subscribeCrashes(part: CrashPart, listener: () => void) {
  listeners[part].add(listener)
  return () => {
    listeners[part].delete(listener)
  }
}
