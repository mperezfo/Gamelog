import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useCallback, useRef, useState, useSyncExternalStore } from 'react'

import { exportBackup, importBackup, listScheduledBackups } from '../api/backup'
import { getSimulatedBackups, simulateBackups, subscribeSimulatedBackups } from '../lib/simulatedBackups'
import type { ScheduledBackups } from '../types/backup'
import { cachedLibrary } from './useGames'
import { queryKeys } from './queryKeys'

/** How far an export has got, from 0 to 1. */
export interface ExportProgress {
  /** building: the server is putting the .zip together, and the fraction is
   * an estimate; downloading: it is arriving, and the fraction is measured. */
  phase: 'building' | 'downloading'
  fraction: number
}

/** The part of the way that stands for the server building the .zip. It
 * stores the images as they are, so building takes a fraction of what
 * downloading them does. */
const BUILD_SHARE = 0.15

/** What building is expected to take: reading the library, and then every
 * image from disk. Generous, for a small server on a slow disk. */
const BUILD_BASE_MS = 300
const BUILD_PER_IMAGE_MS = 10

/** The expected building time for the library this device last saw. */
function buildEstimateMs(queryClient: QueryClient): number {
  const covers = new Set(
    (cachedLibrary(queryClient) ?? []).flatMap((game) => (game.cover_image_url ? [game.cover_image_url] : [])),
  )
  return BUILD_BASE_MS + covers.size * BUILD_PER_IMAGE_MS
}

/** Where the estimate puts building after `elapsed` ms: past half of its
 * share at the expected time, and closer and closer to it afterwards, never
 * quite there until the server answers. */
function buildFraction(elapsed: number, estimate: number): number {
  return BUILD_SHARE * (1 - Math.exp(-elapsed / estimate))
}

/** Downloads a full account backup and saves it as a file, reporting how far
 * it has got along the way. */
export function useExportBackup() {
  const queryClient = useQueryClient()
  const [progress, setProgress] = useState<ExportProgress | null>(null)
  const frame = useRef(0)

  const mutation = useMutation({
    mutationFn: async () => {
      const estimate = buildEstimateMs(queryClient)
      const start = performance.now()
      const tick = () => {
        setProgress({ phase: 'building', fraction: buildFraction(performance.now() - start, estimate) })
        frame.current = requestAnimationFrame(tick)
      }
      tick()

      try {
        const blob = await exportBackup((received, total) => {
          cancelAnimationFrame(frame.current)
          // Without a length to go by, the fill stays where building left it.
          const downloaded = total ? Math.min(received / total, 1) : 0
          const fraction = BUILD_SHARE + (1 - BUILD_SHARE) * downloaded
          setProgress((previous) =>
            previous?.phase === 'downloading' && fraction - previous.fraction < 0.002 && downloaded < 1
              ? previous
              : { phase: 'downloading', fraction },
          )
        })
        saveFile(blob)
      } finally {
        cancelAnimationFrame(frame.current)
        setProgress(null)
      }
    },
  })

  return { ...mutation, progress }
}

/** Hands a downloaded backup to the browser to save. */
function saveFile(blob: Blob) {
  const url = URL.createObjectURL(blob)
  try {
    const link = document.createElement('a')
    link.href = url
    link.download = `gamelog-backup-${new Date().toISOString().slice(0, 10)}.zip`
    link.click()
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Restores a full account backup.
 *
 * Everything the previous account read (games, catalogues, the session
 * itself) is stale after this, so the whole cache is dropped rather than
 * patched. Re-reading the session is what makes the application notice the
 * account now needs a fresh password.
 */
export function useImportBackup() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: importBackup,
    onSuccess: () => {
      queryClient.clear()
      void queryClient.invalidateQueries({ queryKey: queryKeys.session })
    },
  })
}

/** The backups the server takes on its own: whether it does, and the
 * account's it keeps. Asked again on every visit and whenever the window
 * comes back into focus, since one is taken a day, and every half minute
 * while the first one is on its way, which takes a few. */
export function useScheduledBackups() {
  // In development, any of the states they can be in (see
  // SimulateScheduledBackups).
  const simulated = useSyncExternalStore(subscribeSimulatedBackups, getSimulatedBackups)
  const select = useCallback((real: ScheduledBackups) => simulateBackups(real, simulated), [simulated])

  return useQuery({
    queryKey: queryKeys.scheduledBackups,
    queryFn: listScheduledBackups,
    staleTime: 60_000,
    refetchInterval: (query) => {
      const data = query.state.data
      return data?.enabled && data.backups.length === 0 && !data.overdue ? 30_000 : false
    },
    select,
  })
}
