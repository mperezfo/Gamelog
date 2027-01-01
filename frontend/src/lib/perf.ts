/** `gamelog.perf()`: shows how long the app took to load, and how many clicks
 * and key presses have been slow since then. The browser records all of it on
 * its own, so nothing has to be turned on first. Times are counted from the
 * moment the page was opened or reloaded. */

import { printRows } from './console'
import { formatSize, pluralize } from './format'

/** How many events the browser keeps for a page. It ignores the later ones. */
const EVENTS_KEPT = 150

const NOT_MEASURED = 'This browser does not measure it'

const ms = (time: number) => `${Math.round(time)} ms`

/** The entries of a type that the browser has recorded since the page was
 * opened, or null if it does not record that type. */
function recorded<Entry extends PerformanceEntry>(type: string): Entry[] | null {
  if (!PerformanceObserver.supportedEntryTypes.includes(type)) return null
  const observer = new PerformanceObserver(() => {})
  observer.observe({ type, buffered: true })
  const entries = observer.takeRecords()
  observer.disconnect()
  return entries as Entry[]
}

/** When the script and the styles that the HTML links to finished loading, and
 * how much of them was downloaded. The files that the script loads later are
 * not included. */
function appFiles(resources: PerformanceResourceTiming[], page: PerformanceNavigationTiming): string {
  const files = resources.filter(({ name, startTime }) => /\.(js|css)$/.test(name) && startTime < page.domInteractive)
  const downloaded = files.reduce((sum, file) => sum + (file.transferSize > 0 ? file.encodedBodySize : 0), 0)
  const source = downloaded > 0 ? `${formatSize(downloaded)} downloaded` : "from the browser's cache"
  return `Loaded after ${ms(Math.max(...files.map((file) => file.responseEnd)))} (${source})`
}

/** The long tasks that started before `shown`, when the page showed its main
 * content. Later ones only matter when they delay a click or a key press, and
 * slowPresses counts those. */
function blocked(tasks: PerformanceEntry[] | null, shown: number): string {
  if (!tasks) return NOT_MEASURED
  const durations = tasks.filter((task) => task.startTime < shown).map((task) => task.duration)
  if (durations.length === 0) return 'No long tasks while loading'
  const total = ms(durations.reduce((sum, duration) => sum + duration, 0))
  const longest = durations.length > 1 ? ` (longest: ${ms(Math.max(...durations))})` : ''
  return `${total} while loading, in ${pluralize(durations.length, 'long task')}${longest}`
}

/** The browser only records the events that take more than 100 ms, from the
 * click or key press until the page shows the result. */
function slowPresses(events: PerformanceEventTiming[] | null): string {
  if (!events || !('interactionId' in PerformanceEventTiming.prototype)) return NOT_MEASURED
  // One click or key press produces several events, such as pointerup and click.
  // Those caused by moving the pointer have an interactionId of 0.
  const slowest = new Map<number, PerformanceEventTiming>()
  for (const event of events) {
    const known = slowest.get(event.interactionId)
    if (event.interactionId > 0 && !(known && known.duration >= event.duration)) slowest.set(event.interactionId, event)
  }
  if (slowest.size === 0) return 'None took more than 100 ms'
  const [worst] = [...slowest.values()].sort((a, b) => b.duration - a.duration)
  const count = `${events.length < EVENTS_KEPT ? '' : 'At least '}${slowest.size}`
  const kind = worst.name.startsWith('key') ? 'key press' : 'click'
  return `${count} took more than 100 ms (slowest: a ${kind}, ${ms(worst.duration)})`
}

export function printPerf() {
  const [page] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
  const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[]
  const firstContent = performance.getEntriesByName('first-contentful-paint')[0]
  // The browser adds another entry each time something larger appears.
  const largest = recorded<LargestContentfulPaint>('largest-contentful-paint')?.at(-1)
  const library = resources.find(({ name, responseStatus }) => name.endsWith('/api/games') && responseStatus === 200)
  const shown = largest?.startTime ?? firstContent?.startTime ?? page.loadEventEnd

  const rows: [label: string, value: string][] = [['Page', `Received after ${ms(page.responseEnd)}`]]
  if (import.meta.env.DEV) rows.unshift(['Build', 'Development, which loads more slowly than production'])
  else rows.push(['Script and styles', appFiles(resources, page)])
  if (firstContent) rows.push(['First content', `Shown after ${ms(firstContent.startTime)}`])
  if (library) {
    const { responseEnd, duration, encodedBodySize } = library
    rows.push(['Library', `Received after ${ms(responseEnd)}, in a request that took ${ms(duration)} (${formatSize(encodedBodySize)})`])
  }
  if (largest) rows.push(['Largest element', `Shown after ${ms(largest.startTime)} (${largest.url ? 'an image' : 'text'})`])
  rows.push(['Blocked', blocked(recorded('longtask'), shown)])
  rows.push(['Clicks and keys', slowPresses(recorded<PerformanceEventTiming>('event'))])
  printRows(rows, 20)
}
