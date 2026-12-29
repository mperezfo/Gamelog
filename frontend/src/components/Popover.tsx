import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'

import { autoUpdate, flip, offset, shift, size, useFloating, type Placement } from '@floating-ui/react-dom'

import { useClosing } from '../hooks/useClosing'
import { useFocusReturn } from '../hooks/useFocusReturn'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { NestedPanels, useNestedPanel } from '../hooks/useNestedPanel'
import { SheetPanel } from './SheetPanel'

declare global {
  interface Window {
    /** Not in every browser, nor in TypeScript's own types yet. */
    CloseWatcher?: new () => { onclose: (() => void) | null; destroy: () => void }
  }
}

interface PopoverProps {
  /** What the popover hangs off. */
  anchorRef: RefObject<HTMLElement | null>
  open: boolean
  /** After Escape focus also goes back to the trigger, or to wherever it
   * was when something else opened the popover (see useFocusReturn); after
   * a press elsewhere it stays wherever that press put it. */
  onClose: () => void
  /** The button that opens and closes it, where it is not the anchor itself
   * (a field drawn around one, say). A press on it is not "outside", since
   * its own click is what toggles the popover, and focus goes back to it on
   * Escape. A press anywhere else, the rest of the anchor included, closes
   * the popover. Defaults to the anchor. */
  triggerRef?: RefObject<HTMLElement | null>
  placement?: Placement
  /** `listbox` for a plain list of options (see Dropdown), whose rows are
   * then the panel's own children. */
  role?: 'dialog' | 'listbox'
  id?: string
  /** Names the popover for assistive technology. */
  'aria-label'?: string
  /** Keys the panel has a use for besides Escape and Tab, such as the
   * arrow keys of a list. */
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void
  className?: string
  /** For a preview opened by pointing at the anchor rather than clicking
   * it: focus stays where it is, Escape works from anywhere, and the panel
   * touches its anchor, so that the pointer can cross from one to the other
   * without passing over anything else. The visible box keeps its usual
   * distance through a transparent margin, which is part of the panel. */
  hover?: boolean
  /** Leaves focus where it is rather than moving it into the panel, with
   * Escape heard from anywhere, ahead of whatever has focus: for a menu
   * opened from a field that should stay the one typed into (see
   * GlobalSearch). */
  keepFocus?: boolean
  /** On a phone it is a sheet, unless this is false: for a menu that opens at
   * the pointer. */
  sheet?: boolean
  /** What a sheet is about, over its contents: it covers whatever it was
   * opened from. */
  title?: string
  /** For a hover popover whose content is not a child of what opened it in
   * React's tree, to tell when the pointer is over it. */
  onPointerEnter?: (event: PointerEvent<HTMLDivElement>) => void
  onPointerLeave?: (event: PointerEvent<HTMLDivElement>) => void
  ref?: Ref<HTMLDivElement>
  children: ReactNode
}

/** How the panel looks: fading in as it opens, and out as it closes. */
const BOX = 'z-[70] rounded-control border border-line bg-surface shadow-popover outline-none'
const OPENING = 'animate-appear'
const CLOSING = 'pointer-events-none animate-disappear'

/** Between the panel and its anchor. */
const GAP = 4

/** What Tab can land on. */
const TABBABLE = 'a[href], button, input, select, textarea, [tabindex]'

/**
 * The floating panel of every picker, list and filter in the app: the date,
 * colour and emoji pickers, Dropdown, the filter popovers and the like.
 *
 * Drawn into `document.body` and positioned by Floating UI, `fixed`: it opens
 * from inside the game modal, a transformed element that would make `fixed`
 * position against itself (see Dialog), and from controls anywhere on the
 * screen, so it flips above its anchor where there is no room below and
 * keeps clear of the sides on a phone. Two CSS variables on the panel size
 * its contents: `--popover-anchor-width`, for a list as wide as its trigger,
 * and `--popover-available-height`, the room left on the side it opened on.
 *
 * On a phone it is a sheet from the bottom of the screen instead (see
 * SheetPanel), with `title` over what it holds and room for a finger in it:
 * its contents tell with `in-data-sheet:`. One opened by pointing, or that
 * leaves focus where it is, still hangs off its anchor.
 *
 * Focus moves into it on opening. Escape, a press outside it or Tab out of
 * it close it; Escape goes no further, so the modal underneath stays open,
 * and Tab carries on from its trigger, as if the panel sat right after it.
 *
 * It fades in as it opens and out as it closes. While it fades out it is
 * only a picture of itself: inert, out of the way of the pointer, no longer
 * counted as open (see CommandsProvider), and showing what it showed when it
 * closed, rather than whatever its owner resets as it closes it (the
 * "+ Filter" menu going back to its first step, say).
 */
