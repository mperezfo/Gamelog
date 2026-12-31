/**
 * A few helpers on `window.gamelog`, for whoever has the console open:
 * `gamelog.help()` lists them, and the welcome points to it.
 */

import type { QueryClient } from '@tanstack/react-query'

import { getHealth } from '../api/health'
import { queryKeys } from '../queries/queryKeys'
import type { Game } from '../types/game'
import { isOfflineSimulated, setOfflineSimulated } from './connectivity'
import { info, printRequests, printRows, warn } from './console'
import { clearOfflineCache } from './offlineCache'
import { setMarks } from './pageMarks'
import { report } from './report'
import { recentRequests } from './requestLog'
import { clearImageCache, removeServiceWorker } from './serviceWorker'
import { forgetStored } from './storage'

/** What is turned on and off does the opposite of now when called without
 * saying which. */
interface Helpers {
  help: () => void
  hitboxes: (on?: boolean) => void
  overflow: (on?: boolean) => void
  freeze: (seconds?: number) => void
  requests: () => void
  report: () => string
  games: () => Game[]
  clearCache: () => Promise<void>
  reset: () => Promise<void>
  offline?: (on?: boolean) => void
}

declare global {
  interface Window {
    gamelog?: Helpers
  }
}

const OFFLINE_ROW: [string, string] = [
  'gamelog.offline()',
  'Makes every request fail as if the server were gone, or lets them through again',
]

export function installConsoleHelpers(queryClient: QueryClient) {
  const helpers: Helpers = {
    help() {
      printRows(
        [
          ['gamelog.help()', 'Lists these helpers'],
          ['gamelog.hitboxes()', 'Shows or hides what answers to a press, in red where it is small or covered in part'],
          ['gamelog.overflow()', 'Shows or hides what sticks out of the page, and makes it scroll sideways'],
          ['gamelog.freeze(3)', 'Pauses the page in 3 seconds, to inspect what closes on its own'],
          ['gamelog.requests()', 'Lists the last requests to the server, also those from before the console was open'],
          ['gamelog.report()', 'Describes this browser and the last errors, for an issue: copy(gamelog.report())'],
          ['gamelog.games()', 'Gives a copy of the library, to look through it with JavaScript'],
          ['gamelog.clearCache()', 'Deletes the copy on this device and its covers, then reloads'],
          ['gamelog.reset()', 'Deletes everything the app keeps on this device, its settings included, then reloads'],
          ...(import.meta.env.DEV ? [OFFLINE_ROW] : []),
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

    freeze(seconds = 3) {
      info('Pausing the page', { in: `${seconds}s`, hint: 'The developer tools have to stay open, and resume it.' })
      // Not a statement of its own, which the build leaves out.
      setTimeout(new Function('debugger') as () => void, seconds * 1000)
    },

    requests() {
      printRequests(recentRequests())
    },

    // Text rather than a promise of it: copy() would take the promise.
    report() {
      return report(queryClient)
    },

    games() {
      const games = queryClient.getQueryData<Game[]>(queryKeys.library)
      if (!games) warn('There is no library to read', { hint: 'It takes an account with games, signed in.' })
      return structuredClone(games ?? [])
    },

    // The copy is written again as soon as anything is read, so the page
    // reloads at once: it then starts from the server, as on a first visit.
    async clearCache() {
      await clearOfflineCache()
      await clearImageCache()
      window.location.reload()
    },

    async reset() {
      try {
        await getHealth()
      } catch {
        warn('Nothing was deleted', { hint: 'The server does not answer, and without it the app would not open again.' })
        return
      }
      await clearOfflineCache()
      await removeServiceWorker()
      forgetStored()
      window.location.reload()
    },
  }

  if (import.meta.env.DEV) {
    // The same as the switch in Account, About.
    helpers.offline = (on = !isOfflineSimulated()) => {
      setOfflineSimulated(on)
      void queryClient.invalidateQueries()
    }
  }

  window.gamelog = helpers
}
