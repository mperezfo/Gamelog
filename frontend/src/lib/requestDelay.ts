/** Development only: `gamelog.delay()`, which makes every request wait before
 * it is sent, to see the loading states. The delay is kept in
 * `sessionStorage`: it stays on after a reload, but only in this tab. */

import { info, warn } from './console'

const KEY = 'gamelog:request-delay'
const DEFAULT_MS = 2_000

/** In milliseconds. 0 when it is off. */
let delay = import.meta.env.DEV ? readStoredDelay() : 0

function readStoredDelay(): number {
  try {
    return Number(sessionStorage.getItem(KEY)) || 0
  } catch {
    // Storage is blocked.
    return 0
  }
}

/** `true` stands for the default delay. Without an argument, it works as a
 * toggle. */
export function setRequestDelay(ms: number | boolean = delay === 0) {
  const wasOn = delay > 0
  delay = ms === true ? DEFAULT_MS : Math.max(0, Number(ms) || 0)
  try {
    if (delay > 0) sessionStorage.setItem(KEY, String(delay))
    else sessionStorage.removeItem(KEY)
  } catch {
    // Storage is blocked, so a reload turns the delay off.
  }
  if (delay > 0) info(...message())
  else if (wasOn) info('Stopped delaying requests')
}

function message() {
  return ['Delaying every request', { by: `${delay}ms`, hint: 'Run gamelog.delay(0) to turn it off.' }] as const
}

/** Logs the delay on startup if it is still on. This is a warning because the
 * delay is easy to forget after a reload. */
export function logRequestDelay() {
  if (delay > 0) warn(...message())
}

export async function waitRequestDelay() {
  if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
}
