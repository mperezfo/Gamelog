import { useQuery } from '@tanstack/react-query'

import {
  getMetadataCapabilities,
  listIgdbNames,
  listIgdbReleaseDates,
  searchGameImages,
  searchGameMetadata,
} from '../api/metadata'
import { info } from '../lib/console'
import type { ImageSource } from '../types/metadata'
import { queryKeys } from './queryKeys'

/** What the deployment is configured for. It only changes with a restart of
 * the server, so it is read once per session. */
export function useMetadataCapabilities() {
  return useQuery({
    queryKey: [...queryKeys.metadata, 'capabilities'],
    queryFn: getMetadataCapabilities,
    staleTime: Infinity,
  })
}

/** The names of IGDB companies or platforms, fetched only once `enabled`:
 * they are shown on demand, and a name hardly ever changes. */
export function useIgdbNames(kind: 'companies' | 'platforms', ids: number[], enabled: boolean) {
  return useQuery({
    queryKey: [...queryKeys.metadata, kind, ids],
    queryFn: () => listIgdbNames(kind, ids),
    enabled,
    staleTime: Infinity,
    retry: false,
  })
}

/** The IGDB candidates for a title. Null runs no search: it starts when the
 * Identify button is pressed, not on every keystroke in the title. */
export function useGameCandidates(title: string | null) {
  return useQuery({
    queryKey: [...queryKeys.metadata, 'games', title],
    queryFn: async () => {
      const start = performance.now()
      const candidates = await searchGameMetadata(title ?? '')
      info('Searched IGDB.', { title: title ?? '', results: candidates.length, duration: since(start) })
      return candidates
    },
    enabled: title !== null,
    // A search reflects the library's links at the time, which a save may
    // change: run it again each time rather than serve an old answer.
    gcTime: 0,
    retry: false,
  })
}

/** The images of a game on one source, by id or else by the first match for
 * the title (see searchGameImages). Unlike a metadata search, nothing in the
 * answer depends on the library, so it is kept for the session. */
export function useGameImages(source: ImageSource, title: string | null, gameId: number | null, enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.metadata, 'images', source, title, gameId],
    queryFn: async () => {
      const start = performance.now()
      const result = await searchGameImages(source, title, gameId)
      info('Searched images.', { source, title: title ?? '', images: result.images.length, duration: since(start) })
      return result
    },
    enabled,
    staleTime: Infinity,
    retry: false,
  })
}

const DAY_MS = 24 * 60 * 60 * 1000

/** How long since `start`, as "140ms". */
function since(start: number): string {
  return `${Math.round(performance.now() - start)}ms`
}

/** IGDB's current release dates for games, by IGDB id. Asked at most once a
 * day for the same games, even across visits: they move, but not by the
 * hour. IGDB answers at most 50 at a time: the first 50 of `ids`. */
export function useIgdbReleaseDates(ids: number[], enabled: boolean) {
  // The first 50, sorted so that the same games make the same key.
  const asked = [...new Set(ids)].slice(0, 50).sort((a, b) => a - b)
  return useQuery({
    queryKey: [...queryKeys.releaseDates, asked],
    queryFn: () => listIgdbReleaseDates(asked),
    enabled: enabled && asked.length > 0,
    staleTime: DAY_MS,
    gcTime: DAY_MS,
    retry: false,
  })
}
