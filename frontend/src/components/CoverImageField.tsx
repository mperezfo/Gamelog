import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type DragEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from 'react'

import { IMAGE_ACCEPT } from '../api/images'
import { coverFitStyle, coverFocalStyle, imageUrl } from '../lib/cover'
import { genreArt } from '../lib/coverArt'
import { SOURCE_NAMES } from '../lib/imageSources'
import { useContextMenu } from '../hooks/useContextMenu'
import { useHistoryLayer } from '../hooks/useHistoryLayer'
import { useImageRetry } from '../hooks/useImageRetry'
import { usePinch } from '../hooks/usePinch'
import { useImportImage, useOriginalSize, useUploadImage } from '../queries/useImages'
import { downloadFile } from '../lib/download'
import { Button } from './Button'
import type { GameImage, ImageSource } from '../types/metadata'
import { CoverCropEditor } from './CoverCropEditor'
import { CoverImage } from './CoverImage'
import { CoverMenu } from './CoverMenu'
import { CoverOverlay } from './CoverOverlay'
import { CoverSheet } from './CoverSheet'
import { CoverViewer } from './CoverViewer'
import { Dots } from './Dots'
import { DraftCover } from './DraftCover'
import type { CoverSubject } from './GeneratedCover'
import { CropIcon, DownloadIcon, ImageIcon, SearchIcon, TrashIcon, UploadIcon } from './icons'
import { ImageSearch } from './ImageSearch'
import { ErrorNotice } from './Notice'
import { Popover } from './Popover'
import { SheetAction } from './SheetAction'

/** A cover and its crop, which only makes sense on that image. */
interface CoverValue {
  /** The stored path (e.g. `/api/images/…`), or empty for no cover. */
  url: string
  /** Where the portrait crop (GameCoverCard, aspect 3:4) is centred, as a
   * fraction of the image's width/height. Null means centred. */
  focalX: number | null
  focalY: number | null
  /** How far to zoom in on the portrait crop, anchored at the focal point.
   * Null means no zoom (1). */
  zoom: number | null
}

interface CoverImageFieldProps {
  /** A small cover, cropped as in the library, for the narrow layout of the
   * form on a phone. Its actions are in a sheet (see CoverSheet), and its
   * errors take a separate row in the parent grid. */
  small?: boolean
  value: CoverValue
  onChange: (cover: CoverValue) => void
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
  /** The game as the form has it, which a cover is drawn for while it has a
   * genre and no image. */
  game: CoverSubject
}

/** How long a picked image's blurred preview takes to clear off the cover:
 * the duration-500 of its transitions. Slow on purpose: it is a picture
 * coming into focus, and in nobody's way. */
const REVEAL_MS = 500

/** How close to the cover's buttons the pointer is on its way to them, in
 * pixels. */
const NEAR = 32

function isNear({ clientX, clientY }: PointerEvent, element: HTMLElement | null): boolean {
  const box = element?.getBoundingClientRect()
  if (!box) return false
  return clientX > box.left - NEAR && clientX < box.right + NEAR && clientY > box.top - NEAR && clientY < box.bottom + NEAR
}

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

/**
 * A file upload rather than a URL field, on purpose: a URL points at
 * somebody else's server and can go dead any day, which is exactly what this
 * application exists to stop happening to a personal library. Choosing a file
 * uploads it once and the game keeps its own copy from then on.
 *
 * Shown as a banner rather than a thumbnail next to a button: it is the one
 * thing on this form worth looking at rather than reading. Without an image it
 * shows the cover the app draws for the game, once it has a genre to draw it
 * from (see DraftCover).
 */
