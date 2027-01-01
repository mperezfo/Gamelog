/**
 * Whether the server can be reached right now, as the requests the app makes
 * find out: the one thing the read-only offline mode (#38) switches on.
 *
 * "Offline" here means the server, not the device: a phone with a perfectly
 * good connection is offline too when the server it runs on is at home and
 * the phone is not. So it follows the outcome of real requests (see
 * `apiFetch`).
 *
 * One failed request is not enough, because a phone often loses the connection
 * for a moment, and a slow answer is still an answer. When a request fails, the
 * app checks the server again (see useReconnect), and is offline if:
 *
 * - Requests keep failing for CONFIRM_MS.
 * - A request gets no answer at all in RESPONSE_TIMEOUT_MS (see client.ts), and
 *   no other request does either.
 */

import { info, warn } from './console'
import { readStored, store } from './storage'

const SIMULATE_KEY = 'gamelog:simulate-offline'

/** How long requests have to keep failing before the app goes offline. It is
 * slightly less than the 5 seconds for which a query is retried (see App), so
 * that the last attempt counts. */
const CONFIRM_MS = 4_900

let serverReachable = true
/** When requests started to fail, or the device said that it was offline. If the
 * page was shown again after that, it is when that happened. Null while the
 * server answers. This and the two below are performance.now() timestamps. */
let failingSince: number | null = null
let answeredAt = 0
/** When the page was last shown again. A phone suspends the page while it is
 * hidden, so a request sent before then can time out without the server having
 * had the full time to answer. */
let shownAt = 0
let simulated = import.meta.env.DEV && readSimulated()
const listeners = new Set<() => void>()

function readSimulated(): boolean {
  return readStored(SIMULATE_KEY, ['1'], '') === '1'
}

function notify() {
  listeners.forEach((listener) => listener())
}

/** Records that the server answered. Losing the server, and getting it back, is
 * said in the console once, when it happens, rather than for every request
 * while it is gone. */
export function serverAnswered() {
  answeredAt = performance.now()
  if (failingSince === null) return
  failingSince = null
  if (!serverReachable) info('The server can be reached again', { mode: 'read-write' })
  serverReachable = true
  notify()
}

/** Records that a request sent at `started` got no answer. */
export function requestFailed(started: number, timedOut: boolean) {
  if (!serverReachable) return
  // The server has answered since, so it can be reached. This request may have
  // been left waiting on a network the phone is no longer on.
  if (started < answeredAt) return
  const now = performance.now()
  failingSince ??= now
  if (timedOut ? started > shownAt : now - failingSince >= CONFIRM_MS) {
    serverReachable = false
    warn(
      'The server cannot be reached',
      import.meta.env.DEV
        ? { mode: 'read-only', hint: './dev backend starts it.' }
        : { mode: 'read-only' },
    )
  }
  notify()
}

/** Whether the app should behave as offline: read-only, from the copy on the
 * device. */
export function isOffline(): boolean {
  return simulated || !serverReachable
}

/** Whether the last requests failed, or the device has just said that it is
 * offline. The app may not be offline yet: it may still be checking. */
export function isServerFailing(): boolean {
  return simulated || failingSince !== null
}

export function subscribeConnectivity(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => info('The device is online again'))
  // The device can be wrong about being offline, on a VPN for example, so this
  // only makes the app check the server.
  window.addEventListener('offline', () => {
    warn('The device is offline')
    failingSince ??= performance.now()
    notify()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return
    shownAt = performance.now()
    if (failingSince !== null) failingSince = shownAt
  })
}

/** Development only: whether every request fails as if the server were
 * gone, to try the offline mode without stopping the backend. It survives a
 * reload, so restoring from the device copy can be tried as well. */
export function isOfflineSimulated(): boolean {
  return simulated
}

export function setOfflineSimulated(value: boolean) {
  if (!import.meta.env.DEV || value === simulated) return
  simulated = value
  if (value) info('Simulating offline mode', { mode: 'read-only' })
  else info('Stopped simulating offline mode')
  store(SIMULATE_KEY, value ? '1' : null)
  notify()
}
