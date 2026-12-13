import type { ScheduledBackups, StoredBackup } from '../types/backup'
import { dayKey } from './calendar'

/**
 * Development only: what the scheduled backups look like in each state they
 * can be in, without setting the server up for each (see
 * SimulateScheduledBackups). Kept per browser, like the offline one.
 */
export type SimulatedBackups = '' | 'year' | 'overdue' | 'off' | 'first' | 'none-overdue'

export const SIMULATED_BACKUPS: { value: SimulatedBackups; label: string }[] = [
  { value: '', label: 'As they are' },
  { value: 'year', label: 'A year of backups' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'first', label: 'First on its way' },
  { value: 'none-overdue', label: 'None, overdue' },
  { value: 'off', label: 'Off' },
]

const KEY = 'gamelog:simulate-backups'
const listeners = new Set<() => void>()
let simulated: SimulatedBackups = import.meta.env.DEV ? read() : ''

function read(): SimulatedBackups {
  try {
    const value = localStorage.getItem(KEY) ?? ''
    return SIMULATED_BACKUPS.some((option) => option.value === value) ? (value as SimulatedBackups) : ''
  } catch {
    return ''
  }
}

export function getSimulatedBackups(): SimulatedBackups {
  return simulated
}

export function setSimulatedBackups(value: SimulatedBackups) {
  simulated = value
  try {
    if (value) localStorage.setItem(KEY, value)
    else localStorage.removeItem(KEY)
  } catch {
    // Kept for this page only.
  }
  listeners.forEach((listener) => listener())
}

export function subscribeSimulatedBackups(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const RETENTION = { daily: 7, weekly: 4, monthly: 12 }

/** What a year of backups up to `newest` leaves kept, the same way the
 * server's pruning does: the newest of each of the last days, weeks and
 * months. A library that grew over the year. */
function year(newest: Date): StoredBackup[] {
  const days = Array.from({ length: 400 }, (_, i) => new Date(newest.getFullYear(), newest.getMonth(), newest.getDate() - i))
  const kept = new Set<string>()
  const keep = (count: number, period: (day: Date) => string) => {
    const seen = new Set<string>()
    for (const day of days) {
      if (seen.size === count) return
      const key = period(day)
      if (seen.has(key)) continue
      seen.add(key)
      kept.add(dayKey(day))
    }
  }
  keep(RETENTION.daily, dayKey)
  keep(RETENTION.weekly, (day) => {
    const monday = new Date(day.getFullYear(), day.getMonth(), day.getDate() - ((day.getDay() + 6) % 7))
    return dayKey(monday)
  })
  keep(RETENTION.monthly, (day) => `${day.getFullYear()}-${day.getMonth()}`)

  return days
    .filter((day) => kept.has(dayKey(day)))
    .map((day, i) => {
      const age = Math.round((newest.getTime() - day.getTime()) / 86_400_000)
      return {
        date: dayKey(day),
        size: Math.round((126 - age * 0.15 - (i % 3) * 0.4) * 1024 * 1024),
        taken_at: new Date(day.getFullYear(), day.getMonth(), day.getDate(), 4, 12).toISOString(),
        games: 428 - Math.round(age * 0.6),
      }
    })
}

/** The answer the server would give in the state simulated, from the one
 * it gave. */
export function simulateBackups(real: ScheduledBackups, state: SimulatedBackups): ScheduledBackups {
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const on = { enabled: true, retention: RETENTION }
  switch (state) {
    case '':
      return real
    case 'year':
      return { ...on, overdue: false, backups: year(today) }
    case 'overdue':
      return { ...on, overdue: true, backups: year(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 3)) }
    case 'first':
      return { ...on, overdue: false, backups: [] }
    case 'none-overdue':
      return { ...on, overdue: true, backups: [] }
    case 'off':
      return { enabled: false, retention: { daily: 0, weekly: 0, monthly: 0 }, overdue: false, backups: [] }
  }
}
