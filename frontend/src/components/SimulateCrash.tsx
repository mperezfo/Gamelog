import { useCallback, useState, useSyncExternalStore } from 'react'

import { simulateCrash, simulatedCrashes, subscribeCrashes, type CrashPart } from '../lib/simulatedCrash'
import { Button } from './Button'

/** Development only: does the same as `gamelog.crash()`, for phones, which have
 * no console. */
export function SimulateCrash() {
  return (
    <div className="flex items-center gap-1 text-xs text-ink-muted">
      <span className="mr-1">Simulate a crash:</span>
      <Button variant="ghost" className="h-7 px-2 text-xs" onClick={() => simulateCrash('page')}>
        This page
      </Button>
      <Button variant="ghost" className="h-7 px-2 text-xs" onClick={() => simulateCrash('app')}>
        The whole app
      </Button>
    </div>
  )
}

/** Development only: throws while rendering when a crash of its part is
 * simulated. The probe of the page is inside the ErrorBoundary around the
 * pages. The probe of the app is outside it, so the router catches the error
 * and shows RouteError. */
export function CrashProbe({ part }: { part: CrashPart }) {
  const crashes = useSyncExternalStore(
    useCallback((listener) => subscribeCrashes(part, listener), [part]),
    () => simulatedCrashes(part),
  )
  // Crashes simulated before this probe mounted are ignored, so the other pages
  // open as usual after one crashes.
  const [before] = useState(crashes)
  if (crashes !== before) {
    throw new Error(`A crash of ${part === 'page' ? 'this page' : 'the whole app'}, simulated in development.`)
  }
  return null
}
