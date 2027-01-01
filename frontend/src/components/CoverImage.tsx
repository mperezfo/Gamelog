import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react'

import { useImageRetry } from '../hooks/useImageRetry'
import { imageUrl, type ImageSize } from '../lib/cover'
import { smallCover } from '../lib/coverMemory'
import { CoverOverlay } from './CoverOverlay'
import { GeneratedCover, type CoverSubject } from './GeneratedCover'
import { ImageIcon } from './icons'

interface CoverImageProps {
  /** The stored path (or any other URL), or nothing for a game without a
   * cover. */
  url: string | null | undefined
  /** The game it is the cover of, to draw one while there is no image. */
  game?: CoverSubject
  /** That game's id, for a cover large enough to pinch (see CoverPinch). */
  gameId?: number
  size: ImageSize
  /** For a slot with the title right below it: a cover drawn with nothing
   * else to show has the title's initial instead of the title again. */
  titled?: boolean
  /** The slot itself: its size, radius and background. */
  className?: string
  /** Added to the image, or to the cover drawn in its place, such as
   * UNRELEASED_IMAGE. */
  imageClassName?: string
  /** The image's crop, from coverFocalStyle. */
  style?: CSSProperties
  /** Sized to the slot: a row icon wants a smaller glyph than a poster. */
  iconClassName?: string
  /** Defers the download until the slot nears the viewport. */
  lazy?: boolean
  /** Darkens the edges of the image (see CoverOverlay). */
  overlay?: boolean
  /** Called with the image once it has loaded, to read its size: with the
   * small copy first, if it is in memory. */
  onLoad?: (image: HTMLImageElement) => void
  /** Drawn over the slot, such as a mark in a corner. */
  children?: ReactNode
  /** False for one of a long list that is nowhere near the screen (see
   * useNearItems): the slot alone, with nothing in it. */
  near?: boolean
}

/** How long an image can keep its slot waiting on screen and still show
 * at once, in ms: the service worker's answers are not instant like the
 * browser's own memory cache, but they are far quicker than the network. */
const QUICK_MS = 60

/** When each slot came into view, for the images still on their way. One
 * observer is shared by every cover on the page. */
const inView = new WeakMap<Element, number>()
let viewObserver: IntersectionObserver | undefined

function observeView(slot: Element): () => void {
  viewObserver ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting && !inView.has(entry.target)) inView.set(entry.target, entry.time)
    }
  })
  viewObserver.observe(slot)
  return () => viewObserver?.unobserve(slot)
}

/**
 * A slot for a game's cover art, filled by the image once it has loaded.
 *
 * With no image to show (a game with no cover, or an image that failed:
 * offline and never kept on this device, say) the app draws a cover of its own
 * for the game (see GeneratedCover). An image that failed is retried when the
 * server can be reached (see useImageRetry). While an image is on its way, the
 * slot shows a picture glyph instead of an empty box, so it reads as an image
 * that is missing rather than as a gap in the layout.
 *
 * The image is drawn a pixel larger than the slot on every side, which the
 * slot clips. Some cover files carry a thin light frame of their own, and at
 * thumbnail size it showed as a hairline around the art; a pixel of a cover's
 * edge is never missed.
 *
 * A cover whose small copy is in memory (see coverMemory) shows it from the
 * first frame, and the sharp one covers it as soon as it is ready. The rest of
 * this is for the others, such as every cover on a first visit.
 *
 * An image that keeps its slot waiting on screen fades in as it arrives; one
 * that arrives at once (from a cache, most of them after the first visit) or
 * before its slot is scrolled into view simply shows, so a page that opens
 * instantly does not flicker. What counts is the wait on screen rather than
 * how long the download took, which the browser may not know: there is no
 * telling when a lazy image starts to download, and throttling, such as that
 * of the developer tools, may not show in its timings.
 */
export function CoverImage({ gameId, className = '', near = true, children, ...picture }: CoverImageProps) {
  const slotRef = useRef<HTMLSpanElement>(null)
  return (
    <span
      ref={slotRef}
      data-cover-of={gameId}
      className={`relative flex shrink-0 items-center justify-center overflow-hidden text-ink-faint ${className}`}
    >
      {near && <Picture slotRef={slotRef} {...picture} />}
      {near && children}
    </span>
  )
}

