import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { queryKeys } from '../queries/queryKeys'
import { useOffline, useOfflineSimulated } from '../queries/useOffline'
import { ago } from '../lib/format'
import { CloudOffIcon, RefreshIcon } from './icons'

/** How long ago `then` was, worded in full ("5 minutes ago", see `ago`) and
 * short ("5 min ago") for a narrow screen. */
function relativeTime(then: number, now: number): { long: string; short: string } {
  const long = ago(then)
  const minutes = Math.round((now - then) / 60_000)
  if (minutes < 1) return { long, short: 'just now' }
  if (minutes < 60) return { long, short: `${minutes} min ago` }
  const hours = Math.round(minutes / 60)
  if (hours < 24) return { long, short: `${hours} h ago` }
  return { long, short: `${Math.round(hours / 24)} d ago` }
}

/** How long ago the library was last read from the server, which is how old
 * the copy on the device is. Kept current while shown. Not through useGames,
 * which would ask for a library the admin does not have. */
function useCopyAge() {
  const queryClient = useQueryClient()
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])

  const readAt = queryClient.getQueryState(queryKeys.library)?.dataUpdatedAt
  return readAt ? relativeTime(readAt, now) : null
}

/** Says why nothing can be changed while the server cannot be reached, and
 * how old what is shown instead is, for as long as it cannot. */
export function OfflineBanner() {
  return useOffline() ? <Banner /> : null
}

/** The app keeps asking the server on its own (see useHealth): pressed, this
 * asks at once. */
function Banner() {
  const simulated = useOfflineSimulated()
  const age = useCopyAge()
  const queryClient = useQueryClient()
  const [turning, setTurning] = useState(false)

  function tryNow() {
    setTurning(true)
    void queryClient.refetchQueries({ queryKey: queryKeys.health })
  }

  return (
    <div role="status" className="shrink-0 border-b border-warn/25 bg-warn/10 text-[12px] text-warn-ink">
      <button
        type="button"
        onClick={tryNow}
        data-tooltip="Try again"
        className="flex w-full items-center justify-center gap-2 px-4 py-1.5 transition-colors hover:bg-warn/10 max-sm:px-3 max-sm:py-2"
      >
        <CloudOffIcon className="size-3.5 shrink-0" />
        <span className="truncate">
          <span className="font-medium">{simulated ? 'Offline (simulated)' : 'Offline'}</span>
          <span className="text-warn-ink-muted"> · read-only copy from this device</span>
          {age && (
            <span className="text-warn-ink-faint">
              <span className="hidden sm:inline">, saved {age.long}</span>
              <span className="sm:hidden"> · {age.short}</span>
            </span>
          )}
        </span>
        <span className="sr-only">Try again</span>
        {/* Whole turns, or a server that fails at once would not show it. */}
        <span
          onAnimationIteration={() => !queryClient.isFetching({ queryKey: queryKeys.health }) && setTurning(false)}
          className={`shrink-0 text-warn-ink-muted ${turning ? 'motion-safe:animate-spin' : ''}`}
        >
          <RefreshIcon className="size-3.5" />
        </span>
      </button>
    </div>
  )
}
