import { ApiError, UnreachableError } from '../api/client'
import { error } from './console'

/** Something that failed in the app itself, for `gamelog.report()`. */
interface ErrorRecord {
  at: number
  failure: unknown
}

const KEPT = 10
const records: ErrorRecord[] = []

function recordError(failure: unknown) {
  records.push({ at: Date.now(), failure })
  if (records.length > KEPT) records.shift()
}

/** The oldest first. In memory, so a reload starts over. */
export function recentErrors(): readonly ErrorRecord[] {
  return records
}

/**
 * What React is told to do with an error thrown while drawing (see
 * createRoot in main.tsx), in place of its own report: one line, with the
 * error under it, which shows its own message and where it was thrown. A
 * page that fails shows CrashScreen; this is the same failure, for whoever
 * opens the console.
 */
export function reportRenderError(failure: unknown) {
  recordError(failure)
  error('The page could not be drawn', { page: window.location.pathname }, failure)
}

/** Reports a promise that failed with nothing to catch it, in place of the
 * browser's own report. A failed request has been reported already, by the
 * API client, and is not said twice.
 *
 * Any other error, such as one in a click, is only kept: the browser says it
 * well enough. What comes with no error is not a failure of the app, such as
 * the notice that a ResizeObserver has to wait for the next frame. */
export function installErrorReports() {
  window.addEventListener('error', (event) => {
    if (event.error) recordError(event.error)
  })
  window.addEventListener('unhandledrejection', (event) => {
    event.preventDefault()
    if (event.reason instanceof ApiError || event.reason instanceof UnreachableError) return
    recordError(event.reason)
    error('Something failed in the background', {}, event.reason)
  })
}
