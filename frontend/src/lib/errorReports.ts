import { ApiError, errorMessage, UnreachableError } from '../api/client'
import { error } from './console'

/**
 * What React is told to do with an error thrown while drawing (see
 * createRoot in main.tsx), in place of its own report: one line saying
 * what failed, with the error to unfold, and the components it was thrown
 * in folded away under it. A page that fails shows CrashScreen; this is
 * the same failure, for whoever opens the console.
 */
export function reportRenderError(failure: unknown, info: { componentStack?: string }) {
  error(`The page could not be drawn: ${errorMessage(failure)}`, failure)
  if (!info.componentStack) return
  console.groupCollapsed('Component stack')
  console.log(info.componentStack.trim())
  console.groupEnd()
}

/** Reports a promise that failed with nothing to catch it, in place of the
 * browser's own report. A failed request has been reported already, by the
 * API client, and is not said twice. */
export function installErrorReports() {
  window.addEventListener('unhandledrejection', (event) => {
    event.preventDefault()
    if (event.reason instanceof ApiError || event.reason instanceof UnreachableError) return
    error(`Something failed in the background: ${errorMessage(event.reason)}`, event.reason)
  })
}
