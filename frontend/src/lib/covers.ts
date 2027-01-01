/** `gamelog.covers()`: finds the covers on the screen, and the file that each
 * one shows. */

import { info, warn } from './console'
import { formatSize } from './format'
import { height, visiblePart, width } from './geometry'
import type { Mark, PageMarks } from './marksCanvas'
import { readStoredImage } from './serviceWorker'

/** How much larger than its file a cover can be drawn before it counts as
 * blurry. Below this, the difference is hard to see. */
const STRETCH_LIMIT = 1.1

/** The smallest box in which the text of a mark fits. */
const ROOM = { width: 84, height: 48 }

interface File {
  /** Undefined when the size is not known. */
  bytes?: number
  /** Whether it is stored on this device, so that it can be shown without a
   * connection. Undefined when the page has no service worker to store it: in
   * development, for example. */
  stored?: boolean
}

interface Cover extends Mark {
  image: HTMLImageElement
  /** The title of its game. */
  title: string
}

/** The files read so far, by their URL. */
const files = new Map<string, File>()

/** The blurry covers that have already been logged, by the path of their
 * image. */
const logged = new Set<string>()

/** True while `report` prepares its first line, which has to come before the
 * blurry covers. */
let counting = false

export const covers: PageMarks = {
  *find(redraw) {
    for (const cover of findCovers()) {
      yield cover
      if (cover) {
        void readFile(cover.image.currentSrc).then((changed) => {
          if (changed) redraw()
          if (!counting) logIfBlurry(cover)
        })
      }
    }
  },

  async report() {
    counting = true
    logged.clear()
    const images = [...findCovers()].flatMap((cover) => cover?.image ?? [])
    await Promise.all(images.map((image) => readFile(image.currentSrc)))
    counting = false

    // The page may have changed meanwhile.
    const found = [...findCovers()].filter((cover) => cover !== null)
    if (found.length === 0) {
      info('There are no covers on the screen')
      return
    }
    const shown = [...new Set(found.map(({ image }) => image.currentSrc))].map((url) => files.get(url))
    const stored = found.filter(({ image }) => files.get(image.currentSrc)?.stored).length
    info('Showing the details of the covers', {
      covers: found.length,
      size: formatSize(shown.reduce((total, file) => total + (file?.bytes ?? 0), 0)),
      blurry: found.filter(({ problem }) => problem).length,
      ...(shown.some((file) => file?.stored !== undefined) ? { stored } : {}),
    })
    found.forEach(logIfBlurry)
  },
}

/** Logs a blurry cover, once: the same image can be on the screen several
 * times, and in several sizes. */
function logIfBlurry({ image, title, problem }: Cover) {
  const [path] = image.currentSrc.split('?')
  if (!problem || logged.has(path)) return
  logged.add(path)
  const bytes = files.get(image.currentSrc)?.bytes
  warn('Blurry cover', { game: title, dimensions: dimensions(image), ...(bytes ? { size: formatSize(bytes) } : {}) })
}

/** Finds the covers on the screen. The elements that hold one have the title of
 * its game in `data-cover`. Covers without an image, or whose image is still
 * loading, are left out. */
function* findCovers(): Generator<Cover | null> {
  for (const slot of document.querySelectorAll<HTMLElement>('[data-cover]')) {
    const image = shownImage(slot)
    const rect = image && visiblePart(slot)
    if (!rect) {
      yield null
      continue
    }
    const stretch = stretchOf(image, slot)
    yield {
      image,
      title: slot.dataset.cover ?? '',
      rect,
      text: width(rect) >= ROOM.width && height(rect) >= ROOM.height ? describe(image) : undefined,
      problem: stretch > STRETCH_LIMIT ? `stretched ${stretch.toFixed(1)}×` : undefined,
    }
  }
}

/** Returns the image that a slot shows, or undefined if there is none. A slot
 * can hold several images on top of each other, each one sharper than the one
 * below. While any of them is loading, this also returns undefined: the slot
 * then shows a smaller image, which looks blurry for a moment. */
function shownImage(slot: HTMLElement): HTMLImageElement | undefined {
  const images = [...slot.querySelectorAll('img')]
  if (images.some((image) => !image.complete)) return undefined
  return images.findLast((image) => image.naturalWidth > 0)
}

/** How many times larger than its file an image is drawn, in device pixels. The
 * image fills its box, so the side that is stretched the most decides the
 * result. The zoom of the crop counts. The zoom of the cover viewer, which
 * scales the whole slot, does not: any image looks blurry when it is enlarged
 * enough. */
function stretchOf(image: HTMLImageElement, slot: HTMLElement): number {
  const box = image.getBoundingClientRect()
  const scale = slot.getBoundingClientRect().width / slot.offsetWidth
  const stretch = Math.max(box.width / image.naturalWidth, box.height / image.naturalHeight)
  return (stretch / scale) * window.devicePixelRatio
}

function dimensions({ naturalWidth, naturalHeight }: HTMLImageElement): string {
  return `${naturalWidth} × ${naturalHeight}`
}

function describe(image: HTMLImageElement): string[] {
  const { bytes, stored } = files.get(image.currentSrc) ?? {}
  return [
    dimensions(image),
    ...(bytes ? [formatSize(bytes)] : []),
    ...(stored === undefined ? [] : [stored ? 'stored' : 'not stored']),
  ]
}

/** Finds the size of an image's file and whether the file is stored, and returns
 * whether either of them has changed since the last time. A file that was not
 * stored is checked again, because it may have been stored since then. */
async function readFile(url: string): Promise<boolean> {
  const before = files.get(url)
  if (before && before.stored !== false) return false
  const copy = await readStoredImage(url)
  const file: File = {
    bytes: copy?.size ?? sizeInTimings(url) ?? (copy === undefined ? await downloadedSize(url) : undefined),
    stored: copy === undefined ? undefined : copy !== null,
  }
  files.set(url, file)
  return file.bytes !== before?.bytes || file.stored !== before?.stored
}

/** The size that the browser recorded when it loaded the image. It is missing
 * when the browser already had the image in memory. */
function sizeInTimings(url: string): number | undefined {
  const entries = performance.getEntriesByName(url) as PerformanceResourceTiming[]
  return entries.findLast((entry) => entry.encodedBodySize > 0)?.encodedBodySize
}

/** Reads the image again, from the browser's cache. An image from another site
 * cannot be read. */
async function downloadedSize(url: string): Promise<number | undefined> {
  try {
    return (await (await fetch(url, { cache: 'force-cache' })).blob()).size
  } catch {
    return undefined
  }
}
