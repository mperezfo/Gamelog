import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type DragEvent,
  type PointerEvent,
} from 'react'

import { importImage, uploadImage } from '../api/images'
import { errorMessage } from '../api/client'
import { coverFitStyle, cropSize, imageUrl, originalSize } from '../lib/cover'
import { SOURCE_NAMES } from '../lib/imageSources'
import { useContextMenu } from '../hooks/useContextMenu'
import { useHistoryLayer } from '../hooks/useHistoryLayer'
import { isInstalled } from '../lib/display'
import { downloadFile } from '../lib/download'
import { Button } from './Button'
import { ContextMenu, MenuItem } from './ContextMenu'
import type { GameImage, ImageSource } from '../types/metadata'
import { CoverImage } from './CoverImage'
import { Dots } from './Dots'
import { CropIcon, DownloadIcon, ExternalLinkIcon, ImageIcon, SearchIcon, TrashIcon, UploadIcon } from './icons'
import { ImageSearch } from './ImageSearch'
import { Notice } from './Notice'

interface CoverImageFieldProps {
  /** The stored path (e.g. `/api/images/…`), or empty for no cover. */
  value: string
  onChange: (url: string) => void
  /** Where the portrait crop (GameCoverCard, aspect 3:4) is centred, as a
   * fraction of the image's width/height. Null means centred. */
  focalX: number | null
  focalY: number | null
  onFocalChange: (x: number | null, y: number | null) => void
  /** How far to zoom in on the portrait crop, anchored at the focal point.
   * Null means no zoom (1). */
  zoom: number | null
  onZoomChange: (zoom: number | null) => void
  /** Shows the cover without any way to replace, crop or remove it. */
  readOnly?: boolean
  /** What the Search image button looks the game up with. The button is
   * disabled, saying why, while the deployment has no image source or the
   * game no title to search for, and left out until the sources are known. */
  imageSearch?: {
    title: string
    igdbId: number | null
    sources: ImageSource[]
  }
  /** Told when an image starts or finishes being stored, during which the
   * cover the form holds is not the one on screen yet, and saving would
   * keep the old one. */
  onBusyChange?: (busy: boolean) => void
  /** What a saved copy of the cover is called: the game's title. */
  fileName?: string
}

const MIN_ZOOM = 1
const MAX_ZOOM = 3

/** How long a picked image's blurred preview takes to clear off the cover:
 * the duration-500 of its transitions. */
const REVEAL_MS = 500

/**
 * One of the cover's icon buttons. On a solid square of its own: a button's
 * hover is a faint tint, which straight over a picture would all but clear
 * the button away instead of marking it.
 */
function CoverButton({ label, ...props }: ComponentProps<typeof Button> & { label: string }) {
  return (
    <span className="flex rounded-control bg-surface">
      <Button className="px-2" data-tooltip={label} aria-label={label} {...props} />
    </span>
  )
}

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

/**
 * A file upload rather than a URL field, on purpose: a URL points at
 * somebody else's server and can go dead any day, which is exactly what this
 * application exists to stop happening to a personal library. Choosing a file
 * uploads it once and the game keeps its own copy from then on.
 *
 * Shown as a banner rather than a thumbnail next to a button: it is the one
 * thing on this form worth looking at rather than reading.
 */
