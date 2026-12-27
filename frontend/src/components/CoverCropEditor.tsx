import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'

import { PORTRAIT_ASPECT, clamp, coverFit, cropSize, imageUrl } from '../lib/cover'
import { Button } from './Button'

const MIN_ZOOM = 1
const MAX_ZOOM = 3

/** How far an arrow key moves the crop, as a share of the image, and with
 * Shift. */
const STEP = 0.01
const LONG_STEP = 0.05

/** How much of the wheel doubles the zoom. A pinch on a trackpad comes as a
 * wheel with Ctrl, of much smaller steps. */
const WHEEL_DOUBLES = 700
const PINCH_DOUBLES = 70

/** Around the frame, in pixels. */
const MARGIN = 12

/** The image going from the banner to its place here, and back: longer than
 * the app's other motion, since it crosses the whole box. */
const ENTER_MS = 350
const LEAVE_MS = 250
const EASE = 'cubic-bezier(0.3, 0, 0.1, 1)'

/** Shares of the image, from 0 to 1, or pixels. */
interface Point {
  x: number
  y: number
}

interface Box {
  left: number
  top: number
  width: number
  height: number
}

interface Crop {
  focalX: number | null
  focalY: number | null
  zoom: number | null
}

/** The crop's size at `zoom`, for an image of this shape. */
function windowSize(aspect: number, zoom: number): Point {
  const { width, height } = cropSize({ w: aspect, h: 1 })
  return { x: width / aspect / zoom, y: height / zoom }
}

/** As near to `centre` as the crop's centre can be. */
function keepInside(centre: Point, size: Point): Point {
  return {
    x: clamp(centre.x, size.x / 2, 1 - size.x / 2),
    y: clamp(centre.y, size.y / 2, 1 - size.y / 2),
  }
}

/** What is saved in place of the crop's centre: how far it has gone along
 * the room it has to move, on each axis. */
function focalOf(centre: Point, size: Point): Point {
  const along = (at: number, length: number) => (length < 1 ? clamp((at - length / 2) / (1 - length), 0, 1) : 0.5)
  return { x: along(centre.x, size.x), y: along(centre.y, size.y) }
}

function centreOf({ focalX, focalY, zoom }: Crop, aspect: number): Point {
  const size = windowSize(aspect, zoom ?? MIN_ZOOM)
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
  onSave: (crop: Crop) => void
  /** It has gone back to the banner, whether saved or not. */
  onClosed: () => void
}

/**
 * The cover's crop, picked over the banner, in the same box: the image pulls
 * back until a frame the card's shape, in the middle, holds what the card
 * will show. The frame stays, and the image moves under it like a map: it is
 * dragged, or moved with the arrow keys, and the slider, the wheel or a
 * pinch make it larger around what is framed.
 */
