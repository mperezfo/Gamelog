import { createContext, use, useEffect } from 'react'

interface UnsavedChanges {
  /** Whether any form on screen holds changes that have not been saved. */
  dirty: boolean
  /** Marks one more form as holding changes, until the returned function is
   * called: one of the page, or the game panel's, which closing the panel
   * takes off screen by itself. */
  hold: (inPanel: boolean) => () => void
  /** Asks before `leave` runs, which is expected to take the forms holding
   * changes off screen (a navigation to another section, say). */
  requestLeave: (leave: () => void) => void
  /** Runs `leave`, a navigation, without asking: for a form that has asked
   * already, or has nothing left to lose (just saved, say). */
  leaveUnasked: (leave: () => void) => void
  /** Whether a leave is waiting on the user's answer. */
  leaving: boolean
  /** The two answers: drop the changes and go, or stay where they are. */
  discard: () => void
  keep: () => void
}

/**
 * What the forms of the library shell have left unsaved, for the sidebar to
 * ask before leaving the section they are in, and the browser's Back before
 * taking them off screen.
 *
 * The links that leave a section ask here themselves (see Sidebar); only
 * Back, which no link of ours handles, is held back by the router (see
 * UnsavedChangesProvider). The context and its hooks live apart from the
 * provider component for the reason themeContext gives.
 */
export const UnsavedChangesContext = createContext<UnsavedChanges | null>(null)

/** The shell's unsaved changes and the way to leave them behind. */
export function useUnsavedChangesContext(): UnsavedChanges {
  const context = use(UnsavedChangesContext)
  if (!context) {
    throw new Error('useUnsavedChangesContext was called outside UnsavedChangesProvider')
  }
  return context
}

/**
 * Reports a form's unsaved changes: to the shell, which asks before a link in
 * the sidebar or the browser's Back leaves them behind, to the browser, which
 * warns before the tab is closed or reloaded, and to `onDirtyChange`, for a
 * panel or page that asks before closing the form itself. That one hears of
 * them for as long as the form holds them and is on screen. `inPanel` is for
 * the form of the game panel.
 */
export function useUnsavedChanges(dirty: boolean, onDirtyChange?: (dirty: boolean) => void, inPanel = false) {
  const context = use(UnsavedChangesContext)
  const hold = context?.hold

  useEffect(() => {
    if (!dirty || !hold) return
    return hold(inPanel)
  }, [dirty, hold, inPanel])

  useEffect(() => {
    if (!dirty || !onDirtyChange) return
    onDirtyChange(true)
    return () => onDirtyChange(false)
  }, [dirty, onDirtyChange])

  useEffect(() => {
    if (!dirty) return
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault()
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [dirty])
}
