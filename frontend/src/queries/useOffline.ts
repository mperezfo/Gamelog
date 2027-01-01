import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useSyncExternalStore } from 'react'

import { getHealth } from '../api/health'
import { retryFailedImages } from '../hooks/useImageRetry'
import { isOffline, isOfflineSimulated, isServerFailing, subscribeConnectivity } from '../lib/connectivity'
import { queryKeys } from './queryKeys'

/**
 * Whether the server cannot be reached right now. While it cannot, the app
 * shows the copy kept on the device and is read-only: everything that would
 * save a change is disabled until the server answers again (#38).
 */
export function useOffline(): boolean {
  return useSyncExternalStore(subscribeConnectivity, isOffline)
}

/** Whether the last requests to the server failed, or the device has just said
 * that it is offline. It becomes true before the app goes offline, while it is
 * still checking, and stays true until the server answers. */
export function useServerFailing(): boolean {
  return useSyncExternalStore(subscribeConnectivity, isServerFailing)
}

/** Development only: whether the offline mode is being simulated, so what
 * shows it can say so. Always false in a production build. */
export function useOfflineSimulated(): boolean {
  return useSyncExternalStore(subscribeConnectivity, isOfflineSimulated)
}

/** API status, refreshed every 30s, or every 10s while requests fail, which is
 * how the app notices that the server is back. */
export function useHealth() {
  const failing = useServerFailing()

  return useQuery({
    queryKey: queryKeys.health,
    queryFn: getHealth,
    refetchInterval: failing ? 10_000 : 30_000,
    refetchOnReconnect: 'always',
  })
}

/** Mounted once, at the top of the app. When a request fails, it checks the
 * server at once: if the retries of this check fail too, the app goes offline
 * (see lib/connectivity.ts). When the server answers again, it refreshes
 * everything, including the images that failed. */
export function useReconnect() {
  const failing = useServerFailing()
  const queryClient = useQueryClient()
  const wasFailing = useRef(failing)
  useHealth()

  useEffect(() => {
    // A request already on its way is left to finish: cancelling it would make it
    // start over, which takes long on a slow connection.
    const options = { cancelRefetch: false }
    if (failing) void queryClient.refetchQueries({ queryKey: queryKeys.health }, options)
    else if (wasFailing.current) {
      void queryClient.invalidateQueries(undefined, options)
      retryFailedImages()
    }
    wasFailing.current = failing
  }, [failing, queryClient])
}
