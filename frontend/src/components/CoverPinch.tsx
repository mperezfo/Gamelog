import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

import { apart, between, type Fingers, type Point } from '../hooks/usePinch'
import { keepTouch } from '../lib/keepTouch'
import { isPageCovered } from '../lib/keyboard'
import { LAYER_MS } from '../lib/motion'
import { useGames } from '../queries/useGames'
import { useOriginalSize } from '../queries/useImages'
import { CoverViewer } from './CoverViewer'

/** How far two fingers move, in pixels, before it is clear whether they
 * spread. */
const SLOP = 8

/** The cover at the first of these points that has one. It may be under
 * something else: Next up's is under a button. */
function coverAt(points: Point[]): HTMLElement | null {
  for (const { x, y } of points) {
    const cover = document.elementsFromPoint(x, y).find((element) => element.matches('[data-cover-of]'))
    if (cover) return cover as HTMLElement
  }
  return null
}

/**
 * Shows a cover of the page over the whole screen when two fingers spread
 * over it (see CoverViewer). Only for the installed app: in a browser, that
 * zooms the page.
 *
 * The fingers may land on two different covers, and the one between them
 * opens. A cover drawn by the app does not open.
 *
 * There is one of this for all covers, as a page can have hundreds. Each
 * cover says which game it is of in `data-cover-of` (see CoverImage).
 */
export function CoverPinch() {
  const games = useGames().data
  const fingersRef = useRef<Fingers>(new Map())
  const coverRef = useRef<HTMLElement>(null)
  const [viewing, setViewing] = useState<{ url: string; title: string; aspect: number } | null>(null)
  const size = useOriginalSize(viewing?.url ?? '').data

  useEffect(() => {
    // The pinch goes on in the viewer. The page still gets its touches, and
    // would scroll with them.
    if (viewing) return keepTouch(document.getElementById('root')!)
    const fingers = fingersRef.current
    // Two fingers on a cover, until it is clear what they do.
    let pinch: { cover: HTMLElement; spread: number; middle: Point } | null = null

    function handleDown(event: PointerEvent) {
      if (event.pointerType !== 'touch') return
      if (event.isPrimary) fingers.clear()
      fingers.set(event.pointerId, { x: event.clientX, y: event.clientY })
      pinch = null
      if (fingers.size !== 2 || isPageCovered()) return
      const [first, second] = fingers.values()
      const middle = between(first, second)
      const cover = coverAt([middle, first, second])
      if (cover) pinch = { cover, spread: apart(first, second), middle }
    }
    function handleMove(event: PointerEvent) {
      const finger = fingers.get(event.pointerId)
      if (finger) Object.assign(finger, { x: event.clientX, y: event.clientY })
    }
    function handleEnd(event: PointerEvent) {
      if (fingers.delete(event.pointerId)) pinch = null
    }
    // Not on `pointermove`, which comes for one finger at a time: here both
    // are up to date.
    function handleTouchMove(event: TouchEvent) {
      if (!pinch) return
      const [first, second] = fingers.values()
      const grown = apart(first, second) - pinch.spread
      const moved = apart(between(first, second), pinch.middle)
      if (grown > SLOP && grown >= moved) open(pinch.cover)
      else if (grown < -SLOP || moved > SLOP) pinch = null
      // The page does not scroll meanwhile.
      if (pinch && event.cancelable) event.preventDefault()
    }
    function open(cover: HTMLElement) {
      const image = cover.querySelector('img')
      const game = games?.find(({ id }) => id === Number(cover.dataset.coverOf))
      if (!game?.cover_image_url || !image?.naturalWidth) {
        pinch = null
        return
      }
      coverRef.current = cover
      const { title, cover_image_url: url } = game
      // At once: the fingers are the viewer's from here on.
      flushSync(() => setViewing({ url, title, aspect: image.naturalWidth / image.naturalHeight }))
    }

    document.addEventListener('pointerdown', handleDown, true)
    document.addEventListener('pointermove', handleMove, true)
    document.addEventListener('pointerup', handleEnd, true)
    document.addEventListener('pointercancel', handleEnd, true)
    document.addEventListener('touchmove', handleTouchMove, { passive: false })
    return () => {
      document.removeEventListener('pointerdown', handleDown, true)
      document.removeEventListener('pointermove', handleMove, true)
      document.removeEventListener('pointerup', handleEnd, true)
      document.removeEventListener('pointercancel', handleEnd, true)
      document.removeEventListener('touchmove', handleTouchMove)
    }
  }, [viewing, games])

  // The cover leaves its place while the viewer has it. Set by hand, or every
  // cover would have to check whether it is the one.
  useLayoutEffect(() => {
    const cover = coverRef.current
    if (!viewing || !cover) return
    cover.style.visibility = 'hidden'
    return () => {
      cover.style.visibility = ''
      // The marks over it come back, which the viewer does not show.
      for (const mark of cover.querySelectorAll(':scope > :not(img)')) mark.animate([{ opacity: 0 }, {}], LAYER_MS)
    }
  }, [viewing])

  if (!viewing) return null
  return (
    <CoverViewer
      url={viewing.url}
      aspect={viewing.aspect}
      size={size ? `${size.w} × ${size.h}` : null}
      fileName={viewing.title}
      fromRef={coverRef}
      pinched
      fingersRef={fingersRef}
      onClosed={() => setViewing(null)}
    />
  )
}
