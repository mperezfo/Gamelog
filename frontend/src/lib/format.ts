/** Shared formatting for the values that show up across every game view. */

import type { DateFormat } from '../types/auth'
import { dayKey, pad2 } from './dates'

/** The day of an instant (a timestamp, such as when an account was added) in
 * the browser's time zone, written in the account's date format. */
export function formatDayOf(instant: string, format: DateFormat): string {
  return formatDate(dayKey(new Date(instant)), format)
}

// In English whatever the browser's language, as the rest of the app is.
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
const clock = new Intl.DateTimeFormat('en', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** The time of day of an instant in the browser's time zone: "14:05". */
export function formatTime(instant: string | Date): string {
  return clock.format(new Date(instant))
}

/** How long ago an instant was, rounded to a single unit: "5 minutes ago",
 * "yesterday". Less than `justNowMinutes` ago, it is "just now": pass a larger
 * number for a time that the server only knows to within a few minutes. */
export function ago(instant: string | number, justNowMinutes = 1): string {
  const minutes = Math.round((Date.now() - new Date(instant).getTime()) / 60_000)
  if (minutes < justNowMinutes) return 'just now'
  if (minutes < 60) return relative.format(-minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (hours < 24) return relative.format(-hours, 'hour')
  const days = Math.round(hours / 24)
  if (days < 45) return relative.format(-days, 'day')
  if (days < 365) return relative.format(-Math.round(days / 30), 'month')
  return relative.format(-Math.round(days / 365), 'year')
}

/** The twelve month abbreviations of the 'long' date format. Index 0 is
 * January, matching `Date#getMonth()`. Fixed in English whatever the browser's
 * locale, as the app is. Shared with DateField, whose month dropdown offers
 * exactly these spellings so that 'long' stays editable in the format it is
 * shown in. */
export const MONTH_ABBREVIATIONS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const

/** The calendar date an API date names, as a local Date at midnight. The API
 * writes a date as midnight UTC ("2024-05-17T00:00:00Z"), and a form holds it
 * as "2024-05-17": either way the date is the first ten characters, wherever
 * the viewer is. `new Date(iso)` would read the instant in local time
 * instead, which west of UTC is the evening of the day before. */
function calendarDate(iso: string): Date {
  const [year, month, day] = iso.slice(0, 10).split('-').map(Number)
  return new Date(year, month - 1, day)
}

/** The year out of a date-only ISO string ("2024-05-17"), or '' when there is none. */
export function yearOf(date: string | null): string {
  return date ? date.slice(0, 4) : ''
}

export function formatDate(iso: string | null | undefined, format: DateFormat = 'long'): string {
  if (!iso) return '—'
  const date = calendarDate(iso)

  if (format === 'long') {
    return `${date.getDate()} ${MONTH_ABBREVIATIONS[date.getMonth()]} ${date.getFullYear()}`
  }

  const year = date.getFullYear()
  const month = pad2(date.getMonth() + 1)
  const day = pad2(date.getDate())

  switch (format) {
    case 'ymd':
      return `${year}/${month}/${day}`
    case 'dmy':
      return `${day}/${month}/${year}`
    case 'mdy':
      return `${month}/${day}/${year}`
  }
}

export function formatScore(score: number | null | undefined): string {
  return score != null ? score.toFixed(1) : '—'
}

function earliestAndLatest(dates: (string | null | undefined)[]): [string, string] | null {
  const sorted = dates.filter((d): d is string => !!d).sort()
  if (sorted.length === 0) return null
  return [sorted[0], sorted[sorted.length - 1]]
}

/** The span from the earliest to the latest of a set of dates, as the two
 * dates themselves ("5 Jan 2020 – 12 Mar 2022"), as a single date when they
 * are the same, or null when none of them is set. Meant for a tooltip: see
 * `dateRangeSpan` for the elapsed time, which is shown by default. */
export function dateRange(dates: (string | null | undefined)[], format: DateFormat = 'long'): string | null {
  const range = earliestAndLatest(dates)
  if (!range) return null
  const [first, last] = range
  const a = formatDate(first, format)
  const b = formatDate(last, format)
  return a === b ? a : `${a} – ${b}`
}

/** "1 game", "3 games". */
export function pluralize(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

/** How much time elapsed between two dates, rounded down: years and months
 * ("15y 3mo", or "2y" with no months left over), only months for less than a
 * year ("3mo"), and only days for less than a month ("6d"). When both dates
 * are the same, it is that date instead. */
function formatDurationSpan(fromIso: string, toIso: string, format: DateFormat = 'long'): string {
  const from = calendarDate(fromIso)
  const to = calendarDate(toIso)
  if (from.getTime() === to.getTime()) return formatDate(fromIso, format)

  let months = (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth())
  if (to.getDate() < from.getDate()) months -= 1

  const years = Math.floor(months / 12)
  const remainingMonths = months % 12

  if (years > 0) return remainingMonths > 0 ? `${years}y ${remainingMonths}mo` : `${years}y`
  if (remainingMonths > 0) return `${remainingMonths}mo`
  return `${Math.round((to.getTime() - from.getTime()) / 86_400_000)}d`
}

/** The span from the earliest to the latest of a set of dates, as the elapsed
 * time ("2y"), as the date itself when they are the same, or null when none of
 * them is set. */
export function dateRangeSpan(dates: (string | null | undefined)[], format: DateFormat = 'long'): string | null {
  const range = earliestAndLatest(dates)
  return range ? formatDurationSpan(range[0], range[1], format) : null
}

/** A file size, such as "126.4 MB": in KB, MB or GB, where each unit is 1024
 * times the previous one, with one decimal from MB up. */
export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`
}

/** The four layouts a date can be shown in, with a sample so the option
 * reads as what it produces rather than as a code. Sampled on a date with a
 * two-digit day and month, so the sample doesn't mislead about padding.
 * Offered in Account and in the Dashboard's welcome. */
export const DATE_FORMAT_OPTIONS: { value: DateFormat; label: string }[] = [
  { value: 'long', label: formatDate('2023-12-31', 'long') },
  { value: 'ymd', label: formatDate('2023-12-31', 'ymd') },
  { value: 'dmy', label: formatDate('2023-12-31', 'dmy') },
  { value: 'mdy', label: formatDate('2023-12-31', 'mdy') },
]
