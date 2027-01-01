import { info } from './console'

/** The Cache Storage name src/sw.js keeps stored images under: the same in
 * both files. */
const IMAGES_CACHE = 'gamelog-images-v2'

/** Registers src/sw.js, which keeps the app shell and every stored image the
 * app has shown, so that it opens and shows them from the device when the
 * server cannot be reached. Production builds only: under the Vite dev server
 * it would serve files from a previous session while their code is being
 * worked on. */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    // An app that cannot register one works exactly as before, only without
    // the cache.
    navigator.serviceWorker.register('/sw.js').catch(() => {})
    // A worker that takes over after the list was sent (the first visit, or
    // the update that brings this very feature) never got it: send it again.
    // A worker that was there before means a new build took its place; none
    // means the app is kept on this device for the first time.
    let updated = navigator.serviceWorker.controller !== null
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      info(updated ? 'Updated the copy of the app on this device' : 'Saved the app on this device for offline use')
      updated = true
      navigator.serviceWorker.controller?.postMessage({ type: 'cache-images', urls: imagesToCache })
    })
    // Without this a browser may clear the offline copy under storage
    // pressure, and Safari does after a week without a visit. It is only a
    // request: the browser is free to refuse it.
    void navigator.storage?.persist?.().catch(() => false)
  })
}

/** The last list passed to cacheImages. */
let imagesToCache: string[] = []

/** Asks the service worker to fetch and keep these stored images, so that
 * they are on the device before anything shows them. Anything already cached
 * is skipped, so repeating the same list is cheap. */
export async function cacheImages(urls: string[]) {
  imagesToCache = urls
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || urls.length === 0) return
  // On a first visit the worker is still installing; `ready` waits for it.
  const registration = await navigator.serviceWorker.ready
  registration.active?.postMessage({ type: 'cache-images', urls })
}

/** The copy of an image that is stored on this device, or null if there is
 * none. It is read without requesting the image, because the service worker
 * stores every image that is requested. Undefined when the page has no service
 * worker: in development, for example. */
export async function readStoredImage(url: string): Promise<Blob | null | undefined> {
  if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) return undefined
  const stored = await caches.match(url, { cacheName: IMAGES_CACHE })
  return stored ? stored.blob() : null
}

/** Drops the cached images, so the next account to sign in on this device
 * does not get the previous one's covers served from it. */
export async function clearImageCache() {
  if (!('caches' in window)) return
  await caches.delete(IMAGES_CACHE)
}

/** Removes the service worker from the device, with all its caches. If only the
 * caches were deleted, the worker would still be installed on the next page
 * load, and the app's own files would never be stored again. */
export async function removeServiceWorker() {
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    const registration = await navigator.serviceWorker.getRegistration()
    await registration?.unregister()
  }
  if (!('caches' in window)) return
  const names = await caches.keys()
  await Promise.all(names.filter((name) => name.startsWith('gamelog-')).map((name) => caches.delete(name)))
}
