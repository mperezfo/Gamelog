import { useSyncExternalStore } from 'react'

/** A short notice at the bottom of the screen, with at most one thing to do
 * about it: "Deleted Celeste · Undo". */
export interface Notice {
  /** Tells one notice from the next, so that a new one starts its own time
   * even with the same words. */
  id: number
  message: string
  /** Whether it says that something went wrong, which should not be missed. */
  failed?: boolean
  /** The one thing to do about it, such as undoing what it reports. */
  action?: { label: string; run: () => Promise<unknown> }
}

let current: Notice | null = null
let nextId = 1
const listeners = new Set<() => void>()

function set(notice: Notice | null) {
  current = notice
  listeners.forEach((listener) => listener())
}

/** Shows a notice in place of whichever is showing. */
export function showNotice(message: string, action?: Notice['action']) {
  set({ id: nextId++, message, action })
}

/** Shows what went wrong, in place of whichever notice is showing. */
export function showFailure(message: string) {
  set({ id: nextId++, message, failed: true })
}

/** Puts a notice away, if it is still the one showing. */
export function dismissNotice(id: number) {
  if (current?.id === id) set(null)
}

/** Puts away whichever notice is showing: signed out, it is about an account
 * that is gone. */
export function clearNotice() {
  set(null)
}

export function useNotice(): Notice | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => current,
  )
}
