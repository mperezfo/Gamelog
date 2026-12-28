import { useRef } from 'react'

import { MIN_ZOOM, useCrop } from '../hooks/useCrop'
import { clamp } from '../lib/cover'
import { CropControls } from './CropControls'

/** The most a saved picture measures on a side, in pixels. */
const MAX_SIDE = 512

/** The least a crop should hold, in pixels of the picture: what the largest
 * avatar needs on a sharp screen (the `sm` thumbnail, see imageUrl). */
const SHARP_SIDE = 160

interface AvatarCropEditorProps {
  /** The picture, already loaded. */
  image: HTMLImageElement
  /** Where it was loaded from. */
  url: string
  /** The file it comes from, whose name and type the crop keeps. */
  file: File
  onDone: (file: File) => void
  onCancel: () => void
}

/** The profile picture's crop, picked before it is uploaded: a round frame
 * over the picture, for a dialog to hold. */
export function AvatarCropEditor({ image: picture, url, file, onDone, onCancel }: AvatarCropEditorProps) {
  const { naturalWidth, naturalHeight } = picture
  // As far as it stays sharp, but some even for a small picture.
  const maxZoom = clamp(Math.min(naturalWidth, naturalHeight) / SHARP_SIDE, 2, 5)
  const crop = useCrop({
    aspect: naturalWidth / naturalHeight,
    frameAspect: 1,
    maxZoom,
    start: { centre: { x: 0.5, y: 0.5 }, zoom: MIN_ZOOM },
  })
  const { image, frame, centre, size } = crop

  // The crop takes a moment to make, in which Done can be pressed again.
  const making = useRef(false)

  function done() {
    if (making.current) return
    making.current = true
    const width = size.x * naturalWidth
    const height = size.y * naturalHeight
    const side = Math.max(1, Math.min(MAX_SIDE, Math.round(width)))
    const canvas = document.createElement('canvas')
    canvas.width = side
    canvas.height = side
    const context = canvas.getContext('2d')!
    context.imageSmoothingQuality = 'high'
    context.drawImage(
      picture,
      centre.x * naturalWidth - width / 2,
      centre.y * naturalHeight - height / 2,
      width,
      height,
      0,
      0,
      side,
      side,
    )
    // PNG for any other type, since it may have transparency to keep.
    const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png'
    canvas.toBlob((blob) => blob && onDone(new File([blob], file.name, { type })), type, 0.9)
  }

  return (
    <>
      <div
        {...crop.areaProps}
        data-dialog-focus=""
        className="group/crop relative min-h-0 flex-1 touch-none cursor-grab overflow-hidden bg-sunken outline-none select-none active:cursor-grabbing"
      >
        {crop.measured && (
          <>
            <img
              src={url}
              alt=""
              draggable={false}
              className={`pointer-events-none absolute max-w-none ${crop.glide}`}
              style={image}
            />
            <div
              className="pointer-events-none absolute rounded-full border-[1.5px] border-white shadow-[0_0_0_9999px_rgb(0_0_0/0.55)] group-focus-visible/crop:border-accent"
              style={frame}
            />
          </>
        )}
      </div>
      <CropControls crop={crop} maxZoom={maxZoom} onCancel={onCancel} onDone={done} />
    </>
  )
}