export function CoverCropEditor({ src, aspect, crop, onSave, onClosed }: CoverCropEditorProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const areaRef = useRef<HTMLDivElement>(null)
  const imageRef = useRef<HTMLImageElement>(null)
  const [room, setRoom] = useState<{ width: number; height: number } | null>(null)
  const [zoom, setZoom] = useState(crop.zoom ?? MIN_ZOOM)
  // Where the crop was put. Near an edge it stays inside the image, and
  // zooming in takes it back to where it was put.
  const [target, setTarget] = useState<Point>(() => centreOf(crop, aspect))
  // Whether it goes to its next place gradually, as Reset does: a drag, the
  // slider and the wheel already take it there bit by bit.
  const [gliding, setGliding] = useState(false)
  const [leaving, setLeaving] = useState(false)

  const size = windowSize(aspect, zoom)
  const centre = keepInside(target, size)
  const focal = focalOf(centre, size)

  // In pixels, within the area over the controls.
  let image: Box = { left: 0, top: 0, width: 0, height: 0 }
  let frame: Box = image
  if (room) {
    const width = Math.min(room.width - 2 * MARGIN, (room.height - 2 * MARGIN) * PORTRAIT_ASPECT)
    const height = width / PORTRAIT_ASPECT
    frame = { left: (room.width - width) / 2, top: (room.height - height) / 2, width, height }
    const whole = { width: width / size.x, height: height / size.y }
    image = {
      left: frame.left - (centre.x - size.x / 2) * whole.width,
      top: frame.top - (centre.y - size.y / 2) * whole.height,
      ...whole,
    }
  }

  useLayoutEffect(() => {
    const area = areaRef.current!
    const measure = () => setRoom({ width: area.clientWidth, height: area.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    return () => observer.disconnect()
  }, [])

  /** Moves the image between its place here and the one the banner has for
   * it with a crop. */
  function moveImage(from: Crop, back: boolean): Animation | undefined {
    const root = rootRef.current!
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const banner = bannerImage(from, aspect, { width: root.clientWidth, height: root.clientHeight })
    const there = `translate(${banner.left - image.left}px, ${banner.top - image.top}px) scale(${banner.width / image.width})`
    return imageRef.current!.animate(
      { transform: back ? ['none', there] : [there, 'none'] },
      { duration: back ? LEAVE_MS : ENTER_MS, easing: EASE, fill: back ? 'forwards' : 'none' },
    )
  }

  const measured = room !== null
  useLayoutEffect(() => {
    if (!measured) return
    const animation = moveImage(crop, false)
    areaRef.current!.focus({ preventScroll: true })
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

  function save() {
    // As the server keeps it.
    const rounded = Number(zoom.toFixed(2))
    const next = { focalX: focal.x, focalY: focal.y, zoom: rounded === MIN_ZOOM ? null : rounded }
    onSave(next)
    leave(next)
  }

  function zoomBy(factor: number) {
    setGliding(false)
    setZoom((current) => clamp(current * factor, MIN_ZOOM, MAX_ZOOM))
  }

  // Not React's onWheel, which cannot hold back the scroll under it.
  useEffect(() => {
    const area = areaRef.current!
    function handleWheel(event: WheelEvent) {
      event.preventDefault()
      zoomBy(2 ** (-event.deltaY / (event.ctrlKey ? PINCH_DOUBLES : WHEEL_DOUBLES)))
    }
    area.addEventListener('wheel', handleWheel, { passive: false })
    return () => area.removeEventListener('wheel', handleWheel)
  }, [])

  // The pointers down, one to drag or two to pinch.
  const pointers = useRef(new Map<number, Point>())

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || pointers.current.size === 2) return
    event.currentTarget.setPointerCapture(event.pointerId)
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    // From where it is seen to be, which near an edge is not where it was put.
    setTarget(centre)
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const from = pointers.current.get(event.pointerId)
    if (!from) return
    const to = { x: event.clientX, y: event.clientY }
    pointers.current.set(event.pointerId, to)
    const other = Array.from(pointers.current).find(([id]) => id !== event.pointerId)?.[1]
    if (other) {
      const apart = (point: Point) => Math.hypot(point.x - other.x, point.y - other.y)
      zoomBy(apart(to) / Math.max(apart(from), 1))
      return
    }
    if (to.x === from.x && to.y === from.y) return
    setGliding(false)
    setTarget((at) => ({
      x: at.x - (to.x - from.x) / image.width,
      y: at.y - (to.y - from.y) / image.height,
    }))
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    if (pointers.current.delete(event.pointerId)) setTarget((at) => keepInside(at, size))
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? LONG_STEP : STEP
    const [x, y] = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key] ?? []
    if (x === undefined || y === undefined) return
    event.preventDefault()
    setGliding(false)
    setTarget({ x: centre.x + x, y: centre.y + y })
  }

  const moved = zoom !== MIN_ZOOM || Math.abs(focal.x - 0.5) > 0.005 || Math.abs(focal.y - 0.5) > 0.005
  const glide = gliding ? 'transition-[left,top,width,height] duration-200 ease-out motion-reduce:transition-none' : ''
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
        leave(crop)
      }}
      inert={leaving}
      className="absolute inset-0 flex flex-col overflow-hidden rounded-control bg-sunken"
    >
      <div
        ref={areaRef}
        role="group"
        aria-label="Crop: the arrow keys move it"
        tabIndex={0}
        // A drag here is the crop's, not the game panel's swipe to close.
        data-own-drag=""
        className="group/crop relative min-h-0 flex-1 touch-none cursor-grab outline-none select-none active:cursor-grabbing"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
      >
        {room && (
          <>
            <img
              ref={imageRef}
              src={imageUrl(src, 'lg')}
              alt=""
              draggable={false}
              // In the same frame the editor covers the banner.
              decoding="sync"
              className={`pointer-events-none absolute max-w-none origin-top-left ${glide}`}
              style={image}
            />
            <div
              className={`pointer-events-none absolute rounded-control border-[1.5px] border-white shadow-[0_0_0_9999px_rgb(0_0_0/0.55)] group-focus-visible/crop:border-accent ${fade}`}
              style={frame}
            />
          </>
        )}
      </div>

      <div className={`relative flex h-12 shrink-0 items-center gap-2 bg-surface px-3 ${fade}`}>
        <input
          type="range"
          aria-label="Zoom"
          min={MIN_ZOOM}
          max={MAX_ZOOM}
          step={0.05}
          value={zoom}
          onChange={(event) => {
            setGliding(false)
            setZoom(Number(event.target.value))
          }}
          className={[
            'h-4 min-w-0 flex-1 cursor-pointer appearance-none bg-transparent',
            'focus-visible:outline-none',
            // Track
            '[&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-control [&::-webkit-slider-runnable-track]:bg-line',
            '[&::-moz-range-track]:h-1 [&::-moz-range-track]:rounded-control [&::-moz-range-track]:bg-line',
            // Thumb
            '[&::-webkit-slider-thumb]:mt-[-6px] [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-accent [&::-webkit-slider-thumb]:transition-colors [&::-webkit-slider-thumb]:duration-75',
            '[&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-accent [&::-moz-range-thumb]:transition-colors [&::-moz-range-thumb]:duration-75',
            'hover:[&::-webkit-slider-thumb]:bg-accent-strong hover:[&::-moz-range-thumb]:bg-accent-strong',
            'focus-visible:[&::-webkit-slider-thumb]:ring-2 focus-visible:[&::-webkit-slider-thumb]:ring-accent/40',
            'focus-visible:[&::-moz-range-thumb]:ring-2 focus-visible:[&::-moz-range-thumb]:ring-accent/40',
          ].join(' ')}
        />
        <Button
          variant="ghost"
          // In its place all along, but only seen when there is something
          // to go back from.
          className={`px-2 transition-[color,background-color,opacity,visibility] ${moved ? '' : 'invisible opacity-0'}`}
          onClick={() => {
            setGliding(true)
            setTarget({ x: 0.5, y: 0.5 })
            setZoom(MIN_ZOOM)
          }}
        >
          Reset
        </Button>
        <Button onClick={() => leave(crop)}>Cancel</Button>
        <Button variant="primary" onClick={save}>
          Done
        </Button>
      </div>
    </div>
  )
}
