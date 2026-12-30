import { imageUrl } from './cover'

/** The small copies of the covers, by their URL, kept loaded for as long as
 * the app is open. A browser shows an image it has in memory in the very
 * frame its element is drawn; one it reads from the disk, which is where the
 * rest of the covers are, comes a few frames later. They are about 11 kB
 * each. */
const kept = new Map<string, HTMLImageElement>()

/** The last list passed to keepSmallCovers. */
let wanted = new Set<string>()

/** How many load at a time, for what is on the screen to come first. */
const AT_ONCE = 8

/** Loads the small copies of these covers, a few at a time and while nothing
 * else needs doing, and keeps them. Any other is let go: an empty list, for
 * an account that signs out, leaves none. */
export async function keepSmallCovers(covers: string[]) {
  // Only the images this server stores have a small copy.
  const urls = new Set(covers.map((cover) => imageUrl(cover, 'sm')).filter((url, i) => url !== covers[i]))
  wanted = urls
  for (const url of kept.keys()) if (!urls.has(url)) kept.delete(url)
  const missing = [...urls].filter((url) => !kept.has(url))
  for (let from = 0; from < missing.length; from += AT_ONCE) {
    await idle()
    // Another list has taken the place of this one.
    if (wanted !== urls) return
    await Promise.all(missing.slice(from, from + AT_ONCE).map(load))
  }
}

/** The URL of a cover's small copy, if it is in memory. */
export function smallCover(cover: string): string | null {
  const url = imageUrl(cover, 'sm')
  return kept.has(url) ? url : null
}

/** Loads a small copy, and keeps it if it is still wanted by then. */
function load(url: string): Promise<void> {
  return new Promise((resolve) => {
    const image = new Image()
    image.fetchPriority = 'low'
    image.onload = () => {
      if (wanted.has(url)) kept.set(url, image)
      resolve()
    }
    // The slots that show it find that out for themselves.
    image.onerror = () => resolve()
    image.src = url
  })
}

/** Safari has no requestIdleCallback. */
function idle(): Promise<unknown> {
  return new Promise((resolve) => {
    if ('requestIdleCallback' in window) requestIdleCallback(resolve, { timeout: 1000 })
    else setTimeout(resolve, 100)
  })
}
