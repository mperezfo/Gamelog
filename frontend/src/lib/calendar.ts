/** Minimal month-grid math for the release calendar. No date library: a
 * month grid is a handful of integer operations, not worth a dependency. */

import { dayKey } from './dates'

interface MonthDay {
  date: Date
  /** yyyy-mm-dd, matched against a game's release_date. */
  key: string
  inMonth: boolean
  isToday: boolean
}

export const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** Every cell of a 6-week grid covering `month`, Monday-first, with
 * `todayKey` (see `today`) marked. */
export function monthGrid(month: Date, todayKey: string): MonthDay[] {
  const year = month.getFullYear()
  const monthIndex = month.getMonth()

  const firstOfMonth = new Date(year, monthIndex, 1)
  // getDay() is Sunday-first; shift so Monday is 0.
  const leadingDays = (firstOfMonth.getDay() + 6) % 7

  const start = new Date(year, monthIndex, 1 - leadingDays)

  return Array.from({ length: 42 }, (_, i) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
    return {
      date,
      key: dayKey(date),
      inMonth: date.getMonth() === monthIndex,
      isToday: dayKey(date) === todayKey,
    }
  })
}

/** "May 2024". In English whatever the browser's locale, like every other
 * date the app writes out (see lib/format.ts). */
export function monthLabel(month: Date): string {
  return month.toLocaleDateString('en', { month: 'long', year: 'numeric' })
}

/** Full month names in English, January first. */
export function monthNames(): string[] {
  return Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString('en', { month: 'long' }))
}
