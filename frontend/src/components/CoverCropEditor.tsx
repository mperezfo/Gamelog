import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'

import { useCloseWatcher } from '../hooks/useCloseWatcher'
import { MIN_ZOOM, useCrop, windowSize, type Box, type Point } from '../hooks/useCrop'
import { PORTRAIT_ASPECT, clamp, coverFit, imageUrl } from '../lib/cover'
import { CropControls } from './CropControls'

/** The most the server takes, too: the API, the import and the database each
 * check it. */
const MAX_ZOOM = 3

/** The image going from the banner to its place here, and back: longer than
 * the app's other motion, since it crosses the whole box. */
const ENTER_MS = 350
const LEAVE_MS = 250
const EASE = 'cubic-bezier(0.3, 0, 0.1, 1)'

interface Crop {
  focalX: number | null
  focalY: number | null
  zoom: number | null
}

/** What is saved in place of the crop's centre: how far it has gone along
 * the room it has to move, on each axis. */
function focalOf(centre: Point, size: Point): Point {
  const along = (at: number, length: number) => (length < 1 ? clamp((at - length / 2) / (1 - length), 0, 1) : 0.5)
  return { x: along(centre.x, size.x), y: along(centre.y, size.y) }
}

function centreOf({ focalX, focalY, zoom }: Crop, aspect: number): Point {
  const size = windowSize(aspect, PORTRAIT_ASPECT, zoom ?? MIN_ZOOM)
  return { x: (1 - size.x) * (focalX ?? 0.5) + size.x / 2, y: (1 - size.y) * (focalY ?? 0.5) + size.y / 2 }
}

/** Where the banner under the editor shows the image: see CoverImageField,
 * which draws it a pixel larger than its box on every side. */
function bannerImage(crop: Crop, aspect: number, box: { width: number; height: number }): Box {
  const at = coverFit(
    { cover_focal_x: crop.focalX, cover_focal_y: crop.focalY, cover_zoom: crop.zoom },
    aspect,
    box.width / box.height,
  ) ?? { x: 0.5, y: 0 }
  const room = { width: box.width + 2, height: box.height + 2 }
  const width = Math.max(room.width, room.height * aspect)
  const height = width / aspect
  return { left: (room.width - width) * at.x - 1, top: (room.height - height) * at.y - 1, width, height }
}

interface CoverCropEditorProps {
  /** The cover's image, and its shape: width / height. */
  src: string
  aspect: number
  crop: Crop
  /** Told of the crop as it moves, not only once Done: saving the game with
   * the editor open saves it too. Cancel gives back the one it opened with. */
  onChange: (crop: Crop) => void
  /** It has gone back to the banner, whether saved or not. */
  onClosed: () => void
  /** The whole image, which it opens from and goes back to in place of the
   * banner (see CoverSheet). */
  wholeRef?: RefObject<HTMLElement | null>
}

/**
 * The cover's crop, picked over the banner, in the same box: the image pulls
 * back until a frame the card's shape, in the middle, holds what the card
 * will show. The frame stays, and the image moves under it like a map: it is
 * dragged, or moved with the arrow keys, and the slider, the wheel or a
 * pinch make it larger around what is framed.
 */
export function CoverCropEditor({ src, aspect, crop, onChange, onClosed, wholeRef }: CoverCropEditorProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const imageRef = useRef<HTMLImageElement>(null)
  const [leaving, setLeaving] = useState(false)
  const [before] = useState(crop)
  const cropping = useCrop({
    aspect,
    frameAspect: PORTRAIT_ASPECT,
    maxZoom: MAX_ZOOM,
    start: { centre: centreOf(before, aspect), zoom: before.zoom ?? MIN_ZOOM },
  })
  const { measured, image, frame, centre, size, zoom } = cropping

  const focal = focalOf(centre, size)
  // As the server keeps it.
  const rounded = Number(zoom.toFixed(2))
  // In the middle and whole is how a cover with no crop shows.
  const x = cropping.moved ? focal.x : null
  const y = cropping.moved ? focal.y : null
  const z = cropping.moved && rounded !== MIN_ZOOM ? rounded : null

  // The same crop worked out again can differ by a hair, which would count as
  // a change to the game.
  const [opened] = useState({ x, y, z })
  useEffect(() => {
    const same = x === opened.x && y === opened.y && z === opened.z
    onChange(same ? before : { focalX: x, focalY: y, zoom: z })
    // Only as the crop moves.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [x, y, z])

  /** Moves the image between its place here and the one the banner has for
   * it with a crop. */
  function moveImage(from: Crop, back: boolean): Animation | undefined {
    const root = rootRef.current!
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let at = bannerImage(from, aspect, { width: root.clientWidth, height: root.clientHeight })
    if (wholeRef?.current) {
      const box = root.getBoundingClientRect()
      const whole = wholeRef.current.getBoundingClientRect()
      at = { left: whole.left - box.left, top: whole.top - box.top, width: whole.width, height: whole.height }
    }
    const there = `translate(${at.left - image.left}px, ${at.top - image.top}px) scale(${at.width / image.width})`
    return imageRef.current!.animate(
      { transform: back ? ['none', there] : [there, 'none'] },
      { duration: back ? LEAVE_MS : ENTER_MS, easing: EASE, fill: back ? 'forwards' : 'none' },
    )
  }

  useLayoutEffect(() => {
    if (!measured) return
    const animation = moveImage(before, false)
    cropping.areaRef.current!.focus({ preventScroll: true })
    return () => animation?.cancel()
    // Once, as it opens.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [measured])

  function leave(next: Crop) {
    if (leaving) return
    setLeaving(true)
    const animation = moveImage(next, true)
    if (animation) animation.onfinish = onClosed
    else onClosed()
  }

  function cancel() {
    onChange(before)
    leave(before)
  }

  // A phone's Back leaves the crop alone, as Escape does.
  useCloseWatcher(!leaving, cancel)

  // Once the image is nearly in its place.
  const fade = leaving ? 'opacity-0 transition-opacity duration-150' : 'animate-[gl-appear_200ms_ease-out_150ms_both] motion-reduce:animate-none'

  return (
    <div
      ref={rootRef}
      // Escape leaves the crop as it was, and the panel open.
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        cancel()
      }}
      inert={leaving}
      className={`absolute inset-0 flex flex-col overflow-hidden rounded-control ${wholeRef ? '' : 'bg-sunken'}`}
    >
      <div
        {...cropping.areaProps}
        // A drag here is the crop's, not the game panel's swipe to close.
        data-own-drag=""
        className="group/crop relative min-h-0 flex-1 touch-none cursor-grab outline-none select-none active:cursor-grabbing"
      >
        {measured && (
          <>
            <img
              ref={imageRef}
              src={imageUrl(src, 'lg')}
              alt=""
              draggable={false}
              // In the same frame the editor covers the banner.
              decoding="sync"
              className={`pointer-events-none absolute max-w-none origin-top-left ${cropping.glide}`}
              style={image}
            />
            <div
              className={`pointer-events-none absolute rounded-control border-[1.5px] border-white shadow-[0_0_0_9999px_rgb(0_0_0/0.55)] group-focus-visible/crop:border-accent ${fade}`}
              style={frame}
            />
          </>
        )}
      </div>

      <CropControls crop={cropping} maxZoom={MAX_ZOOM} onCancel={cancel} onDone={() => leave(crop)} className={fade} />
    </div>
  )
}
