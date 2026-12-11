import { useState, useSyncExternalStore } from 'react'

import { Button } from './Button'

/** Whether the whole app has been told to fail (see CrashProbe). */
let appCrashed = false
const listeners = new Set<() => void>()

/** Development only: makes the current page, or the whole app, fail while
 * being drawn, to see the screen that stands in for it (see CrashScreen). A
 * reload brings it back. */
export function SimulateCrash() {
  const [pageCrashed, setPageCrashed] = useState(false)
  if (pageCrashed) throw new Error('A crash of this page, simulated from the Account page.')

  return (
    <div className="flex items-center gap-1 text-xs text-ink-muted">
      <span className="mr-1">Simulate a crash:</span>
      <Button variant="ghost" className="h-7 px-2 text-xs" onClick={() => setPageCrashed(true)}>
        This page
      </Button>
      <Button
        variant="ghost"
        className="h-7 px-2 text-xs"
        onClick={() => {
          appCrashed = true
          for (const listener of listeners) listener()
        }}
      >
        The whole app
      </Button>
    </div>
  )
}

/** Development only: fails as soon as SimulateCrash asks for the whole app
 * to. Drawn beside the pages rather than in them, so that what catches it is
 * the router, as for a failure of the sidebar or a game's panel. */
export function CrashProbe() {
  const crashed = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => appCrashed,
  )
  if (crashed) throw new Error('A crash of the whole app, simulated from the Account page.')
  return null
}
