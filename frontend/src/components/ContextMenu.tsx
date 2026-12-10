import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'

import type { ContextMenuState } from '../hooks/useContextMenu'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { Popover } from './Popover'

const CloseMenu = createContext<() => void>(() => {})

interface ContextMenuProps {
  menu: ContextMenuState
  /** Names the menu for assistive technology. */
  label: string
  /** What the menu is about, above its entries: a game's cover and full
   * title, say, which also stands in for the tooltip a long press would
   * otherwise have shown. */
  header?: ReactNode
  children: ReactNode
}

/**
 * The app's own context menu (see useContextMenu), in place of the
 * browser's. Its entries are MenuItems; choosing one closes it.
 *
 * Held on a touch screen it is a sheet rising from the bottom of the
 * screen, within reach of the thumb and clear of the finger that opened it;
 * right-clicked it opens at the pointer, like any desktop menu.
 */
export function ContextMenu({ menu, label, header, children }: ContextMenuProps) {
  const body = (
    <CloseMenu.Provider value={menu.close}>
      <MenuBody label={label} header={header}>
        {children}
      </MenuBody>
    </CloseMenu.Provider>
  )

  if (menu.source === 'touch') return <Sheet menu={menu}>{body}</Sheet>
  return (
    <AtPointer menu={menu} label={label}>
      {body}
    </AtPointer>
  )
}

interface MenuItemProps {
  /** A small glyph before the label. */
  icon?: ReactNode
  /** A picture before the label instead, at its own size (a cover, say). */
  media?: ReactNode
  onSelect: () => void
  children: ReactNode
}

export function MenuItem({ icon, media, onSelect, children }: MenuItemProps) {
  const close = useContext(CloseMenu)
  return (
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        onSelect()
        close()
      }}
      className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm text-ink transition-colors duration-75 hover:bg-hover focus-visible:bg-hover focus-visible:outline-none sm:py-2"
    >
      {icon && <span className="flex size-4 shrink-0 items-center justify-center text-ink-muted">{icon}</span>}
      {media}
      <span className="min-w-0 flex-1">{children}</span>
    </button>
  )
}

/** The header and the entries, the same in every kind of panel. The arrow
 * keys move between the entries. */
function MenuBody({ label, header, children }: { label: string; header?: ReactNode; children: ReactNode }) {
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    const index = items.indexOf(document.activeElement as HTMLElement)
    const step = event.key === 'ArrowDown' ? 1 : -1
    const next = index === -1 ? (step === 1 ? 0 : items.length - 1) : (index + step + items.length) % items.length
    items[next]?.focus()
  }

  return (
    <div role="menu" aria-label={label} onKeyDown={handleKeyDown} className="flex flex-col py-1">
      {header && <div className="mb-1 border-b border-line px-3 pt-1.5 pb-2.5">{header}</div>}
      {children}
    </div>
  )
}

/** A popover opened where the pointer was. It hangs off an empty point
 * drawn there, which stays put after it closes, so that it fades out in
 * place. */
function AtPointer({ menu, label, children }: { menu: ContextMenuState; label: string; children: ReactNode }) {
  const pointRef = useRef<HTMLSpanElement>(null)
  // Only once the menu has been opened: every game on a page has one.
  const [used, setUsed] = useState(menu.open)
  if (menu.open && !used) setUsed(true)
  return (
    <>
      {used &&
        createPortal(
          <span
            ref={pointRef}
            aria-hidden="true"
            className="pointer-events-none fixed size-0"
            style={{ left: menu.point.x, top: menu.point.y }}
          />,
          document.body,
        )}
      <Popover
        anchorRef={pointRef}
        triggerRef={menu.anchorRef}
        open={menu.open}
        onClose={menu.close}
        placement="bottom-start"
        aria-label={label}
        className="w-64 overflow-hidden"
      >
        {children}
      </Popover>
    </>
  )
}

/** Keeps a panel on screen while it plays its closing animation. */
function useClosing(open: boolean) {
  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const [closing, setClosing] = useState(false)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    setClosing(!open && !reduceMotion)
  }
  return [closing, () => setClosing(false)] as const
}

/** Focus into the panel as it opens, Escape to close it, and focus back on
 * what it is about afterwards. */
function useModalPanel(menu: ContextMenuState) {
  const panelRef = useRef<HTMLDivElement>(null)
  const { open, close, anchorRef } = menu
  useEffect(() => {
    if (!open) return
    // Once it is drawn.
    const frame = requestAnimationFrame(() => panelRef.current?.focus({ preventScroll: true }))
    function handleKey(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      close()
      anchorRef.current?.focus({ preventScroll: true })
    }
    document.addEventListener('keydown', handleKey, true)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('keydown', handleKey, true)
    }
  }, [open, close, anchorRef])
  return panelRef
}

/** How far down the sheet's handle has to be dragged to close it, or how
 * fast, in pixels per millisecond, for a flick. */
const DISMISS_PX = 80
const FLICK_SPEED = 0.5

/** A sheet that rises from the bottom of the screen, within a thumb's
 * reach, over a dimmed page. Dragging its handle down closes it; let go
 * before it has gone far enough, it springs back. */
function Sheet({ menu, children }: { menu: ContextMenuState; children: ReactNode }) {
  const [closing, closed] = useClosing(menu.open)
  const panelRef = useModalPanel(menu)
  const [drag, setDrag] = useState<number | null>(null)
  const [dragStart, setDragStart] = useState<{ y: number; time: number } | null>(null)
  if (!menu.open && !closing) return null

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragStart({ y: event.clientY, time: performance.now() })
    setDrag(0)
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!dragStart) return
    setDrag(Math.max(0, event.clientY - dragStart.y))
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    const start = dragStart
    if (!start) return
    setDragStart(null)
    const distance = Math.max(0, event.clientY - start.y)
    const speed = distance / Math.max(1, performance.now() - start.time)
    if (distance > DISMISS_PX || (distance > 10 && speed > FLICK_SPEED)) {
      // It goes on down from where it was let go (see gl-sheet-out).
      menu.close()
    } else {
      setDrag(null)
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[70]" inert={closing}>
      <div
        aria-hidden="true"
        onClick={menu.close}
        className={`absolute inset-0 touch-none bg-black/40 ${
          closing ? 'animate-[gl-disappear_180ms_ease-in_forwards]' : 'animate-[gl-appear_180ms_ease-out]'
        }`}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        onAnimationEnd={(event) => {
          if (event.animationName !== 'gl-sheet-out') return
          setDrag(null)
          closed()
        }}
        className={`absolute inset-x-0 bottom-0 max-h-[80dvh] overflow-y-auto overscroll-contain rounded-t-2xl bg-surface pb-[max(env(safe-area-inset-bottom),0.5rem)] shadow-dialog outline-none sm:mx-auto sm:w-96 ${
          closing
            ? 'animate-[gl-sheet-out_180ms_ease-in_forwards]'
            : `animate-[gl-sheet-in_240ms_cubic-bezier(0.2,0.8,0.2,1)] ${dragStart ? '' : 'transition-[translate] duration-200 ease-out'}`
        }`}
        style={drag ? { translate: `0 ${drag}px` } : undefined}
      >
        <div
          aria-hidden="true"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={() => {
            setDragStart(null)
            setDrag(null)
          }}
          className="flex h-6 w-full cursor-grab touch-none items-center justify-center active:cursor-grabbing"
        >
          <div className="h-1 w-9 rounded-full bg-line-strong" />
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}
