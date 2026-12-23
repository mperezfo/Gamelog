/**
 * A few helpers on `window.gamelog`, for whoever has the console open:
 * `gamelog.help()` lists them, and the welcome points to it.
 */

import type { QueryClient } from '@tanstack/react-query'

import { setOfflineSimulated } from './connectivity'
import { printRows } from './console'
import { clearOfflineCache } from './offlineCache'
import { clearImageCache } from './serviceWorker'

interface Helpers {
  help: () => void
  clearCache: () => Promise<void>
  offline?: (on?: boolean) => void
}

declare global {
  interface Window {
    gamelog?: Helpers
  }
}

export function installConsoleHelpers(queryClient: QueryClient) {
  const helpers: Helpers = {
    help() {
      printRows(
        [
          ['gamelog.help()', 'Lists these helpers'],
          ['gamelog.clearCache()', 'Deletes the copy on this device and its covers, then reloads'],
          ...(import.meta.env.DEV
            ? ([
                ['gamelog.offline()', 'Makes every request fail as if the server were gone'],
                ['gamelog.offline(false)', 'Lets requests through again'],
              ] as [string, string][])
            : []),
        ],
        24,
      )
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
    helpers.offline = (on = true) => {
      setOfflineSimulated(on)
      void queryClient.invalidateQueries()
    }
  }

  window.gamelog = helpers
}
