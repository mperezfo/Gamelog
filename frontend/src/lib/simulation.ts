/** Development only: the state and the functions behind `gamelog.date()` and
 * `gamelog.empty()`. A reload turns both off. */

import { info, warn } from './console'

/** Year, zero-based month and day of the month, as Date takes them. */
type Day = [year: number, month: number, date: number]

let day: Day | null = null
let emptied = false
let version = 0
const listeners = new Set<() => void>()

/** Changes when a simulation starts or stops (see SimulationRoot). */
export function simulationVersion(): number {
  return version
}

export function subscribeSimulation(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function notify() {
  version++
  listeners.forEach((listener) => listener())
}

/** The day to use instead of the real one, or null. */
export function simulatedDay(): Day | null {
  return day
}

function parseDay(value: unknown): Day | null {
  const parts = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(value))
  if (!parts) return null
  const [year, month, date] = [Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])]
  // Date turns 30 February into 2 March.
  const real = new Date(year, month, date)
  return real.getMonth() === month && real.getDate() === date ? [year, month, date] : null
}

/** `value` is written "YYYY-MM-DD". Without it, or with `false`, the real day
 * comes back. */
export function simulateDay(value?: string | false) {
  const usage = "gamelog.date('2027-06-01')"
  if (!value) {
    if (day) {
      day = null
      info('Stopped simulating another day')
      notify()
    } else if (value === undefined) {
      info('No other day is being simulated', { hint: `To simulate one: ${usage}` })
    }
    return
  }
  const parsed = parseDay(value)
  if (!parsed) {
    warn('That is not a valid day', { day: value, hint: `Write it like this: ${usage}` })
    return
  }
  day = parsed
  info('Simulating another day', { day: value, hint: 'Run gamelog.date() to turn it off.' })
  notify()
}

/** Whether every page shows an empty library. The real library in memory and its
 * copy on the device stay as they are: the queries only hide it from the pages
 * (see useGames and useLookups). */
export function isLibraryEmptied(): boolean {
  return emptied
}

/** Works as a toggle when called without an argument. */
export function emptyLibrary(on = !emptied) {
  if (on === emptied) return
  emptied = on
  if (on) info('Simulating an empty library', { hint: 'Nothing was deleted. Run gamelog.empty() to turn it off.' })
  else info('Stopped simulating an empty library')
  notify()
}
