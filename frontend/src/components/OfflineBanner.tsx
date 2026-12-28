import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { queryKeys } from '../queries/queryKeys'
import { useOffline, useOfflineSimulated } from '../queries/useOffline'
import { ago } from '../lib/format'
import { CloudOffIcon } from './icons'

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
  const offline = useOffline()
  const simulated = useOfflineSimulated()
  const age = useCopyAge()
  if (!offline) return null

  return (
    <p
      role="status"
      className="flex shrink-0 items-center justify-center gap-2 border-b border-warn/25 bg-warn/10 px-4 py-1.5 text-[12px] text-warn-ink"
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
    </p>
  )
}
