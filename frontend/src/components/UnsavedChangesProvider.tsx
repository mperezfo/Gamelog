import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useBlocker, useLocation, type Location } from 'react-router-dom'

import { UnsavedChangesContext } from '../hooks/unsavedChanges'

/**
 * Keeps count of the forms holding unsaved changes, and of the leave waiting
 * on whether to discard them (see unsavedChanges).
 *
 * A count rather than a flag: a game's own page and the game panel opened
 * over another page each hold a form of their own, and one being saved must
 * not clear the other.
 */
export function UnsavedChangesProvider({ children }: { children: ReactNode }) {
  const [holds, setHolds] = useState({ page: 0, panel: 0 })
  const dirty = holds.page + holds.panel > 0
  const [pending, setPending] = useState<(() => void) | null>(null)
  // A form saved or closed while the question was up leaves nothing to ask
  // about any more, nor to ask about once the next one has changes.
  if (pending !== null && !dirty) setPending(null)

  const hold = useCallback((inPanel: boolean) => {
    const place = inPanel ? 'panel' : 'page'
    setHolds((counts) => ({ ...counts, [place]: counts[place] + 1 }))
    let released = false
    return () => {
      if (released) return
      released = true
      setHolds((counts) => ({ ...counts, [place]: counts[place] - 1 }))
    }
  }, [])

  const requestLeave = useCallback(
    (leave: () => void) => {
      if (!dirty) {
        leave()
        return
      }
      // Wrapped, since a function given to a state setter is called as an
      // updater rather than stored.
      setPending(() => leave)
    },
    [dirty],
  )

  /** Whether going from one address to the other takes changes off screen.
   * Another page takes them all; within the same one, only the game panel
   * goes, with its `?modal=`. */
  function losesChanges(from: Location, to: Location) {
    if (from.pathname !== to.pathname) return dirty
    return from.search !== to.search && holds.panel > 0
  }

  // The browser's Back (or Forward, or a phone's back gesture), which no link
  // of ours can ask before: held back, and asked about the same way. Only
  // those: every other navigation is one of the app's own, which asks first
  // where it has to (the sidebar), or follows a save. A Back that keeps the
  // address only closes something drawn over the form (see useHistoryLayer),
  // which leaves the form where it was, so it goes through. So does one of
  // our own that goes back on purpose, such as closing the game panel (see
  // leaveUnasked).
  const unasked = useRef(false)
  const blocker = useBlocker(({ historyAction, currentLocation, nextLocation }) => {
    if (unasked.current) {
      unasked.current = false
      return false
    }
    return historyAction === 'POP' && losesChanges(currentLocation, nextLocation)
  })

  const leaveUnasked = useCallback((leave: () => void) => {
    unasked.current = true
    leave()
  }, [])
  const location = useLocation()
  const blocked = blocker.state === 'blocked' && losesChanges(location, blocker.location)

  // A Back that was held back for changes there are no more: stay where it
  // was.
  useEffect(() => {
    if (blocker.state === 'blocked' && !blocked) blocker.reset()
  }, [blocker, blocked])

  const discard = useCallback(() => {
    if (blocker.state === 'blocked') blocker.proceed()
    pending?.()
    setPending(null)
  }, [pending, blocker])

  const keep = useCallback(() => {
    if (blocker.state === 'blocked') blocker.reset()
    setPending(null)
  }, [blocker])

  const value = useMemo(
    () => ({
      dirty,
      hold,
      requestLeave,
      leaveUnasked,
      leaving: pending !== null || blocked,
      discard,
      keep,
    }),
    [dirty, hold, requestLeave, leaveUnasked, pending, blocked, discard, keep],
  )

  return <UnsavedChangesContext value={value}>{children}</UnsavedChangesContext>
}
