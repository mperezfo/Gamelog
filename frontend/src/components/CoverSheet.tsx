import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'

import { useContextMenu } from '../hooks/useContextMenu'
import { imageUrl } from '../lib/cover'
import { CoverMenu } from './CoverMenu'
import { CoverViewer, type Fingers } from './CoverViewer'

interface CoverSheetProps {
  /** The cover, its shape (width / height) and its size, each once known. */
  url: string
  aspect: number | undefined
  size: string | null
  /** What the image is saved as. */
  fileName: string
  /** What can be done with it. */
  children: ReactNode
  /** Its crop, while it is being picked, over the rest of the sheet. */
  crop: ((wholeRef: RefObject<HTMLElement | null>) => ReactNode) | null
}

/**
 * The cover on a phone, whose form only has room for a small one, cropped as
 * the library shows it: here it is whole, with what can be done with it, in
 * a sheet. A tap or a pinch shows it over the whole screen (see CoverViewer).
 */
export function CoverSheet({ url, aspect, size, fileName, children, crop }: CoverSheetProps) {
  const wholeRef = useRef<HTMLButtonElement>(null)
  const setWhole = useCallback((node: HTMLButtonElement | null) => {
    wholeRef.current = node
  }, [])
  const {
    triggerProps: { ref: setMenuAnchor, ...menuProps },
    menu,
  } = useContextMenu<HTMLButtonElement>(setWhole)
  const [viewing, setViewing] = useState<'tapped' | 'pinched' | null>(null)
  // The fingers on the image: a second one opens it, and the pinch goes on
  // there.
  const fingersRef = useRef<Fingers>(new Map())
  // Focus stays in the sheet once the crop, which had it, is gone.
  const cropping = crop !== null
  useEffect(() => {
    if (!cropping) return
    const sheet = wholeRef.current?.closest<HTMLElement>('[data-sheet]')
    return () => sheet?.focus({ preventScroll: true })
  }, [cropping])

  return (
    // No taller than the sheet for the crop, whose buttons are at the end.
    <div className={`relative ${cropping ? 'max-h-[calc(var(--sheet-room)*0.8-1.5rem)] overflow-hidden' : ''}`}>
      {url && aspect && (
        <button
          {...menuProps}
          ref={setMenuAnchor}
          type="button"
          aria-label="View the whole cover"
          onClick={() => setViewing('tapped')}
          onPointerDown={(event) => {
            if (event.pointerType !== 'touch') return
            fingersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
            if (fingersRef.current.size === 2) setViewing('pinched')
          }}
          onPointerMove={(event) => {
            const finger = fingersRef.current.get(event.pointerId)
            if (finger) Object.assign(finger, { x: event.clientX, y: event.clientY })
          }}
          onLostPointerCapture={(event) => fingersRef.current.delete(event.pointerId)}
          // As tall as leaves room for every action.
          style={{ aspectRatio: aspect, width: `min(100% - 2rem, max(7rem, var(--sheet-room) * 0.8 - 18rem) * ${aspect})` }}
          className={`relative mx-auto mb-2 block overflow-hidden rounded-control bg-sunken ${cropping || viewing ? 'invisible' : ''}`}
        >
          <img src={imageUrl(url, 'lg')} alt="" draggable={false} className="size-full select-none" />
          {size && (
            <span className="absolute right-2 bottom-2 rounded-[4px] bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white">
              {size}
            </span>
          )}
        </button>
      )}
      <div inert={cropping} className={`p-1 pt-0 pb-2 transition-opacity duration-150 ${cropping ? 'opacity-0' : ''}`}>
        {children}
      </div>
      {crop && <div className="absolute inset-x-4 top-0 bottom-4">{crop(wholeRef)}</div>}
      {url && <CoverMenu menu={menu} url={url} fileName={fileName} />}
      {viewing && aspect && (
        <CoverViewer
          url={url}
          aspect={aspect}
          fileName={fileName}
          fromRef={wholeRef}
          pinched={viewing === 'pinched'}
          fingersRef={fingersRef}
          onClosed={() => {
            // It took them over, so the image was not told of their end.
            fingersRef.current.clear()
            setViewing(null)
          }}
        />
      )}
    </div>
  )
}
