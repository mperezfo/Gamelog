import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'

import { clamp, cropSize } from '../lib/cover'

export const MIN_ZOOM = 1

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

/** Shares of the image, from 0 to 1, or pixels. */
export interface Point {
  x: number
  y: number
}

export interface Box {
  left: number
  top: number
  width: number
  height: number
}

/** The crop's size at `zoom`, for an image and a frame of these shapes. */
export function windowSize(aspect: number, frameAspect: number, zoom: number): Point {
  const { width, height } = cropSize({ w: aspect, h: 1 }, frameAspect)
  return { x: width / aspect / zoom, y: height / zoom }
}

/** As near to `centre` as the crop's centre can be. */
function keepInside(centre: Point, size: Point): Point {
  return {
    x: clamp(centre.x, size.x / 2, 1 - size.x / 2),
    y: clamp(centre.y, size.y / 2, 1 - size.y / 2),
  }
}

interface CropOptions {
  /** The shapes of the image and of the frame over it: width / height. */
  aspect: number
  frameAspect: number
  maxZoom: number
  /** Where it opens: the crop's centre, as shares of the image. */
  start: { centre: Point; zoom: number }
}

/**
 * A crop picked by moving an image under a frame that stays in the middle,
 * like a map: it is dragged, or moved with the arrow keys, and the slider
 * (see CropControls), the wheel or a pinch make it larger around what is
 * framed. The caller draws both, where `image` and `frame` say.
 */
export function useCrop({ aspect, frameAspect, maxZoom, start }: CropOptions) {
  const areaRef = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState<{ width: number; height: number } | null>(null)
  const [zoom, setZoom] = useState(start.zoom)
  // Where the crop was put. Near an edge it stays inside the image, and
  // zooming in takes it back to where it was put.
  const [target, setTarget] = useState<Point>(start.centre)
  // Whether it goes to its next place gradually, as Reset does: a drag, the
  // slider and the wheel already take it there bit by bit.
  const [gliding, setGliding] = useState(false)

  const size = windowSize(aspect, frameAspect, zoom)
  const centre = keepInside(target, size)

  // In pixels, within the area over the controls.
  let image: Box = { left: 0, top: 0, width: 0, height: 0 }
  let frame: Box = image
  if (room) {
    const width = Math.min(room.width - 2 * MARGIN, (room.height - 2 * MARGIN) * frameAspect)
    const height = width / frameAspect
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

  const zoomBy = useCallback(
    (factor: number) => {
      setGliding(false)
      setZoom((current) => clamp(current * factor, MIN_ZOOM, maxZoom))
    },
    [maxZoom],
  )

  // Not React's onWheel, which cannot hold back the scroll under it.
  useEffect(() => {
    const area = areaRef.current!
    function handleWheel(event: WheelEvent) {
      event.preventDefault()
      zoomBy(2 ** (-event.deltaY / (event.ctrlKey ? PINCH_DOUBLES : WHEEL_DOUBLES)))
    }
    area.addEventListener('wheel', handleWheel, { passive: false })
    return () => area.removeEventListener('wheel', handleWheel)
  }, [zoomBy])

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

  return {
    areaRef,
    /** Goes on the element that holds the image and the frame. */
    areaProps: {
      ref: areaRef,
      role: 'group',
      'aria-label': 'Crop: the arrow keys move it',
      tabIndex: 0,
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: handlePointerUp,
      onPointerCancel: handlePointerUp,
      onKeyDown: handleKeyDown,
    },
    /** Whether the area's size is known, and so where things go in it. */
    measured: room !== null,
    image,
    frame,
    /** The crop, as shares of the image. */
    centre,
    size,
    zoom,
    /** Whether there is something for `reset` to go back from. */
    moved: zoom !== MIN_ZOOM || Math.abs(centre.x - 0.5) > 0.0025 || Math.abs(centre.y - 0.5) > 0.0025,
    /** The image's classes while it goes to its place gradually. */
    glide: gliding ? 'transition-[left,top,width,height] duration-200 ease-out motion-reduce:transition-none' : '',
    zoomTo(next: number) {
      setGliding(false)
      setZoom(next)
    },
    reset() {
      setGliding(true)
      setTarget({ x: 0.5, y: 0.5 })
      setZoom(MIN_ZOOM)
    },
  }
}
