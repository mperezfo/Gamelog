import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { useClosing } from '../hooks/useClosing'

interface DialogProps {
  /** Whether it shows. Turning false fades it out, still showing what it
   * held, and only then takes it off screen (as Popover does). */
  open: boolean
  /** Names the dialog for assistive technology. */
  'aria-label': string
  onClose: () => void
  /** A small panel from `sm` up, for something that needs little room. */
  small?: boolean
  /** A small panel too, but as tall as what it holds, for a form. */
  fit?: boolean
  children: ReactNode
}

/**
 * A popup over everything else: the whole screen on a phone, a large panel
 * in the middle of it from `sm` up. Escape and a click outside close it.
 * It fades in as it opens and out as it closes. Focus goes to the element
 * marked `data-dialog-focus`, if there is one, or to the panel.
 *
 * Rendered into `document.body` rather than where it is used: it opens from
 * inside the game modal, which is a transformed element, and a transformed
 * ancestor makes `fixed` position against itself instead of the viewport
 * (see Popover).
 */
export function Dialog({ open, 'aria-label': ariaLabel, onClose, small = false, fit = false, children }: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const [closing, closed] = useClosing(open)
  // What it showed last while open, to keep showing as it fades out.
  const [shown, setShown] = useState(children)
  if (open && shown !== children) setShown(children)

  // Read through a ref, so that the listener below is added once rather
  // than on every render of a parent that passes a new function.
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  // Focus moves in, so that keys reach the dialog, and back to where it was
  // on the way out, as the fade-out starts, unless something else took it
  // already (a token just created, to copy).
  useEffect(() => {
    if (!open) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const panel = panelRef.current
    const first = panel?.querySelector<HTMLElement>('[data-dialog-focus]') ?? panel
    first?.focus()
    return () => {
      const now = document.activeElement
      if (!now || now === document.body || panel?.contains(now)) previous?.focus()
    }
  }, [open])

  // Escape closes the dialog alone, not the game modal under it, which
  // listens on the document. An Escape from inside the dialog is handled by
  // onKeyDown below, after anything in it that has its own use for the key
  // (an open Popover closes first). This catches one from outside it, such
  // as from the body once a button that had focus is disabled, but not one
  // from a Popover opened from it, which is drawn outside it too.
  useEffect(() => {
    if (!open) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      const target = event.target as Element
      if (panelRef.current?.contains(target) || target.closest?.('[data-popover]')) return
      event.stopPropagation()
      onCloseRef.current()
    }
    document.addEventListener('keydown', handleKeyDown, true)
    return () => document.removeEventListener('keydown', handleKeyDown, true)
  }, [open])

  if (!open && !closing) return null

  const motion = closing ? 'animate-layer-out' : 'animate-layer-in'

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex sm:items-center sm:justify-center sm:p-6"
      // Out of reach while it fades out, so that a tap goes to the page.
      inert={closing}
      onAnimationEnd={(event) => {
        if (event.target === panelRef.current && event.animationName === 'gl-disappear') closed()
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        onClose()
      }}
    >
      <div
        className={`absolute inset-0 bg-black/50 ${motion}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        // No longer a dialog once it is on its way out.
        role={closing ? undefined : 'dialog'}
        aria-modal={closing ? undefined : true}
        aria-label={ariaLabel}
        tabIndex={-1}
        className={[
          'relative flex h-full w-full flex-col overflow-hidden bg-surface outline-none',
          motion,
          'pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]',
          // A fixed height rather than one that follows the content, so
          // that the panel does not jump as results come in.
          fit
            ? 'sm:h-auto sm:max-h-[85vh] sm:max-w-md'
            : small
              ? 'sm:h-[min(85vh,30rem)] sm:max-w-md'
              : 'sm:h-[min(85vh,56rem)] sm:max-w-5xl',
          'sm:rounded-control sm:pt-0 sm:pb-0',
          'sm:shadow-dialog',
        ].join(' ')}
      >
        {shown}
      </div>
    </div>,
    document.body,
  )
}
