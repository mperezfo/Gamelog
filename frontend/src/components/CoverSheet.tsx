import { useEffect, useRef, type ReactNode, type RefObject } from 'react'

import { imageUrl } from '../lib/cover'
import { Popover } from './Popover'

interface CoverSheetProps {
  anchorRef: RefObject<HTMLElement | null>
  open: boolean
  onClose: () => void
  /** The cover, its shape (width / height) and its size, each once known. */
  url: string
  aspect: number | undefined
  size: string | null
  /** What can be done with it. */
  children: ReactNode
  /** Its crop, while it is being picked, over the rest of the sheet. */
  crop: ((wholeRef: RefObject<HTMLElement | null>) => ReactNode) | null
}

/**
 * The cover on a phone, whose form only has room for a small one, cropped as
 * the library shows it: here it is whole, with what can be done with it.
 */
export function CoverSheet({ anchorRef, open, onClose, url, aspect, size, children, crop }: CoverSheetProps) {
  const wholeRef = useRef<HTMLDivElement>(null)
  // Focus stays in the sheet once the crop, which had it, is gone.
  const cropping = crop !== null
  useEffect(() => {
    if (!cropping) return
    const sheet = wholeRef.current?.closest<HTMLElement>('[data-sheet]')
    return () => sheet?.focus({ preventScroll: true })
  }, [cropping])
  return (
    <Popover anchorRef={anchorRef} open={open} onClose={onClose} aria-label="Cover">
      <div className="relative">
        {url && aspect && (
          <div
            ref={wholeRef}
            // As tall as leaves room for every action.
            style={{ aspectRatio: aspect, width: `min(100% - 2rem, max(7rem, var(--sheet-room) * 0.8 - 18rem) * ${aspect})` }}
            className={`relative mx-auto mb-2 overflow-hidden rounded-control bg-sunken ${cropping ? 'invisible' : ''}`}
          >
            <img src={imageUrl(url, 'lg')} alt="" draggable={false} className="size-full select-none" />
            {size && (
              <span className="absolute right-2 bottom-2 rounded-[4px] bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white">
                {size}
              </span>
            )}
          </div>
        )}
        <div inert={cropping} className={`p-1 pt-0 pb-2 transition-opacity duration-150 ${cropping ? 'opacity-0' : ''}`}>
          {children}
        </div>
        {crop && <div className="absolute inset-x-4 top-0 bottom-4">{crop(wholeRef)}</div>}
      </div>
    </Popover>
  )
}
