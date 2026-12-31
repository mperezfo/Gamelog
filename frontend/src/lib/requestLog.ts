/**
 * The last requests to the API, for `gamelog.requests()` and
 * `gamelog.report()`: whoever opens the console after something went wrong
 * finds what was asked for before. In memory, so a reload starts over.
 */

export interface RequestRecord {
  /** When it was sent. */
  at: number
  method: string
  /** Without `/api`, as the API client takes it. */
  path: string
  /** The status of the answer, or why there was none. */
  status: number | 'no answer' | 'timed out'
  /** How long the server took to start answering, in milliseconds. */
  duration: number
  /** For a failure of the server, what finds its cause in the server's log. */
  code?: string
}

const KEPT = 100
const records: RequestRecord[] = []

export function recordRequest(record: RequestRecord) {
  // Asked for every few seconds (see useHealth): only the last of those that
  // say the same stays, or they would push out everything else.
  const last = records.at(-1)
  if (record.path === '/health' && last?.path === record.path && last.status === record.status) records.pop()
  records.push(record)
  if (records.length > KEPT) records.shift()
}

/** The oldest first. */
export function recentRequests(): readonly RequestRecord[] {
  return records
}