export function CoverImageField({
  small = false,
  value: { url: value, ...crop },
  onChange,
  readOnly = false,
  imageSearch,
  onBusyChange,
  fileName = 'cover',
  game,
}: CoverImageFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const coverBoxRef = useRef<HTMLDivElement>(null)
  const setCoverBox = useCallback((node: HTMLDivElement | null) => {
    coverBoxRef.current = node
  }, [])
  const {
    triggerProps: { ref: setCoverMenuAnchor, ...coverMenuProps },
    menu: coverMenu,
  } = useContextMenu<HTMLDivElement>(setCoverBox)
  const upload = useUploadImage()
  const uploading = upload.isPending
  const importer = useImportImage()
  // The buttons show on hover, and while one of them has the keyboard focus.
  // Neither works on a touch screen. `showOverlay` covers that case: a tap on
  // the cover toggles it, on top of (not instead of) the other two.
  const [showOverlay, setShowOverlay] = useState(false)
  // Hovering only counts once the pointer has moved over the cover: the
  // cover often appears under a pointer that is not moving (the panel
  // sliding in, a dialog over it closing), and should be seen first.
  const [pointed, setPointed] = useState(false)
  const pointerAt = useRef<{ x: number; y: number } | null>(null)
  // Done with the crop, they wait for the pointer to go near them, or to
  // leave the cover and come back: they would come up on its way out.
  const doneHere = useRef(false)
  const actionsRef = useRef<HTMLDivElement>(null)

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
  // The small one's sheet.
  const [sheetOpen, setSheetOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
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
  // The original's size, shown on the cover for checking its resolution.
  // The banner shows a thumbnail, whose headers say it (see originalSize).
  // When they do not, the original is fetched for it, only once the cover
  // is pointed at or tapped, and never decoded.
  const headerSize = useOriginalSize(value)
  const [loadedSize, setLoadedSize] = useState<{ url: string; w: number; h: number } | null>(null)
  const coverNatural = headerSize.data ?? (loadedSize?.url === value ? loadedSize : null)
  const coverSize = coverNatural && `${coverNatural.w} × ${coverNatural.h}`
  // Which large thumbnail has finished loading. Until the current one has,
  // the smaller one (usually already cached by the card that opened this
  // panel) stands in for it, so the cover never shows up as an empty box.
  const [loadedCover, setLoadedCover] = useState<string | null>(null)
  // A large thumbnail that could not be loaded (offline, and never kept on
  // this device) is dropped rather than left as a broken image over the
  // smaller one.
  const [failedCover, setFailedCover] = useState<string | null>(null)
  useImageRetry(value && failedCover === value ? imageUrl(value, 'lg') : null, () => setFailedCover(null))
  // The saved crop is applied to the banner below, which needs the shapes
  // of both the cover and the banner. The cover's comes from either
  // thumbnail, whichever loads first, so the crop is in place from the
  // start rather than jumping there once the larger one arrives.
  const [coverAspect, setCoverAspect] = useState<{ url: string; aspect: number } | null>(null)
  const [boxAspect, setBoxAspect] = useState<number | null>(null)
  // A pinch on the small one shows the whole cover at once, without the sheet.
  const [viewing, setViewing] = useState(false)
  const { fingersRef, pinchProps } = usePinch(() => setViewing(coverAspect?.url === value))

  const readCoverAspect = useCallback(
    (image: HTMLImageElement) => setCoverAspect({ url: value, aspect: image.naturalWidth / image.naturalHeight }),
    [value],
  )

  // Before the first frame, which may show the cover already.
  useLayoutEffect(() => {
    const box = coverBoxRef.current
    if (!box) return
    const readBoxAspect = () => setBoxAspect(box.clientWidth / box.clientHeight)
    readBoxAspect()
    const observer = new ResizeObserver(readBoxAspect)
    observer.observe(box)
    return () => observer.disconnect()
  }, [])

  // Without a header to tell, the original itself, once wanted.
  const sizeUnknown = headerSize.data === null
  useEffect(() => {
    if (!value || !sizeUnknown || !(pointed || showOverlay || sheetOpen || viewing) || loadedSize?.url === value) return
    const original = new Image()
    original.onload = () => setLoadedSize({ url: value, w: original.naturalWidth, h: original.naturalHeight })
    original.src = value
    return () => {
      original.onload = null
    }
  }, [value, sizeUnknown, pointed, showOverlay, sheetOpen, viewing, loadedSize])

  // The small one is the portrait crop itself, as everywhere in the library.
  const saved = { cover_focal_x: crop.focalX, cover_focal_y: crop.focalY, cover_zoom: crop.zoom }
  const coverStyle = small
    ? coverFocalStyle(saved)
    : coverAspect?.url === value && boxAspect
      ? coverFitStyle(saved, coverAspect.aspect, boxAspect)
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
    if (!imageSearch) return 'Search for an image'
    if (imageSearch.sources.length === 0) {
      return 'Search for an image (this server has no IGDB or SteamGridDB credentials)'
    }
    if (!imageSearch.title) return "Search for an image (type the game's title first)"
    return `Search for an image on ${imageSearch.sources.map((source) => SOURCE_NAMES[source]).join(' or ')}`
  }

  function searchImages() {
    upload.reset()
    importer.reset()
    search.show()
  }

  /** Makes url the cover. A new image starts uncropped: the old crop was
   * chosen for another picture. */
  function applyImage(url: string) {
    onChange({ url, focalX: null, focalY: null, zoom: null })
    setShowOverlay(false)
  }

  async function handleFile(file: File | undefined) {
    if (!file || busy) return
    onBusyChange?.(true)
    importer.reset()
    try {
      const { url } = await upload.mutateAsync(file)
      applyImage(url)
    } catch {
      // Shown from upload.error.
    } finally {
      onBusyChange?.(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  async function handlePick(image: GameImage) {
    search.hide()
    setPreview({ thumb: image.thumb_url, stored: null })
    setShowOverlay(false)
    onBusyChange?.(true)
    upload.reset()
    try {
      const { url } = await importer.mutateAsync(image.url)
      applyImage(url)
      setPreview({ thumb: image.thumb_url, stored: url })
    } catch {
      // Back to the cover there was, which the form never stopped holding.
      // The error is shown from importer.error.
      setPreview(null)
    } finally {
      onBusyChange?.(false)
    }
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (pointed || event.pointerType === 'touch') return
    if (doneHere.current && !isNear(event, actionsRef.current)) return
    // The browser sends one as the cover moves under the pointer, too, from
    // the same place (see ignoreRestingPointer).
    const at = (pointerAt.current ??= {
      x: event.screenX - event.movementX,
      y: event.screenY - event.movementY,
    })
    if (event.screenX === at.x && event.screenY === at.y) return
    setPointed(true)
  }

  function forgetPointer() {
    pointerAt.current = null
    setPointed(false)
  }

  /** A tap brings the buttons out, or puts them away. A mouse has them by
   * moving, so its click does nothing here. */
  function handleClick(event: MouseEvent<HTMLDivElement>) {
    if (small) {
      if (!busy && (value || !readOnly)) setSheetOpen(true)
      return
    }
    if (!covered || readOnly || (event.nativeEvent as globalThis.PointerEvent).pointerType === 'mouse') return
    setShowOverlay((shown) => !shown)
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
    setShowOverlay(false)
    // The editor covers the banner without the pointer having left it.
    forgetPointer()
    setCropping(true)
  }

  // With nothing to cover, the buttons are what the box is for: they only
  // wait for the pointer over a cover, an image or a drawn one.
  const covered = Boolean(value) || genreArt(game.genres).length > 0

  // The same four in the same places with or without a cover, so that each
  // is always where it was: getting a picture on top, then what to do with
  // the one there is. Delete goes last, away from the main action.
  const actions = (
    // Clicks stop here: one in a gap between the buttons would otherwise
    // toggle the overlay they sit in.
    <div ref={actionsRef} className="grid grid-cols-2 gap-2" onClick={(event) => event.stopPropagation()}>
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
        onClick={searchImages}
      >
        <SearchIcon />
      </CoverButton>
      <CoverButton
        variant="ghost"
        label="Set the portrait crop"
        disabled={busy || !value || coverAspect?.url !== value}
        onClick={startCropping}
      >
        <CropIcon />
      </CoverButton>
      <CoverButton
        variant="danger"
        label="Remove the cover"
        disabled={busy || !value}
        onClick={() => applyImage('')}
      >
        <TrashIcon />
      </CoverButton>
    </div>
  )

  function cropEditor(wholeRef?: RefObject<HTMLElement | null>) {
    return (
      <CoverCropEditor
        src={value}
        aspect={coverAspect!.aspect}
        crop={crop}
        onChange={(crop) => onChange({ url: value, ...crop })}
        onClosed={() => {
          doneHere.current = true
          setCropping(false)
        }}
        wholeRef={wholeRef}
      />
    )
  }

  /** Something the sheet does out of it. */
  function leaveSheet(run: () => void) {
    setSheetOpen(false)
    run()
  }

  return (
    <div className={small ? 'contents' : 'flex flex-col gap-1.5'}>
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="hidden"
        onChange={(event) => void handleFile(event.target.files?.[0])}
      />

      <div
        {...(small && value && !busy ? pinchProps : undefined)}
        className={`relative ${viewing ? 'invisible' : ''}`}
        onPointerEnter={() => (doneHere.current = false)}
      >
        <div
          {...(value ? coverMenuProps : undefined)}
          ref={setCoverMenuAnchor}
          // Of no game, as it has no image (see CoverPinch).
          data-cover-of={small && !value ? '' : undefined}
          data-cover={showPreview ? undefined : fileName}
          inert={cropping && !small}
          className={`group relative overflow-hidden rounded-control bg-sunken ${small ? 'aspect-3/4' : 'h-96'} w-full`}
          onClick={handleClick}
          onPointerMove={handlePointerMove}
          onPointerLeave={forgetPointer}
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
                    className="size-full select-none"
                    style={{ objectPosition: 'top', ...coverStyle }}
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
              {small && (
                // Comes back once the whole cover, which has none, is gone.
                <span className={`absolute inset-0 transition-opacity duration-200 ${viewing ? 'opacity-0' : ''}`}>
                  <CoverOverlay />
                </span>
              )}
              {/* With the buttons: on hover, while one of them has the
                  keyboard focus, or once a tap has brought them out on a touch
                  screen. */}
              {!small && coverSize && !uploading && (
                <span
                  className={[
                    'pointer-events-none absolute right-2 bottom-2 rounded-[4px] bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white transition-opacity duration-75',
                    showOverlay ? 'opacity-100' : 'opacity-0 group-has-[:focus-visible]:opacity-100',
                    !showOverlay && pointed ? 'group-hover:opacity-100' : '',
                  ].join(' ')}
                >
                  {coverSize}
                </span>
              )}
            </>
          ) : (
            <DraftCover game={game} />
          )}

          {small && !readOnly ? (
            <button
              ref={buttonRef}
              type="button"
              aria-label="Cover"
              aria-haspopup="dialog"
              aria-expanded={sheetOpen}
              className="absolute inset-0 flex items-center justify-center text-ink-faint"
            >
              {!covered && <ImageIcon className="size-6" />}
            </button>
          ) : readOnly ? (
            !covered && <ImageIcon className="absolute inset-0 m-auto size-5 text-ink-faint" />
          ) : (
            <div
              className={[
                'absolute inset-0 flex items-center justify-center transition-[opacity,background-color] duration-75',
                covered ? 'bg-black/45' : '',
                covered && !showOverlay
                  ? 'pointer-events-none opacity-0 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:opacity-100'
                  : '',
                covered && !showOverlay && pointed ? 'group-hover:pointer-events-auto group-hover:opacity-100' : '',
              ].join(' ')}
            >
              {actions}
            </div>
          )}

          {uploading && (
            <span className="pointer-events-none absolute right-2 bottom-2 rounded-[4px] bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white">
              Uploading
              <Dots />
            </span>
          )}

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
                  'absolute -top-px -left-px h-[calc(100%+2px)] w-[calc(100%+2px)] max-w-none object-cover select-none',
                  small ? '' : 'object-top',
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

          {/* A border on the last child rather than an outline on the box:
              Chromium clips an outline drawn inside it, and the cover then
              hides it. */}
          {dragging && (
            <div className="pointer-events-none absolute inset-0 rounded-control border-2 border-dashed border-accent" />
          )}
        </div>

        {/* Over the banner, whose image it starts from and goes back to. */}
        {cropping && !small && !sheetOpen && coverAspect && cropEditor()}
      </div>

      <div className={small ? 'col-span-full empty:hidden' : 'contents'}>
        <ErrorNotice error={upload.error ?? importer.error} />
      </div>

      {/* It stays a sheet if the phone is turned on its side. */}
      <Popover
        anchorRef={buttonRef}
        // A crop begun before the phone was turned upright goes on here.
        open={sheetOpen || (small && cropping)}
        onClose={() => {
          setSheetOpen(false)
          setCropping(false)
        }}
        aria-label="Cover"
      >
        <CoverSheet
          url={value}
          aspect={coverAspect?.url === value ? coverAspect.aspect : undefined}
          size={coverSize}
          fileName={fileName}
          crop={cropping && coverAspect ? cropEditor : null}
        >
          {!readOnly && (
            <>
              <SheetAction
                icon={<SearchIcon />}
                note={imageSearch?.sources.length === 0 ? 'No credentials' : imageSearch?.title === '' ? 'Needs a title' : null}
                disabled={!canSearch}
                onClick={() => leaveSheet(searchImages)}
              >
                Search for an image
              </SheetAction>
              <SheetAction icon={<UploadIcon />} onClick={() => leaveSheet(() => inputRef.current?.click())}>
                Upload an image
              </SheetAction>
            </>
          )}
          {value && !readOnly && (
            <SheetAction icon={<CropIcon />} disabled={coverAspect?.url !== value} onClick={() => setCropping(true)}>
              Crop
            </SheetAction>
          )}
          {value && (
            <SheetAction icon={<DownloadIcon />} onClick={() => leaveSheet(() => downloadFile(value, fileName))}>
              Save cover
            </SheetAction>
          )}
          {value && !readOnly && (
            <SheetAction icon={<TrashIcon />} tone="danger" onClick={() => leaveSheet(() => applyImage(''))}>
              Remove cover
            </SheetAction>
          )}
        </CoverSheet>
      </Popover>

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
      {viewing && coverAspect?.url === value && (
        <CoverViewer
          url={value}
          aspect={coverAspect.aspect}
          size={coverSize}
          fileName={fileName}
          fromRef={coverBoxRef}
          pinched
          fingersRef={fingersRef}
          onClosed={() => setViewing(false)}
        />
      )}
      {value && <CoverMenu menu={coverMenu} url={value} fileName={fileName} />}
    </div>
  )
}
