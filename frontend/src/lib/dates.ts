/** Calendar days as the app writes them, "YYYY-MM-DD", and the few sums done
 * on them. No date library: these are a handful of integer operations. */

/** Zero-pads a number to two digits, as a month or a day is written. */
export function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** The day a Date falls on in local time: the day it is for whoever is
 * looking at the screen. */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

/** Today, where the screen is. */
export function today(): string {
  return dayKey(new Date())
}

/** The calendar day a date from the API names. A release or logged date
 * comes back as a full timestamp at midnight UTC ("2026-12-03T00:00:00Z"),
 * not the bare "YYYY-MM-DD" it is edited as: the day it names is always its
 * first 10 characters, whatever the viewer's timezone (unlike
 * `new Date(iso).getDate()`, which reads it in local time and can land on
 * the day before for anyone west of UTC). */
export function dateOnly(iso: string): string {
  return iso.slice(0, 10)
}

/** Whole days from one day to another, counted in UTC so that the local
 * clock's daylight-saving shifts cannot knock the count off by one. */
export function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000)
}
