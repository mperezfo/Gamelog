import { useEffect } from 'react'

import { imageUrl } from '../lib/cover'
import { keepSmallCovers } from '../lib/coverMemory'
import { cacheImages } from '../lib/serviceWorker'
import { useGames } from './useGames'
import { useLookups } from './useLookups'
import { useServerFailing } from './useOffline'
import { useSession } from './useSession'

/**
 * Keeps everything the library views read loaded, so that the copy of it on
 * the device (src/lib/offlineCache.ts) is complete whichever pages were
 * actually visited: the games, the four catalogues and every cover. The small
 * copies of the covers stay in memory too, for them to show at once.
 *
 * Mounted once for a signed-in library account. Observing the queries here
 * also keeps them from being garbage-collected, and with them dropped from
 * the copy, while no page happens to show them.
 */
export function useOfflineSync() {
  const session = useSession()
  const games = useGames()
  useLookups('genres')
  useLookups('developers')
  useLookups('publishers')
  useLookups('platforms')

  const avatarUrl = session.data?.avatar_url
  // The effect runs again when the server answers again, to load the images that
  // failed. Those already on the device are skipped.
  const failing = useServerFailing()
  useEffect(() => {
    const covers = (games.data ?? []).flatMap((game) => game.cover_image_url ?? [])
    void keepSmallCovers(covers)
    const urls = covers.flatMap((cover) => [imageUrl(cover, 'sm'), imageUrl(cover, 'md')])
    if (avatarUrl) urls.push(imageUrl(avatarUrl, 'sm'))
    void cacheImages(urls)
  }, [games.data, avatarUrl, failing])
}