export function Popover({
  anchorRef,
  triggerRef = anchorRef,
  open,
  onClose,
  placement = 'bottom-start',
  role = 'dialog',
  id,
  'aria-label': ariaLabel,
  onKeyDown,
  className = '',
  hover = false,
  keepFocus = false,
  sheet = true,
  title,
  onPointerEnter,
  onPointerLeave,
  ref,
  children,
}: PopoverProps) {
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [closing, closed] = useClosing(open)
  const phone = useMediaQuery('(width < 40rem)')
  // One or the other from opening until it is gone, even if the phone turns.
  const fitsSheet = phone && sheet && !hover && !keepFocus
  const [asSheet, setAsSheet] = useState(fitsSheet)
  if (!open && !closing && asSheet !== fitsSheet) setAsSheet(fitsSheet)
  /** The sheet along with the dimmed page. */
  const rootRef = useRef<HTMLDivElement>(null)
  // What it showed last while open, to keep showing as it goes.
  const [shown, setShown] = useState({ title, children })
  if (open && (shown.children !== children || shown.title !== title)) setShown({ title, children })

  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  // The panel and every popover opened from inside it.
  const [nested] = useState(() => new Set<(node: Node) => boolean>())
  const [contains] = useState(
    () => (node: Node) =>
      Boolean((rootRef.current ?? panelRef.current)?.contains(node)) || [...nested].some((inside) => inside(node)),
  )
  useNestedPanel(open, contains)

  // It stays on the side it opened on while it fits there: a list above its
  // anchor would otherwise move below it as typing makes it shorter.
  const [side, setSide] = useState<Placement | null>(null)
  if (side && !open && !closing) setSide(null)

  const {
    refs,
    floatingStyles,
    isPositioned,
    placement: placedOn,
  } = useFloating({
    open: open || closing,
    placement: side ?? placement,
    strategy: 'fixed',
    middleware: [
      offset(hover ? 0 : GAP),
      flip({ padding: 8 }),
      shift({ padding: 8 }),
      size({
        padding: 8,
        apply({ rects, availableHeight, elements }) {
          elements.floating.style.setProperty('--popover-anchor-width', `${rects.reference.width}px`)
          elements.floating.style.setProperty('--popover-available-height', `${Math.floor(availableHeight)}px`)
        },
      }),
    ],
    // Not as it fades out (see below).
    whileElementsMounted: open ? autoUpdate : undefined,
  })
  if (open && isPositioned && !side) setSide(placedOn)

  // Stable, rather than an inline callback: React detaches a ref that
  // changes and attaches the new one after the panel's children, so an
  // inline one leaves the panel unset on every render for a moment. A child
  // that takes focus as it mounts (the "+ Filter" value list, say) would do
  // so right then, and the focus would read as having left the panel.
  const returnFocus = useFocusReturn(open)

  const setPanel = useCallback(
    (node: HTMLDivElement | null) => {
      panelRef.current = node
      if (!asSheet) refs.setFloating(node)
      if (typeof ref === 'function') ref(node)
      else if (ref) ref.current = node
    },
    [refs, ref, asSheet],
  )

  useLayoutEffect(() => {
    refs.setReference(anchorRef.current)
  }, [refs, anchorRef, open, closing])

  // It keeps its place and its height as it fades out: a phone's keyboard
  // goes away along with it, which makes the page, and so the list, taller.
  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!closing || !panel || asSheet) return
    panel.style.height = `${panel.offsetHeight}px`
    return () => {
      panel.style.height = ''
    }
  }, [closing, asSheet])

  useEffect(() => {
    if (!open || !(hover || keepFocus)) return
    // Focus never moves into a preview, so its Escape has to be heard here;
    // and ahead of the field that kept focus, which would act on it too.
    function handleKey(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return
      if (keepFocus) event.stopPropagation()
      onCloseRef.current()
    }
    document.addEventListener('keydown', handleKey, keepFocus)
    return () => document.removeEventListener('keydown', handleKey, keepFocus)
  }, [open, hover, keepFocus])

  useEffect(() => {
    if (!open) return
    // The first thing in it that takes focus, or the panel itself. Done
    // once it has been placed, so that focusing it does not scroll to
    // wherever it was drawn first.
    const frame = requestAnimationFrame(() => {
      if (hover || keepFocus) return
      const panel = panelRef.current
      // Something in it may have taken focus by itself already.
      if (panel?.contains(document.activeElement)) return
      const target = panel?.querySelector<HTMLElement>('[data-autofocus]') ?? panel
      target?.focus({ preventScroll: true })
    })

    // A press, or focus, anywhere else: Tab out of it, say, even from the
    // trigger before focus has moved in.
    function handleOutside(event: Event) {
      const target = event.target as Node
      if (contains(target) || triggerRef.current?.contains(target)) return
      onCloseRef.current()
    }
    document.addEventListener('pointerdown', handleOutside)
    document.addEventListener('focusin', handleOutside)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('pointerdown', handleOutside)
      document.removeEventListener('focusin', handleOutside)
    }
  }, [open, hover, keepFocus, triggerRef, contains])

  // A phone's back button or gesture closes it alone, and not what is under
  // it. Not with an entry in history, as for a dialog (see useBackCloses): a
  // filter changes the address while its list is open.
  useEffect(() => {
    if (!open || !window.CloseWatcher || !window.matchMedia('(pointer: coarse)').matches) return
    const watcher = new window.CloseWatcher()
    watcher.onclose = () => onCloseRef.current()
    return () => watcher.destroy()
  }, [open])

  /** Tab past either end of the panel. The panel sits at the end of the
   * page, so the browser would carry on from there: focus goes back to the
   * trigger instead, and the browser's own Tab carries on from it, onto
   * whatever follows it, or with Shift stops on the trigger itself. */
  function handleTab(event: KeyboardEvent<HTMLDivElement>) {
    const panel = event.currentTarget
    const tabbable = Array.from(panel.querySelectorAll<HTMLElement>(TABBABLE)).filter(
      (element) => element.tabIndex >= 0 && !element.matches(':disabled'),
    )
    const index = tabbable.indexOf(document.activeElement as HTMLElement)
    if (event.shiftKey ? index > 0 : index < tabbable.length - 1) return
    const trigger = triggerRef.current
    if (!trigger) return
    if (event.shiftKey) event.preventDefault()
    trigger.focus()
    onClose()
  }

  function dismiss() {
    onClose()
    returnFocus(triggerRef.current)
  }

  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    onKeyDown?.(event)
    // A key from a popover opened inside this one is that one's.
    if (!event.currentTarget.contains(event.target as Node)) return
    if (event.key === 'Tab') handleTab(event)
    if (event.key !== 'Escape') return
    event.stopPropagation()
    // Or the browser would ask the popover under this one to close too.
    event.preventDefault()
    dismiss()
  }

  if (!open && !closing) return null

  const common = {
    id,
    role: closing ? undefined : role,
    'data-popover': closing ? undefined : '',
    'aria-label': ariaLabel,
    onKeyDown: handleKey,
  }

  if (asSheet) {
    return createPortal(
      <NestedPanels.Provider value={nested}>
        <SheetPanel
          {...common}
          rootRef={rootRef}
          panelRef={setPanel}
          closing={closing}
          onClose={dismiss}
          onClosed={closed}
          header={shown.title && <p className="px-4 pb-2 text-[13px] font-medium text-ink-faint">{shown.title}</p>}
        >
          {/* As wide as the sheet, whatever it is beside its trigger. */}
          <div className={`${className} w-full! max-w-none! min-w-0!`}>{shown.children}</div>
        </SheetPanel>
      </NestedPanels.Provider>,
      document.body,
    )
  }

  const box = [BOX, closing ? CLOSING : OPENING, className].join(' ')

  return createPortal(
    <NestedPanels.Provider value={nested}>
      <div
        {...common}
        ref={setPanel}
        inert={closing}
        tabIndex={-1}
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        onAnimationEnd={(event) => {
          if (event.animationName === 'gl-disappear') closed()
        }}
        className={hover ? 'z-[70] outline-none' : box}
        style={hover ? { ...floatingStyles, padding: GAP } : floatingStyles}
      >
        {hover ? <div className={box}>{shown.children}</div> : shown.children}
      </div>
    </NestedPanels.Provider>,
    document.body,
  )
}
