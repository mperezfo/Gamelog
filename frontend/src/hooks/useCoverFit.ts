import { useCallback, useEffect, useState } from 'react'

import { coverFitStyle } from '../lib/cover'
import type { Game } from '../types/game'

/** The crop of a cover in a box of a shape far from the portrait crop's (see
 * coverFitStyle), such as a wide card, or any shape at all. Spread it on the
 * CoverImage: it reads the image's shape once it is in, and the box's then
 * and whenever it changes. */
export function useCoverFit(game: Pick<Game, 'cover_focal_x' | 'cover_focal_y' | 'cover_zoom'>) {
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [boxAspect, setBoxAspect] = useState(1)

  const onLoad = useCallback((image: HTMLImageElement) => {
    setImage(image)
    // Now rather than by the observer, which would show it uncropped first.
    setBoxAspect(image.clientWidth / image.clientHeight)
  }, [])

  useEffect(() => {
    if (!image) return
    const observer = new ResizeObserver(() => setBoxAspect(image.clientWidth / image.clientHeight))
    observer.observe(image)
    return () => observer.disconnect()
  }, [image])

  return {
    onLoad,
    style: image?.naturalHeight ? coverFitStyle(game, image.naturalWidth / image.naturalHeight, boxAspect) : undefined,
  }
}
