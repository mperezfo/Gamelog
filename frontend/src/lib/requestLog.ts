/**
 * The latest requests to the API, for `gamelog.requests()` and
 * `gamelog.report()`. The app always records them, so that the ones sent
 * before the console was opened are there too. They are only kept in memory,
 * so a reload clears them.
 *
 * While `gamelog.verbose()` is on, each request is also logged, except the
 * health checks with the same status as the previous one.
 */

import { info } from './console'

export interface RequestRecord {
  /** When it was sent. */
  at: number
  method: string
  /** Without `/api`, as it is passed to the API client. */
  path: string
  /** The status of the response, or the reason why there was none. */
  status: number | 'no response' | 'timed out'
  /** How long the response took to start, in milliseconds. */
  duration: number
  /** For a server error, the code that identifies its cause in the server's log. */
  code?: string
}

const KEPT = 100
const records: RequestRecord[] = []

let verbose = false
/** The status of the last health check. */
let health: RequestRecord['status'] | undefined

/** Without `on`, it works as a toggle. */
export function setVerbose(on = !verbose) {
  if (on) info('Logging every request')
  else if (verbose) info('Stopped logging every request')
  verbose = on
}

export function recordRequest(record: RequestRecord) {
  logIfVerbose(record)
  // The app checks the health of the server every few seconds (see useHealth).
  // Of several checks in a row with the same status, only the last one is kept.
  // Otherwise, they would push out all the other requests.
  const last = records.at(-1)
  if (record.path === '/health' && last?.path === record.path && last.status === record.status) records.pop()
  records.push(record)
  if (records.length > KEPT) records.shift()
}

/** The app checks the health of the server regularly (see useHealth), so a
 * check is only logged when its status differs from that of the previous one. */
function logIfVerbose({ method, path, status, duration }: RequestRecord) {
  if (path === '/health') {
    const changed = status !== health
    health = status
    if (!changed) return
  }
  if (verbose) info('Sent a request', { request: `${method} /api${path}`, status, duration: `${duration}ms` })
}

/** Oldest first. */
export function recentRequests(): readonly RequestRecord[] {
  return records
}
