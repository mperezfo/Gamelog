/**
 * A few helpers on `window.gamelog`, for whoever has the console open:
 * `gamelog.help()` lists them, and the welcome points to it.
 */

import type { QueryClient } from '@tanstack/react-query'

import { isOfflineSimulated, setOfflineSimulated } from './connectivity'
import { info, printRows } from './console'
import { clearOfflineCache } from './offlineCache'
import { setMarks } from './pageMarks'
import { clearImageCache } from './serviceWorker'

/** What is turned on and off does the opposite of now when called without
 * saying which. */
interface Helpers {
  help: () => void
  hitboxes: (on?: boolean) => void
  overflow: (on?: boolean) => void
  freeze: (seconds?: number) => void
  clearCache: () => Promise<void>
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
          ['gamelog.clearCache()', 'Deletes the copy on this device and its covers, then reloads'],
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

    // The copy is written again as soon as anything is read, so the page
    // reloads at once: it then starts from the server, as on a first visit.
    async clearCache() {
      await clearOfflineCache()
      await clearImageCache()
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
