import { useEffect, useEffectEvent } from 'react'

import { getHealth } from '../api/health'
import { isServerFailing } from '../lib/connectivity'

/** One function for each failed image on the page, to retry it. useReconnect
 * calls them all, so that a page with hundreds of covers does not need hundreds
 * of listeners. */
const retries = new Set<() => void>()

/** The server check in progress, if any, shared by the images that fail
 * together. */
let check: Promise<unknown> | null = null

function checkServer() {
  check ??= getHealth().finally(() => {
    check = null
  })
  return check
}

/** Retries a failed image: at once if the server answers, or else when it
 * answers again. `src` is null while the image has not failed.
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
    // The browser does not say why an image failed, and the app may not have
    // noticed that the server cannot be reached. If the server answers, the
    // image is retried now, because the outage may already be over.
    if (!isServerFailing()) {
      checkServer().then(
        () => current && retry(),
        () => {},
      )
    }
    return () => {
      current = false
      retries.delete(retry)
    }
  }, [src])
}

export function retryFailedImages() {
  for (const retry of retries) retry()
}
