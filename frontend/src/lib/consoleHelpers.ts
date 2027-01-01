/**
 * Helpers on `window.gamelog`, to call from the browser console.
 * `gamelog.help()` lists them, and the welcome message mentions it.
 */

import type { QueryClient } from '@tanstack/react-query'

import { getHealth } from '../api/health'
import { queryKeys } from '../queries/queryKeys'
import type { Game } from '../types/game'
import { isOfflineSimulated, setOfflineSimulated } from './connectivity'
import { info, printRequests, printRows, warn } from './console'
import { clearOfflineCache } from './offlineCache'
import { setMarks } from './pageMarks'
import { ping } from './ping'
import { report } from './report'
import { setRequestDelay } from './requestDelay'
import { recentRequests, setVerbose } from './requestLog'
import { clearImageCache, removeServiceWorker } from './serviceWorker'
import { simulateCrash, type CrashPart } from './simulatedCrash'
import { emptyLibrary, simulateDay } from './simulation'
import { forgetStored } from './storage'

/** The helpers with an `on` argument work as a toggle when it is left out. */
interface Helpers {
  help: () => void
  hitboxes: (on?: boolean) => void
  overflow: (on?: boolean) => void
  covers: (on?: boolean) => void
  focus: (on?: boolean) => void
  freeze: (seconds?: number) => void
  requests: () => void
  verbose: (on?: boolean) => void
  report: () => string
  games: () => Game[]
  ping: () => Promise<void>
  check: () => Promise<void>
  perf: () => Promise<void>
  refresh: () => Promise<void>
  storage: () => Promise<void>
  clearCache: () => Promise<void>
  reset: () => Promise<void>
  offline?: (on?: boolean) => void
  delay?: (ms?: number | boolean) => void
  date?: (day?: string | false) => void
  empty?: (on?: boolean) => void
  crash?: (part?: CrashPart) => void
}

declare global {
  interface Window {
    gamelog?: Helpers
  }
}

const DEVELOPMENT_ROWS: [string, string][] = [
  ['gamelog.offline()', 'Starts or stops simulating offline mode, in which every request to the server fails'],
  ['gamelog.delay()', 'Starts or stops delaying every request by 2 seconds. gamelog.delay(500) sets another delay, in milliseconds'],
  ['gamelog.date()', "Simulates another day: gamelog.date('2027-06-01'). Without a day, goes back to the real one"],
  ['gamelog.empty()', 'Starts or stops simulating an empty library. Nothing is deleted'],
  ['gamelog.crash()', "Simulates a crash of the current page. gamelog.crash('app') crashes the whole app"],
]

