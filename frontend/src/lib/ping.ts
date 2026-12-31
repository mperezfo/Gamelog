/** `gamelog.ping()`: measures the response time of the server, and checks its
 * database and its clock. */

import { RESPONSE_TIMEOUT_MS } from '../api/client'
import type { Health } from '../types/health'
import { isOfflineSimulated } from './connectivity'
import { printRows, warn } from './console'

const REQUESTS = 5

/** Two clocks that differ by less than this are considered in sync. */
const CLOCK_TOLERANCE_MS = 1000

interface Answer {
  status: number
  /** Time until the response started, in milliseconds. */
  duration: number
  /** How far the server's clock is ahead of this device's, in milliseconds. */
  clock: number
  health: Health
}

/** Sends one health check. It does not use the API client, which discards the
 * body of a 503, where the server says that its database is down. `health` is
 * null when the response is not from Gamelog, but from a proxy in front of
 * it. */
async function ask(): Promise<Answer | { status: number; health: null }> {
  const sent = Date.now()
  const started = performance.now()
  const response = await fetch('/api/health', { cache: 'no-store', signal: AbortSignal.timeout(RESPONSE_TIMEOUT_MS) })
  const duration = performance.now() - started
  const { status } = response
  const health = (await response.json().catch(() => null)) as Health | null
  if (!health?.time) return { status, health: null }
  // Assumes the server read its clock halfway through the request.
  return { status, duration, clock: Date.parse(health.time) - (sent + duration / 2), health }
}

export async function ping() {
  if (isOfflineSimulated()) {
    warn('Cannot ping the server while simulating offline mode', { hint: 'Run gamelog.offline() to turn it off.' })
    return
  }

  const answers: Answer[] = []
  for (let i = 0; i < REQUESTS; i++) {
    let answer: Awaited<ReturnType<typeof ask>>
    try {
      answer = await ask()
    } catch (failure) {
      const timedOut = failure instanceof DOMException && failure.name === 'TimeoutError'
      warn('The server did not respond', timedOut ? { timeout: `${RESPONSE_TIMEOUT_MS / 1000}s` } : {})
      return
    }
    if (!answer.health) {
      warn('The response did not come from Gamelog', {
        status: answer.status,
        hint: 'A reverse proxy may be unable to reach it.',
      })
      return
    }
    if (answer.health.database !== 'ok') {
      warn('The server cannot reach its database', { status: answer.status, version: answer.health.version })
      return
    }
    answers.push(answer)
  }

  // Fastest first: it gives the most accurate clock difference.
  answers.sort((a, b) => a.duration - b.duration)
  const [{ clock, health }] = answers
  const ms = (index: number) => Math.round(answers[index].duration)
  const difference = `${(Math.abs(clock) / 1000).toFixed(1)} s ${clock > 0 ? 'ahead of' : 'behind'} this device`
  printRows([
    ['Response time', `${ms(Math.floor(REQUESTS / 2))} ms (median of ${REQUESTS} requests, range ${ms(0)} to ${ms(REQUESTS - 1)} ms)`],
    ['Database', 'OK'],
    ['Clock', Math.abs(clock) < CLOCK_TOLERANCE_MS ? 'In sync with this device' : difference],
    ['Version', health.version],
  ])
}
