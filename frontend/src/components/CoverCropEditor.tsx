import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'

import { cropSize } from '../lib/cover'
import { Button } from './Button'

const MIN_ZOOM = 1
const MAX_ZOOM = 3

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

/** How a natural-size image of `natural` is laid out inside a `container` box
 * under `object-fit: contain`: the rendered size and the letterbox offset. */
function containGeometry(container: { width: number; height: number }, natural: { w: number; h: number }) {
  const containerAspect = container.width / container.height
  const imgAspect = natural.w / natural.h

  if (imgAspect > containerAspect) {
    const renderedWidth = container.width
    const renderedHeight = container.width / imgAspect
    return { renderedWidth, renderedHeight, offsetX: 0, offsetY: (container.height - renderedHeight) / 2 }
  }
  const renderedHeight = container.height
  const renderedWidth = container.height * imgAspect
  return { renderedWidth, renderedHeight, offsetX: (container.width - renderedWidth) / 2, offsetY: 0 }
}

interface CoverCropEditorProps {
  /** The cover's image. */
  src: string
  focalX: number | null
  focalY: number | null
  zoom: number | null
  /** The crop picked: the focal point and the zoom, null for none. */
  onSave: (focalX: number, focalY: number, zoom: number | null) => void
  onCancel: () => void
}

/**
 * The cover's crop, picked over the whole image: a window the cover's shape
 * that is dragged about, or jumps to a tap, and a zoom that shrinks it.
 */
export function CoverCropEditor({ src, focalX, focalY, zoom, onSave, onCancel }: CoverCropEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [draftX, setDraftX] = useState(focalX ?? 0.5)
  const [draftY, setDraftY] = useState(focalY ?? 0.5)
  const [draftZoom, setDraftZoom] = useState(zoom ?? MIN_ZOOM)
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)

  // draftX/draftY are not "where the pointer is over the image"; they're
  // how far the crop window has travelled across its range of motion (0 =
  // window's left/top edge pinned to the image's, 1 = its right/bottom edge
  // pinned to the image's), which is what the preview-rect math below needs.
  // So a pointer position has to be converted via the crop window's own
  // size, by placing the window's *centre* under the pointer and clamping;
  // otherwise the window moves by a fraction of the pointer's travel instead
  // of matching it 1:1 on screen.
  function pickPoint(clientX: number, clientY: number) {
    if (!natural || !containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    const { renderedWidth, offsetX, offsetY } = containGeometry(rect, natural)
    const scale = renderedWidth / natural.w
    const base = cropSize(natural)
    const crop = { width: base.width / draftZoom, height: base.height / draftZoom }

    const imgX = (clientX - rect.left - offsetX) / scale
    const imgY = (clientY - rect.top - offsetY) / scale

    const maxLeft = natural.w - crop.width
    const maxTop = natural.h - crop.height

    setDraftX(maxLeft > 0 ? clamp01((imgX - crop.width / 2) / maxLeft) : 0.5)
    setDraftY(maxTop > 0 ? clamp01((imgY - crop.height / 2) / maxTop) : 0.5)
  }

  // Pointer (not mouse) events so a drag tracks with a finger on touch too.
  // Setting the point on down as well as on move makes a plain tap still
  // jump the crop there, while a drag keeps following the pointer.
  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId)
    pickPoint(event.clientX, event.clientY)
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    pickPoint(event.clientX, event.clientY)
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const [previewRect, setPreviewRect] = useState<CSSProperties | undefined>(undefined)

  // Reads the container's rect outside render (React discourages touching a
  // ref's current value while rendering), recomputed whenever the point, the
  // image, or the container's own size changes.
  useEffect(() => {
    if (!natural || !containerRef.current) {
      setPreviewRect(undefined)
      return
    }
    const container = containerRef.current

    function recompute() {
      const rect = container.getBoundingClientRect()
      const geometry = containGeometry(rect, natural!)
      const scale = geometry.renderedWidth / natural!.w
      const base = cropSize(natural!)
      // Zooming in shows a smaller slice of the image at the same on-screen
      // size, so the crop window shrinks by the zoom factor, still anchored
      // at the same fractional position within the image.
      const crop = { width: base.width / draftZoom, height: base.height / draftZoom }

      setPreviewRect({
        left: geometry.offsetX + (natural!.w - crop.width) * draftX * scale,
        top: geometry.offsetY + (natural!.h - crop.height) * draftY * scale,
        width: crop.width * scale,
        height: crop.height * scale,
      })
    }

    recompute()
    const observer = new ResizeObserver(recompute)
    observer.observe(container)
    return () => observer.disconnect()
  }, [natural, draftX, draftY, draftZoom])

  return (
    <>
      <div
        ref={containerRef}
        // A drag here is the crop's, not the game panel's swipe to close.
        data-own-drag=""
        // The crop window is moved by dragging it about: a hand that
        // closes while the button is held, for as long as it is.
        className="relative h-96 w-full touch-none cursor-grab overflow-hidden rounded-control bg-sunken active:cursor-grabbing"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <img
          src={src}
          alt=""
          draggable={false}
          onLoad={(event) =>
            setNatural({ w: event.currentTarget.naturalWidth, h: event.currentTarget.naturalHeight })
          }
          className="pointer-events-none absolute inset-0 size-full object-contain select-none"
        />
        <div
          className="pointer-events-none absolute border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.5)]"
          style={previewRect}
        />
      </div>
      <label className="flex items-center gap-2 text-xs text-ink-faint">
        Zoom
        <input
          type="range"
          min={MIN_ZOOM}
          max={MAX_ZOOM}
          step={0.05}
          value={draftZoom}
          onChange={(event) => setDraftZoom(Number(event.target.value))}
          className={[
            'h-4 flex-1 cursor-pointer appearance-none bg-transparent',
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
        <span className="w-9 shrink-0 text-right tabular-nums text-ink-muted">{draftZoom.toFixed(2)}x</span>
      </label>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          className="text-xs text-ink-faint underline underline-offset-2"
          onClick={() => {
            setDraftX(0.5)
            setDraftY(0.5)
            setDraftZoom(MIN_ZOOM)
          }}
        >
          Reset to center
        </button>
        <div className="flex gap-2">
          <Button type="button" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={() => onSave(draftX, draftY, draftZoom === MIN_ZOOM ? null : draftZoom)}
          >
            Save crop
          </Button>
        </div>
      </div>
    </>
  )
}