/** What fills the slot. */
function Picture({
  slotRef,
  url,
  game,
  size,
  titled = false,
  imageClassName = '',
  style,
  iconClassName = 'size-4',
  lazy = true,
  overlay = true,
  onLoad,
}: Omit<CoverImageProps, 'gameId' | 'className' | 'near' | 'children'> & { slotRef: RefObject<HTMLSpanElement | null> }) {
  const src = url ? imageUrl(url, size) : null
  const small = url ? smallCover(url) : null
  // Keyed by source, so a slot reused for another cover starts over.
  const [outcome, setOutcome] = useState<{ src: string; loaded: boolean; fade: boolean } | null>(null)
  const loaded = outcome?.src === src && outcome.loaded
  const failed = outcome?.src === src && !outcome.loaded
  // Without a fade, which would show the empty slot under the image.
  useImageRetry(failed ? src : null, () => src && setOutcome({ src, loaded: true, fade: false }))
  // Whether the image element was complete already when it appeared.
  const completeAtMount = useRef(false)
  // Stable, so that it runs when an image element appears (a new source is
  // a new element, see its key) and not again on every render.
  const imageRef = useCallback((image: HTMLImageElement | null) => {
    if (image) completeAtMount.current = image.complete && image.naturalWidth > 0
  }, [])
  const waiting = Boolean(src) && !small && !loaded && !failed
  const drawn = !src || (failed && !small) ? game : undefined
  const imageClass = 'absolute -top-px -left-px h-[calc(100%+2px)] w-[calc(100%+2px)] max-w-none object-cover'
  useEffect(() => {
    const slot = slotRef.current
    if (!waiting || !slot) return
    inView.delete(slot)
    return observeView(slot)
  }, [slotRef, waiting, src])

  // The small copy is already in memory, so `onLoad` is called before the
  // first frame instead of on its load event. A crop that depends on the
  // image's shape is then right from the start.
  const smallRef = useRef<HTMLImageElement>(null)
  useLayoutEffect(() => {
    if (small && smallRef.current) onLoad?.(smallRef.current)
  }, [small, onLoad])

  /** Whether the image kept its slot waiting on screen long enough to be
   * seen arriving. */
  function keptWaiting(): boolean {
    if (completeAtMount.current || !slotRef.current) return false
    const since = inView.get(slotRef.current)
    return since !== undefined && performance.now() - since >= QUICK_MS
  }

  return (
    <>
      {/* While the image is on its way the glyph only fades in late, so a
          cover coming from the cache does not flash it on every load. */}
      {!loaded && !small && !drawn && <ImageIcon className={`${iconClassName} ${waiting ? 'appear-late' : ''}`} />}
      {drawn && <GeneratedCover game={drawn} small={size === 'sm'} titled={titled} className={imageClassName} />}
      {/* Both images share one box, so that an image that lets the page show
          through (UNRELEASED_IMAGE) does not let the other image show through
          too. */}
      {src && (small || !failed) && (
        <span data-cover={game?.title} className={`absolute inset-0 ${imageClassName}`}>
          {small && (
            <img ref={smallRef} src={small} alt="" decoding="sync" draggable={false} className={imageClass} style={style} />
          )}
          {src !== small && !failed && (
            <img
              key={src}
              ref={imageRef}
              src={src}
              alt=""
              loading={lazy ? 'lazy' : undefined}
              decoding="async"
              draggable={false}
              onLoad={(event) => {
                setOutcome({ src, loaded: true, fade: !small && keptWaiting() })
                onLoad?.(event.currentTarget)
              }}
              onError={() => setOutcome({ src, loaded: false, fade: false })}
              // The transition only goes on once the image is known to need
              // it: one from a cache goes from hidden to shown in one step.
              className={`${imageClass} ${outcome?.fade ? 'transition-opacity duration-150 ease-out motion-reduce:transition-none' : ''}`}
              // Hidden until it has loaded: otherwise, part of it would show
              // while it is still arriving.
              style={loaded ? style : { ...style, opacity: 0 }}
            />
          )}
        </span>
      )}
      {(loaded || small) && overlay && <CoverOverlay />}
    </>
  )
}