export function installConsoleHelpers(queryClient: QueryClient) {
  function loadedLibrary(): Game[] | undefined {
    const games = queryClient.getQueryData<Game[]>(queryKeys.library)
    if (!games) warn('The library is not loaded', { hint: 'It loads after signing in.' })
    return games
  }

  const helpers: Helpers = {
    help() {
      printRows(
        [
          ['gamelog.help()', 'Lists these helpers'],
          ['gamelog.hitboxes()', 'Shows or hides the click areas, in red if they are too small or partly covered'],
          ['gamelog.overflow()', 'Highlights the elements that overflow the page to the right, or stops highlighting them'],
          ['gamelog.covers()', 'Shows or hides the dimensions and file size of each cover, and marks the blurry ones in red'],
          ['gamelog.focus()', 'Shows or hides the tab order, and marks the element that has the focus'],
          ['gamelog.freeze(3)', 'Pauses the page after 3 seconds, to inspect menus and notices that close on their own'],
          ['gamelog.requests()', 'Lists the latest requests to the server, including those sent before the console was opened'],
          ['gamelog.verbose()', 'Starts or stops logging every request to the server, not only the slow and failed ones'],
          ['gamelog.report()', 'Returns a report on this browser and the latest errors, to paste into an issue: copy(gamelog.report())'],
          ['gamelog.games()', 'Returns a copy of the library, to explore it with JavaScript'],
          ['gamelog.check()', 'Looks for covers that are missing from the server, and for games logged before their release'],
          ['gamelog.ping()', 'Measures the response time of the server, and checks its database and its clock'],
          ['gamelog.perf()', 'Shows how long the app took to load, and how many clicks and key presses have been slow since then'],
          ['gamelog.refresh()', 'Fetches the data from the server again, and says what changed'],
          ['gamelog.storage()', 'Lists what the app stores on this device, with its size and age'],
          ['gamelog.clearCache()', 'Deletes the copy of the library on this device, covers included, then reloads the page'],
          ['gamelog.reset()', 'Deletes everything the app stores on this device, settings included, then reloads the page'],
          ...(import.meta.env.DEV ? DEVELOPMENT_ROWS : []),
        ],
        22,
      )
    },

    hitboxes(on) {
      void setMarks('hitboxes', on)
    },

    overflow(on) {
      void setMarks('overflow', on)
    },

    covers(on) {
      void setMarks('covers', on)
    },

    focus(on) {
      void setMarks('focus', on)
    },

    freeze(seconds = 3) {
      info('Pausing the page', { in: `${seconds}s`, hint: 'Keep the developer tools open: the page can only be resumed from there.' })
      // Inside a Function, because the build removes a plain `debugger` statement.
      setTimeout(new Function('debugger') as () => void, seconds * 1000)
    },

    requests() {
      printRequests(recentRequests())
    },

    verbose: setVerbose,

    // Not async, because copy() would copy the promise instead of the text.
    report() {
      return report(queryClient)
    },

    games() {
      return structuredClone(loadedLibrary() ?? [])
    },

    async check() {
      const games = loadedLibrary()
      if (!games) return
      const { checkLibrary } = await import('./check')
      await checkLibrary(games)
    },

    ping,

    async perf() {
      const { printPerf } = await import('./perf')
      printPerf()
    },

    // Does the same as the app when it reconnects (see useReconnect).
    async refresh() {
      const started = performance.now()
      // The health check is left out: it includes the time, so it always changes.
      const refreshed = queryClient
        .getQueryCache()
        .findAll({ type: 'active', predicate: (query) => query.queryKey[0] !== queryKeys.health[0] })
        .map((query) => ({ query, before: query.state.data }))
      const names = (some: typeof refreshed) => [...new Set(some.map(({ query }) => query.queryKey[0]))].join(',')

      await queryClient.invalidateQueries()

      const failed = names(refreshed.filter(({ query }) => query.state.status === 'error'))
      // React Query keeps the same object when the data has not changed.
      const changed = names(refreshed.filter(({ query, before }) => query.state.data !== before)) || 'nothing'
      const duration = `${Math.round(performance.now() - started)}ms`
      if (failed) warn('Some data could not be refreshed', { failed, changed, duration })
      else info('Refreshed the data', { changed, duration })
    },

    async storage() {
      const { printStorage } = await import('./deviceStorage')
      await printStorage()
    },

    // The app saves the copy of the library again as soon as it fetches
    // anything, so the page is reloaded right after the copy is deleted. It then
    // loads everything from the server, as on a first visit.
    async clearCache() {
      await clearOfflineCache()
      await clearImageCache()
      window.location.reload()
    },

    async reset() {
      try {
        await getHealth()
      } catch {
        warn('Nothing was deleted', { hint: 'The server did not respond, and the app would not load again without it.' })
        return
      }
      await clearOfflineCache()
      await removeServiceWorker()
      forgetStored()
      window.location.reload()
    },
  }

  if (import.meta.env.DEV) {
    // Does the same as the switch in Account → About.
    helpers.offline = (on = !isOfflineSimulated()) => {
      setOfflineSimulated(on)
      void queryClient.invalidateQueries()
    }
    helpers.delay = setRequestDelay
    helpers.date = simulateDay
    helpers.empty = emptyLibrary
    helpers.crash = simulateCrash
    // The browser keeps the times of 250 files, and in development the app has
    // more modules than that. perf() needs the request for the library, which
    // comes after them.
    performance.setResourceTimingBufferSize(2000)
  }

  window.gamelog = helpers
}