export function CoverImageField({
  value,
  onChange,
  focalX,
  focalY,
  onFocalChange,
  zoom,
  onZoomChange,
  readOnly = false,
  imageSearch,
  onBusyChange,
  fileName = 'cover',
}: CoverImageFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const coverBoxRef = useRef<HTMLDivElement>(null)
  // Held or right-clicked, the cover offers to save it: the browser's own
  // menu for a picture is held back (see ContextMenuGuard).
  const setCoverBox = useCallback((node: HTMLDivElement | null) => {
    coverBoxRef.current = node
  }, [])
  const {
    triggerProps: { ref: setCoverMenuAnchor, ...coverMenuProps },
    menu: coverMenu,
  } = useContextMenu<HTMLDivElement>(setCoverBox)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The buttons overlay is hover-only, which leaves no way to reach it
  // on a touch screen. `showOverlay` covers that case: a tap on the cover
  // toggles it, on top of (not instead of) the existing `group-hover`.
  const [showOverlay, setShowOverlay] = useState(false)

  // A toggle rather than pure hover must also close itself: without this, a
  // tap that opens it on a touch screen (or a click on desktop) leaves it
  // stuck open once the pointer moves away or taps somewhere else entirely.
  useEffect(() => {
    if (!showOverlay) return

    function closeIfOutside(event: globalThis.PointerEvent) {
      if (coverBoxRef.current && !coverBoxRef.current.contains(event.target as Node)) {
        setShowOverlay(false)
      }
    }
    document.addEventListener('pointerdown', closeIfOutside)
    return () => document.removeEventListener('pointerdown', closeIfOutside)
  }, [showOverlay])
  const [dragging, setDragging] = useState(false)
  // dragenter/dragleave fire for the drop zone's children too, so a plain
  // boolean would flicker off whenever the pointer crosses into the overlay
  // or a button inside it. Counting enter/leave pairs keeps `dragging` true
  // for as long as the pointer is anywhere inside the zone.
  const dragCounter = useRef(0)

  const [cropping, setCropping] = useState(false)
  // A step in history of its own, so that Back closes the search alone
  // rather than the panel or page under it.
  const search = useHistoryLayer()
  // An image picked in the search, shown from the thumbnail the browser
  // already has while a copy is imported, so that a pick takes effect at
  // once rather than after the download. Blurred, as it is a stand-in: a
  // small copy, and not the cover yet. `stored` is where the copy landed,
  // and the preview stays until that has loaded underneath, then clears
  // away, so that the cover never blinks out in between.
  const [preview, setPreview] = useState<{ thumb: string; stored: string | null } | null>(null)
  const [draftX, setDraftX] = useState(focalX ?? 0.5)
  const [draftY, setDraftY] = useState(focalY ?? 0.5)
  const [draftZoom, setDraftZoom] = useState(zoom ?? MIN_ZOOM)
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)
  // The original's size, shown on the cover for checking its resolution.
  // The banner shows a thumbnail, whose headers say it (see originalSize).
  // When they do not, the original is fetched for it, only once the cover
  // is pointed at or tapped, and never decoded.
  const [coverNatural, setCoverNatural] = useState<{ url: string; w: number; h: number } | null>(null)
  const [sizeUnknown, setSizeUnknown] = useState<string | null>(null)
  const [sizeWanted, setSizeWanted] = useState(false)
  // Which large thumbnail has finished loading. Until the current one has,
  // the smaller one (usually already cached by the card that opened this
  // panel) stands in for it, so the cover never shows up as an empty box.
  const [loadedCover, setLoadedCover] = useState<string | null>(null)
  // A large thumbnail that could not be loaded (offline, and never kept on
  // this device) is dropped rather than left as a broken image over the
  // smaller one.
  const [failedCover, setFailedCover] = useState<string | null>(null)
  // The saved crop is applied to the banner below, which needs the shapes
  // of both the cover and the banner. The cover's comes from either
  // thumbnail, whichever loads first, so the crop is in place from the
  // start rather than jumping there once the larger one arrives.
  const [coverAspect, setCoverAspect] = useState<{ url: string; aspect: number } | null>(null)
  const [boxAspect, setBoxAspect] = useState<number | null>(null)

  function readCoverAspect(image: HTMLImageElement) {
    setCoverAspect({ url: value, aspect: image.naturalWidth / image.naturalHeight })
  }

  // Rerun on leaving the crop editor, which unmounts the banner.
  useEffect(() => {
    const box = coverBoxRef.current
    if (!box) return
    const observer = new ResizeObserver(() => setBoxAspect(box.clientWidth / box.clientHeight))
    observer.observe(box)
    return () => observer.disconnect()
  }, [cropping])

  useEffect(() => {
    if (!value) return
    let current = true
    void originalSize(value).then((size) => {
      if (!current) return
      if (size) setCoverNatural({ url: value, ...size })
      else setSizeUnknown(value)
    })
    return () => {
      current = false
    }
  }, [value])

  useEffect(() => {
    if (!value || sizeUnknown !== value || !(sizeWanted || showOverlay) || coverNatural?.url === value) return
    const original = new Image()
    original.onload = () => setCoverNatural({ url: value, w: original.naturalWidth, h: original.naturalHeight })
    original.src = value
    return () => {
      original.onload = null
    }
  }, [value, sizeUnknown, sizeWanted, showOverlay, coverNatural])

  const coverStyle =
    coverAspect?.url === value && boxAspect
      ? coverFitStyle({ cover_focal_x: focalX, cover_focal_y: focalY, cover_zoom: zoom }, coverAspect.aspect, boxAspect)
      : undefined

  const importing = preview !== null && preview.stored === null
  const showPreview = preview !== null && (importing || value === preview.stored)
  // The stored copy is in place under the preview, which fades out and
  // sharpens as it goes: the blur reads as clearing off the cover.
  const revealing = showPreview && !importing && (loadedCover === value || failedCover === value)

  // Gone once it has faded. A timer rather than transitionend, which does
  // not always come: not without the motion, nor for an interrupted fade.
  useEffect(() => {
    if (!revealing) return
    const timer = window.setTimeout(() => setPreview(null), REVEAL_MS + 100)
    return () => clearTimeout(timer)
  }, [revealing])
  const busy = uploading || importing

  const canSearch = Boolean(imageSearch && imageSearch.sources.length > 0 && imageSearch.title)

  function searchLabel(): string {
    if (!imageSearch) return 'Search an image'
    if (imageSearch.sources.length === 0) {
      return 'Search an image (IGDB or SteamGridDB credentials not set up on this server)'
    }
    if (!imageSearch.title) return "Search an image (type the game's title first)"
    return `Search an image on ${imageSearch.sources.map((source) => SOURCE_NAMES[source]).join(' or ')}`
  }

  /** Makes url the cover. A new image starts uncropped: the old crop was
   * chosen for another picture. */
  function applyImage(url: string) {
    onChange(url)
    onFocalChange(null, null)
    onZoomChange(null)
    setShowOverlay(false)
  }

  async function handleFile(file: File | undefined) {
    if (!file || importing) return
    setUploading(true)
    onBusyChange?.(true)
    setError(null)
    try {
      const { url } = await uploadImage(file)
      applyImage(url)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setUploading(false)
      onBusyChange?.(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  async function handlePick(image: GameImage) {
    search.hide()
    setPreview({ thumb: image.thumb_url, stored: null })
    setShowOverlay(false)
    onBusyChange?.(true)
    setError(null)
    try {
      const { url } = await importImage(image.url)
      applyImage(url)
      setPreview({ thumb: image.thumb_url, stored: url })
    } catch (err) {
      // Back to the cover there was, which the form never stopped holding.
      setPreview(null)
      setError(errorMessage(err))
    } finally {
      onBusyChange?.(false)
    }
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    dragCounter.current += 1
    setDragging(true)
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    dragCounter.current = Math.max(0, dragCounter.current - 1)
    if (dragCounter.current === 0) setDragging(false)
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    // Required for onDrop to fire at all: a plain dragover is rejected by
    // the browser as "not a drop target" otherwise.
    event.preventDefault()
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    dragCounter.current = 0
    setDragging(false)
    void handleFile(event.dataTransfer.files?.[0])
  }

  function startCropping() {
    setDraftX(focalX ?? 0.5)
    setDraftY(focalY ?? 0.5)
    setDraftZoom(zoom ?? MIN_ZOOM)
    setShowOverlay(false)
    setCropping(true)
  }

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
    if (!cropping || !natural || !containerRef.current) {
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
  }, [cropping, natural, draftX, draftY, draftZoom])

  // The same four in the same places with or without a cover, so that each
  // is always where it was: getting a picture on top, then what to do with
  // the one there is. Delete goes last, away from the main action.
  const actions = (
    // Clicks stop here: one in a gap between the buttons would otherwise
    // toggle the overlay they sit in.
    <div className="grid grid-cols-2 gap-2" onClick={(event) => event.stopPropagation()}>
      <CoverButton
        variant="ghost"
        label="Upload an image"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
      >
        <UploadIcon />
      </CoverButton>
      <CoverButton
        variant="ghost"
        label={searchLabel()}
        disabled={busy || !canSearch}
        onClick={() => {
          setError(null)
          search.show()
        }}
      >
        <SearchIcon />
      </CoverButton>
      <CoverButton
        variant="ghost"
        label="Set the portrait crop"
        disabled={busy || !value}
        onClick={startCropping}
      >
        <CropIcon />
      </CoverButton>
      <CoverButton
        variant="danger"
        label="Remove the cover"
        disabled={busy || !value}
        onClick={() => {
          onChange('')
          onFocalChange(null, null)
          onZoomChange(null)
          setShowOverlay(false)
        }}
      >
        <TrashIcon />
      </CoverButton>
    </div>
  )

  return (
    <div className="flex flex-col gap-1.5">
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
        className="hidden"
        onChange={(event) => void handleFile(event.target.files?.[0])}
      />

      {cropping ? (
        <>
          <div
            ref={containerRef}
            // The crop window is moved by dragging it about: a hand that
            // closes while the button is held, for as long as it is.
            className="relative h-96 w-full touch-none cursor-grab overflow-hidden rounded-control bg-sunken active:cursor-grabbing"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          >
            <img
              src={value}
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
              <Button type="button" onClick={() => setCropping(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                onClick={() => {
                  onFocalChange(draftX, draftY)
                  onZoomChange(draftZoom === MIN_ZOOM ? null : draftZoom)
                  setCropping(false)
                }}
              >
                Save crop
              </Button>
            </div>
          </div>
        </>
      ) : (
        <div
          {...(value ? coverMenuProps : undefined)}
          ref={setCoverMenuAnchor}
          className="group relative h-96 w-full overflow-hidden rounded-control bg-sunken"
          onClick={() => value && !readOnly && setShowOverlay((shown) => !shown)}
          onMouseEnter={() => setSizeWanted(true)}
          onMouseLeave={() => setShowOverlay(false)}
          // Without these the box is simply not a drop target.
          onDragEnter={readOnly ? undefined : handleDragEnter}
          onDragLeave={readOnly ? undefined : handleDragLeave}
          onDragOver={readOnly ? undefined : handleDragOver}
          onDrop={readOnly ? undefined : handleDrop}
        >
          {value ? (
            <>
              {loadedCover !== value && (
                <div className="absolute inset-0">
                  <CoverImage
                    url={value}
                    size="md"
                    className="size-full"
                    imageClassName="object-top select-none"
                    style={coverStyle}
                    iconClassName="size-6"
                    lazy={false}
                    overlay={false}
                    onLoad={readCoverAspect}
                  />
                </div>
              )}
              {failedCover !== value && (
                <img
                  key={value}
                  src={imageUrl(value, 'lg')}
                  alt=""
                  draggable={false}
                  // Decoded before it is shown, so that it does not hold up
                  // the panel as it slides in.
                  decoding="async"
                  onLoad={(event) => {
                    readCoverAspect(event.currentTarget)
                    setLoadedCover(value)
                  }}
                  onError={() => setFailedCover(value)}
                  // A pixel larger than the box on every side, as CoverImage
                  // draws it: some covers carry a thin frame of their own.
                  className="absolute -top-px -left-px h-[calc(100%+2px)] w-[calc(100%+2px)] max-w-none object-cover object-top select-none"
                  style={coverStyle}
                />
              )}
              {/* With the buttons: on hover, or once a tap has brought them
                  out on a touch screen. */}
              {coverNatural?.url === value && !uploading && (
                <span
                  className={[
                    'pointer-events-none absolute right-2 bottom-2 rounded-[4px] bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white transition-opacity duration-75',
                    showOverlay ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
                  ].join(' ')}
                >
                  {coverNatural.w} × {coverNatural.h}
                </span>
              )}
              {!readOnly && (
                <div
                  className={[
                    'absolute inset-0 flex items-center justify-center bg-black/45 transition-opacity duration-75',
                    showOverlay
                      ? 'pointer-events-auto opacity-100'
                      : 'pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100',
                  ].join(' ')}
                >
                  {actions}
                </div>
              )}
            </>
          ) : (
            <div className="flex size-full items-center justify-center">
              {readOnly ? <ImageIcon className="size-5 text-ink-faint" /> : actions}
            </div>
          )}

          {uploading && (
            <span className="pointer-events-none absolute right-2 bottom-2 rounded-[4px] bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white">
              Uploading
              <Dots />
            </span>
          )}

          {/* A real border painted as the last child, not a CSS outline on
              the container itself: an outline with a negative offset sits
              inside the box, and Chromium then treats it as clipped content
              rather than chrome drawn above everything: with a cover image
              filling the box, that made the highlight invisible instead of
              merely faint. Being last in the DOM guarantees this paints over
              the image and the hover overlay regardless. */}
          {/* Over the cover and its buttons, which wait for the import. */}
          {showPreview && preview && (
            <div
              className={[
                'absolute inset-0 overflow-hidden bg-sunken transition-opacity duration-500 ease-out motion-reduce:duration-0',
                revealing ? 'pointer-events-none opacity-0' : '',
              ].join(' ')}
            >
              <img
                src={preview.thumb}
                alt=""
                referrerPolicy="no-referrer"
                draggable={false}
                // Scaled up while blurred, so that the blur does not fray
                // into the background at the edges, and back down as it
                // clears, to land where the cover underneath is.
                style={{ filter: revealing ? 'blur(0px)' : 'blur(12px)' }}
                className={[
                  'absolute -top-px -left-px h-[calc(100%+2px)] w-[calc(100%+2px)] max-w-none object-cover object-top select-none',
                  'transition-[filter,scale] duration-500 ease-out motion-reduce:duration-0',
                  revealing ? 'scale-100' : 'scale-110',
                ].join(' ')}
              />
              {importing && (
                <span className="absolute right-2 bottom-2 rounded-[4px] bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white">
                  Importing
                  <Dots />
                </span>
              )}
            </div>
          )}

          {dragging && (
            <div className="pointer-events-none absolute inset-0 rounded-control border-2 border-dashed border-accent" />
          )}
        </div>
      )}

      {error && <Notice tone="error">{error}</Notice>}

      {/* Outside the cover box: the dialog is drawn elsewhere, but its
          events still bubble through here, and a click in it would toggle
          the box's overlay. */}
      {imageSearch && (
        <ImageSearch
          open={search.open}
          title={imageSearch.title}
          igdbId={imageSearch.igdbId}
          sources={imageSearch.sources}
          onPick={(image) => void handlePick(image)}
          onClose={search.hide}
        />
      )}

      {/* Outside the box too, for the same reason. */}
      {value && (
        <ContextMenu menu={coverMenu} label="Cover">
          {/* The installed app has no tabs. */}
          {!isInstalled() && (
            <MenuItem icon={<ExternalLinkIcon />} onSelect={() => window.open(value, '_blank', 'noopener')}>
              Open image in new tab
            </MenuItem>
          )}
          <MenuItem icon={<DownloadIcon />} onSelect={() => downloadFile(value, fileName)}>
            Save cover
          </MenuItem>
        </ContextMenu>
      )}
    </div>
  )
}
