import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useSyncExternalStore } from 'react'

import { getHealth } from '../api/health'
import { retryFailedImages } from '../hooks/useImageRetry'
import { isOffline, isOfflineSimulated, subscribeConnectivity } from '../lib/connectivity'
import { queryKeys } from './queryKeys'

/**
 * Whether the server cannot be reached right now. While it cannot, the app
 * shows the copy kept on the device and is read-only: everything that would
 * save a change is disabled until the server answers again (#38).
 */
export function useOffline(): boolean {
  return useSyncExternalStore(subscribeConnectivity, isOffline)
}

/** Development only: whether the offline mode is being simulated, so what
 * shows it can say so. Always false in a production build. */
export function useOfflineSimulated(): boolean {
  return useSyncExternalStore(subscribeConnectivity, isOfflineSimulated)
}

/** API status, refreshed every 30s, or every 10s while the server cannot be
 * reached, which is how the app notices it is back. */
export function useHealth() {
  const offline = useOffline()

  return useQuery({
    queryKey: queryKeys.health,
    queryFn: getHealth,
    refetchInterval: offline ? 10_000 : 30_000,
    refetchOnReconnect: 'always',
  })
}

/** Mounted once, at the top of the app: keeps asking the server while it
 * cannot be reached, and refreshes everything once it answers again, the
 * images that failed included. */
export function useReconnect() {
  const offline = useOffline()
  const queryClient = useQueryClient()
  const wasOffline = useRef(offline)
  useHealth()

  useEffect(() => {
    if (wasOffline.current && !offline) {
      void queryClient.invalidateQueries()
      retryFailedImages()
    }
    wasOffline.current = offline
  }, [offline, queryClient])
}
