/**
 * Whether the server can be reached right now, as the requests the app makes
 * find out: the one thing the read-only offline mode (#38) switches on.
 *
 * "Offline" here means the server, not the device: a phone with a perfectly
 * good connection is offline too when the server it runs on is at home and
 * the phone is not. So it follows the outcome of real requests (see
 * `apiFetch`), with the browser's own online/offline events on top for when
 * the device itself has no network. An answer from the server overrules those:
 * a phone may say it has none when it does, on a VPN say.
 */

import { info, warn } from './console'
import { readStored, store } from './storage'

const SIMULATE_KEY = 'gamelog:simulate-offline'

let serverReachable = true
let deviceOnline = typeof navigator === 'undefined' ? true : navigator.onLine
let simulated = import.meta.env.DEV && readSimulated()
const listeners = new Set<() => void>()

function readSimulated(): boolean {
  return readStored(SIMULATE_KEY, ['1'], '') === '1'
}

function notify() {
  listeners.forEach((listener) => listener())
}

/** Records what the last request found out. Losing the server, and getting
 * it back, is said in the console once, when it happens, rather than for
 * every request while it is gone. */
export function setServerReachable(reachable: boolean) {
  if (reachable === serverReachable && (deviceOnline || !reachable)) return
  serverReachable = reachable
  if (reachable) deviceOnline = true
  if (!reachable) {
    warn(
      'The server cannot be reached',
      import.meta.env.DEV
        ? { mode: 'read-only', hint: './dev backend starts it.' }
        : { mode: 'read-only' },
    )
  } else {
    info('The server can be reached again', { mode: 'read-write' })
  }
  notify()
}

/** Whether the app should behave as offline: read-only, from the copy on the
 * device. */
export function isOffline(): boolean {
  return simulated || !deviceOnline || !serverReachable
}

export function subscribeConnectivity(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    deviceOnline = true
    info('The device is online again')
    notify()
  })
  window.addEventListener('offline', () => {
    deviceOnline = false
    warn('The device is offline', { mode: 'read-only' })
    notify()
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
  if (value) warn('Simulating an unreachable server', { mode: 'read-only' })
  else info('Stopped simulating an unreachable server')
  store(SIMULATE_KEY, value ? '1' : null)
  notify()
}
