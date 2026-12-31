import { ApiError, UnreachableError } from '../api/client'
import { error } from './console'

/** An error in the app itself, for `gamelog.report()`. */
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

/** Oldest first. They are only kept in memory, so a reload clears them. */
export function recentErrors(): readonly ErrorRecord[] {
  return records
}

/**
 * Logs an error thrown while React was rendering, instead of the message that
 * React logs by default (see createRoot in main.tsx). It writes one line,
 * followed by the error with its message and its stack trace. The page shows
 * CrashScreen for the same error: this log is for whoever opens the console.
 */
export function reportRenderError(failure: unknown) {
  recordError(failure)
  error('The page could not be drawn', { page: window.location.pathname }, failure)
}

/** Logs unhandled promise rejections, instead of the browser's own message. A
 * failed request is not logged again: the API client has already logged it.
 *
 * Any other uncaught error, such as one in a click handler, is only recorded
 * for the report, because the browser already logs it clearly. An event
 * without an error is ignored: it is not a failure of the app. For example,
 * the browser sends one when a ResizeObserver has to wait for the next
 * frame. */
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
