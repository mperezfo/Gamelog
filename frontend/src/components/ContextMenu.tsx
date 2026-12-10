import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'

import type { ContextMenuState } from '../hooks/useContextMenu'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { useMouseMenuStyle, useTouchMenuStyle } from '../lib/menuStyle'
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
 */
export function ContextMenu({ menu, label, header, children }: ContextMenuProps) {
  const touchStyle = useTouchMenuStyle()
  const mouseStyle = useMouseMenuStyle()
  const style = menu.source === 'touch' ? touchStyle : mouseStyle

  const body = (
    <CloseMenu.Provider value={menu.close}>
      <MenuBody label={label} header={header}>
        {children}
      </MenuBody>
    </CloseMenu.Provider>
  )

  if (style === 'sheet') return <Sheet menu={menu}>{body}</Sheet>
  if (style === 'lift') return <Lift menu={menu}>{body}</Lift>
  return (
    <Anchored menu={menu} atPoint={style === 'finger' || style === 'pointer'} label={label}>
      {body}
    </Anchored>
  )
}

interface MenuItemProps {
  icon?: ReactNode
  onSelect: () => void
  children: ReactNode
}

export function MenuItem({ icon, onSelect, children }: MenuItemProps) {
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

/** A popover hanging off the element, or off where it was pressed. */
function Anchored({
  menu,
  atPoint,
  label,
  children,
}: {
  menu: ContextMenuState
  atPoint: boolean
  label: string
  children: ReactNode
}) {
  const pointRef = useRef<HTMLSpanElement>(null)
  return (
    <>
      {atPoint &&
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
        anchorRef={atPoint ? pointRef : menu.anchorRef}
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
    // Once it is drawn: a lifted menu waits a render for its element's size.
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

/** A sheet that rises from the bottom of the screen, within a thumb's
 * reach, over a dimmed page. */
function Sheet({ menu, children }: { menu: ContextMenuState; children: ReactNode }) {
  const [closing, closed] = useClosing(menu.open)
  const panelRef = useModalPanel(menu)
  if (!menu.open && !closing) return null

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
          if (event.animationName === 'gl-sheet-out') closed()
        }}
        className={`absolute inset-x-0 bottom-0 max-h-[80dvh] overflow-y-auto overscroll-contain rounded-t-2xl bg-surface pb-[max(env(safe-area-inset-bottom),0.5rem)] shadow-dialog outline-none sm:inset-x-auto sm:left-1/2 sm:w-96 sm:-translate-x-1/2 ${
          closing
            ? 'animate-[gl-sheet-out_180ms_ease-in_forwards]'
            : 'animate-[gl-sheet-in_240ms_cubic-bezier(0.2,0.8,0.2,1)]'
        }`}
      >
        <div aria-hidden="true" className="mx-auto mt-2 mb-1 h-1 w-9 rounded-full bg-line-strong" />
        {children}
      </div>
    </div>,
    document.body,
  )
}

/** Between the lifted element and the menu, and the least either keeps from
 * the edges of the screen. */
const LIFT_GAP = 10
const LIFT_MARGIN = 8
/** How much bigger the element grows as it lifts. */
const LIFT_SCALE = 1.04

/**
 * The element itself lifts off a blurred, dimmed page, with the menu right
 * under it (or over it, where there is no room under), the way iOS does.
 * What lifts is a copy of the element, drawn above everything else: the
 * element itself may sit inside something that clips it or stacks below.
 */
function Lift({ menu, children }: { menu: ContextMenuState; children: ReactNode }) {
  const [closing, closed] = useClosing(menu.open)
  const panelRef = useModalPanel(menu)
  const { frame } = menu
  const [shift, setShift] = useState(0)
  const [menuTop, setMenuTop] = useState(0)
  // Grows once it is in place, and settles back each time it opens again.
  const [lifted, setLifted] = useState(false)
  const [wasOpen, setWasOpen] = useState(menu.open)
  if (menu.open !== wasOpen) {
    setWasOpen(menu.open)
    if (menu.open) setLifted(false)
  }

  // Once both are drawn: the menu under the element if it fits, else over
  // it, else at the bottom of the screen with the element moved up to make
  // room.
  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!menu.open || !frame || !panel) return
    const menuHeight = panel.offsetHeight
    const grown = (frame.height * (LIFT_SCALE - 1)) / 2
    const below = frame.top + frame.height + grown + LIFT_GAP
    const above = frame.top - grown - LIFT_GAP - menuHeight
    const limit = window.innerHeight - LIFT_MARGIN
    if (below + menuHeight <= limit) {
      setMenuTop(below)
      setShift(0)
    } else if (above >= LIFT_MARGIN) {
      setMenuTop(above)
      setShift(0)
    } else {
      setMenuTop(limit - menuHeight)
      setShift(limit - menuHeight - below)
    }
    const raf = requestAnimationFrame(() => setLifted(true))
    return () => cancelAnimationFrame(raf)
  }, [menu.open, frame, panelRef])

  const copyRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const anchor = menu.anchorRef.current
    const holder = copyRef.current
    if (!menu.open || !anchor || !holder) return
    const copy = anchor.cloneNode(true) as HTMLElement
    for (const name of ['data-holding', 'data-tap', 'data-context-menu', 'id', 'aria-describedby']) {
      copy.removeAttribute(name)
    }
    copy.style.width = '100%'
    copy.style.height = '100%'
    copy.style.margin = '0'
    holder.replaceChildren(copy)
  }, [menu.open, menu.anchorRef, frame])

  if (!menu.open && !closing) return null

  const menuWidth = Math.min(256, window.innerWidth - LIFT_MARGIN * 2)
  const menuLeft = Math.min(Math.max(frame.left, LIFT_MARGIN), window.innerWidth - LIFT_MARGIN - menuWidth)
  const fade = closing ? 'animate-[gl-disappear_160ms_ease-in_forwards]' : 'animate-[gl-appear_160ms_ease-out]'

  return createPortal(
    <div
      className="fixed inset-0 z-[70]"
      inert={closing}
      onAnimationEnd={(event) => {
        if (event.animationName === 'gl-disappear' && event.target === event.currentTarget.firstChild) closed()
      }}
    >
      <div
        aria-hidden="true"
        onClick={menu.close}
        className={`absolute inset-0 touch-none bg-black/30 backdrop-blur-md ${fade}`}
      />
      <div
        ref={copyRef}
        aria-hidden="true"
        className="pointer-events-none absolute rounded-control shadow-dialog transition-[scale,translate] duration-200 ease-out"
        style={{
          left: frame.left,
          top: frame.top,
          width: frame.width,
          height: frame.height,
          scale: lifted && !closing ? LIFT_SCALE : 1,
          translate: `0 ${lifted ? shift : 0}px`,
        }}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`absolute overflow-hidden rounded-control border border-line bg-surface shadow-popover outline-none ${fade}`}
        style={{ left: menuLeft, top: menuTop, width: menuWidth }}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}
