import { useEffect, useEffectEvent } from 'react'

/** One function for each failed image on the page, to retry it. useReconnect
 * calls them all, because a page can have hundreds of covers. */
const retries = new Set<() => void>()

/** Retries a failed image when the server can be reached again. `src` is null
 * while the image has not failed.
 *
 * `onReady` is called once the image has loaded. Until then, and if it fails
 * again, whatever is shown in its place stays as it is. */
export function useImageRetry(src: string | null, onReady: () => void) {
  const show = useEffectEvent(onReady)

  useEffect(() => {
    if (!src) return
    let current = true
    const retry = () => {
      const image = new Image()
      image.src = src
      image.decode().then(
        () => current && show(),
        () => {},
      )
    }
    retries.add(retry)
    return () => {
      current = false
      retries.delete(retry)
    }
  }, [src])
}

export function retryFailedImages() {
  for (const retry of retries) retry()
}
