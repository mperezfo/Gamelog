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
import { useNestedPanel } from '../hooks/useNestedPanel'

interface MenuActions {
  close: () => void
  /** Leaves a copy of the menu on screen to play its closing animation, for
   * an entry that leaves the page and takes the menu with it (see ghost). */
  leave: () => void
}

const CloseMenu = createContext<MenuActions>({ close: () => {}, leave: () => {} })

/**
 * Plays a panel's way out on a copy of it, drawn over everything at the end
 * of the page: for a menu whose entry leaves the page, which unmounts the
 * menu at once, halfway through its own closing animation or before it.
 * The copy is only a picture, out of the way of the pointer and of focus,
 * and goes once its animations end.
 */
function ghost(node: HTMLElement | null, animate: (copy: HTMLElement) => Animation[]) {
  if (!node || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const copy = node.cloneNode(true) as HTMLElement
  copy.inert = true
  copy.style.pointerEvents = 'none'
  // Not its way in again.
  for (const element of [copy, ...Array.from(copy.children)] as HTMLElement[]) element.style.animation = 'none'
  document.body.append(copy)
  void Promise.allSettled(animate(copy).map((animation) => animation.finished)).then(() => copy.remove())
}

interface ContextMenuProps {
  menu: ContextMenuState
  /** Names the menu for assistive technology. */
  label: string
  /** What the menu is about, above its entries: a game's cover and full
   * title, say, which also stands in for the tooltip a long press would
   * otherwise have shown. */
  header?: ReactNode
  /** See Popover's `keepFocus`: only for the menu a mouse opens. */
  keepFocus?: boolean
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
export function ContextMenu({ menu, label, header, keepFocus, children }: ContextMenuProps) {
  if (menu.source === 'touch') {
    return (
      <Sheet menu={menu} label={label} header={header}>
        {children}
      </Sheet>
    )
  }
  return (
    <AtPointer menu={menu} label={label} keepFocus={keepFocus}>
      {header && <div className="border-b border-line px-3 pt-2.5 pb-2.5">{header}</div>}
      <MenuBody label={label}>{children}</MenuBody>
    </AtPointer>
  )
}

interface MenuItemProps {
  icon?: ReactNode
  onSelect: () => void
  /** For an entry that leaves the page: the menu still plays its way out
   * (see ghost). */
  leavesPage?: boolean
  /** For one that deletes something, in the danger colour. */
  danger?: boolean
  children: ReactNode
}

export function MenuItem({ icon, onSelect, leavesPage = false, danger = false, children }: MenuItemProps) {
  return (
    <MenuAction
      role="menuitem"
      onSelect={onSelect}
      leavesPage={leavesPage}
      className={`flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm transition-colors duration-75 focus-visible:outline-none sm:py-2 ${
        danger ? 'text-danger hover:bg-danger-soft focus-visible:bg-danger-soft' : 'text-ink hover:bg-hover focus-visible:bg-hover'
      }`}
    >
      {icon && (
        <span className={`flex size-4 shrink-0 items-center justify-center ${danger ? '' : 'text-ink-muted'}`}>{icon}</span>
      )}
      <span className="min-w-0 flex-1">{children}</span>
    </MenuAction>
  )
}

/** A button anywhere in a menu, its header included, that does something
 * and closes the menu, like an entry (see MenuItem). */
export function MenuAction({
  onSelect,
  leavesPage = false,
  role,
  className,
  tooltip,
  children,
}: {
  onSelect: () => void
  /** See MenuItem's `leavesPage`. */
  leavesPage?: boolean
  role?: 'menuitem'
  className?: string
  tooltip?: string
  children: ReactNode
}) {
  const { close, leave } = useContext(CloseMenu)
  return (
    <button
      type="button"
      role={role}
      data-menu-action=""
      data-tooltip={tooltip}
      // Pressing it leaves focus where it was: in the menu, or in the field
      // a menu that keeps focus was opened from (see Popover's keepFocus).
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        if (leavesPage) leave()
        // Before closing, while the menu still counts as part of a popover
        // it was opened from (see clipboard's copyText).
        onSelect()
        close()
      }}
      className={className}
    >
      {children}
    </button>
  )
}

/** A thin line between groups of a menu's entries. */
export function MenuSeparator() {
  return <div role="separator" className="border-t border-line" />
}

/** The entries, the same in every kind of panel. The arrow keys move
 * between them. */
function MenuBody({ label, children }: { label: string; children: ReactNode }) {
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
    // No padding of its own: an entry's highlight reaches the panel's edges.
    <div role="menu" aria-label={label} onKeyDown={handleKeyDown} className="flex flex-col">
      {children}
    </div>
  )
}

/** How soon after a right-click opens a menu its release, where it was
 * pressed, is still that click's rather than a choice. */
const RELEASE_GRACE_MS = 300

/** A popover opened where the pointer was. It hangs off an empty point
 * drawn there, which stays put after it closes, so that it fades out in
 * place.
 *
 * Like a desktop's own menus, a click anywhere else only closes it, rather
 * than also pressing whatever it lands on: an invisible shield covers the
 * page while it is open, with a plain arrow for a pointer, and stays until
 * the click that closed the menu is over. A turn of the wheel closes it
 * too, and a right-click elsewhere opens the menu there instead. */
function AtPointer({
  menu,
  label,
  keepFocus,
  children,
}: {
  menu: ContextMenuState
  label: string
  keepFocus?: boolean
  children: ReactNode
}) {
  const pointRef = useRef<HTMLSpanElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const shieldRef = useRef<HTMLDivElement>(null)
  // The shield's press that closed the menu, until its click is done.
  const [pressing, setPressing] = useState(false)
  const shielded = menu.open || pressing
  // A press on the shield closes this menu, but not a popover it was
  // opened from.
  const [shieldContains] = useState(() => (node: Node) => Boolean(shieldRef.current?.contains(node)))
  useNestedPanel(shielded, shieldContains)
  const actions: MenuActions = {
    close: menu.close,
    leave: () =>
      ghost(panelRef.current, (copy) => [
        copy.animate([{ opacity: 0 }], { duration: 100, easing: 'ease-in', fill: 'forwards' }),
      ]),
  }
  // Press, drag, release: the right button held down from opening the menu
  // and let go over an entry chooses it, as in a desktop's own menus. Not
  // where it was pressed, which is only the end of a plain right-click.
  const { open, point } = menu
  useEffect(() => {
    if (!open) return
    const openedAt = performance.now()
    function handleRelease(event: globalThis.MouseEvent) {
      if (event.button !== 2) return
      const still = Math.hypot(event.clientX - point.x, event.clientY - point.y) <= 4
      if (still && performance.now() - openedAt < RELEASE_GRACE_MS) return
      const action = (event.target as Element | null)?.closest<HTMLElement>('[data-menu-action]')
      if (action && panelRef.current?.contains(action)) action.click()
    }
    document.addEventListener('mouseup', handleRelease, true)
    return () => document.removeEventListener('mouseup', handleRelease, true)
  }, [open, point])

  // Only once the menu has been opened: every game on a page has one.
  const [used, setUsed] = useState(menu.open)
  if (menu.open && !used) setUsed(true)
  return (
    <>
      {used &&
        createPortal(
          <span
            // A new point for a new place, which the popover then measures
            // afresh: moving the same one would leave it where it was.
            key={`${menu.point.x},${menu.point.y}`}
            ref={pointRef}
            aria-hidden="true"
            className="pointer-events-none fixed size-0"
            style={{ left: menu.point.x, top: menu.point.y }}
          />,
          document.body,
        )}
      {shielded &&
        createPortal(
          <div
            ref={shieldRef}
            aria-hidden="true"
            className="fixed inset-0 z-[69] cursor-default"
            onPointerDown={() => {
              setPressing(true)
              menu.close()
            }}
            // Nor does it take focus away from where it was, such as the
            // search box the menu was opened from.
            onMouseDown={(event) => event.preventDefault()}
            // After the click, which a browser sends right after this.
            onPointerUp={() => setTimeout(() => setPressing(false))}
            onPointerCancel={() => setPressing(false)}
            onContextMenu={(event) => {
              event.preventDefault()
              setPressing(false)
              // A right-click elsewhere opens the menu of what is there, as
              // if this one had not been open: passed on to whatever the
              // shield covers at that point.
              const shield = event.currentTarget
              shield.style.pointerEvents = 'none'
              const below = document.elementFromPoint(event.clientX, event.clientY)
              shield.style.pointerEvents = ''
              below?.dispatchEvent(
                new MouseEvent('contextmenu', {
                  bubbles: true,
                  cancelable: true,
                  clientX: event.clientX,
                  clientY: event.clientY,
                  button: 2,
                }),
              )
            }}
            onWheel={menu.close}
          />,
          document.body,
        )}
      <Popover
        ref={panelRef}
        anchorRef={pointRef}
        triggerRef={menu.anchorRef}
        open={menu.open}
        onClose={menu.close}
        placement={menu.placement ?? 'bottom-start'}
        aria-label={label}
        keepFocus={keepFocus}
        className="w-64 overflow-hidden"
      >
        <CloseMenu.Provider value={actions}>{children}</CloseMenu.Provider>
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

/** How far down a sheet has to be dragged to close it, or how fast, in
 * pixels per millisecond, for a flick; and how far a finger moves down
 * before a press becomes a drag rather than a tap. */
const DISMISS_PX = 80
const FLICK_SPEED = 0.5
const DRAG_SLOP = 6

interface DragStart {
  x: number
  y: number
  time: number
  dragging: boolean
}

/**
 * A sheet that rises from the bottom of the screen, within a thumb's
 * reach, over a dimmed page. Dragged down from anywhere on it, it follows
 * the finger, and closes once
 * let go far enough down or flicked; short of that, it springs back. A
 * drag that starts on an entry does not also choose it.
 *
 * Opened from inside a popover (a row of the calendar's list), it counts as
 * part of that popover, which stays open under it.
 */
function Sheet({
  menu,
  label,
  header,
  children,
}: {
  menu: ContextMenuState
  label: string
  header?: ReactNode
  children: ReactNode
}) {
  const [closing, closed] = useClosing(menu.open)
  const panelRef = useModalPanel(menu)
  const [drag, setDrag] = useState<number | null>(null)
  const [start, setStart] = useState<DragStart | null>(null)
  const draggedRef = useRef(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const [contains] = useState(() => (node: Node) => Boolean(rootRef.current?.contains(node)))
  useNestedPanel(menu.open, contains)
  if (!menu.open && !closing) return null

  const actions: MenuActions = {
    close: menu.close,
    leave: () =>
      ghost(rootRef.current, (copy) => {
        const [backdrop, panel] = Array.from(copy.children) as HTMLElement[]
        const timing: KeyframeAnimationOptions = { duration: 180, easing: 'ease-in', fill: 'forwards' }
        return [backdrop.animate([{ opacity: 0 }], timing), panel.animate([{ translate: '0 100%' }], timing)]
      }),
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    draggedRef.current = false
    setStart({ x: event.clientX, y: event.clientY, time: performance.now(), dragging: false })
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!start) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (!start.dragging) {
      // Down, and more down than sideways: a drag. Anything else is a tap
      // that wobbled, or a scroll, and no longer a drag at all.
      if (dy > DRAG_SLOP && dy > Math.abs(dx)) {
        event.currentTarget.setPointerCapture(event.pointerId)
        setStart({ ...start, dragging: true })
      } else if (Math.abs(dx) > DRAG_SLOP || dy < -DRAG_SLOP) {
        setStart(null)
      }
      return
    }
    setDrag(Math.max(0, dy))
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    if (!start) return
    setStart(null)
    if (!start.dragging) return
    draggedRef.current = true
    const distance = Math.max(0, event.clientY - start.y)
    const speed = distance / Math.max(1, performance.now() - start.time)
    if (distance > DISMISS_PX || speed > FLICK_SPEED) {
      // It goes on down from where it was let go (see gl-sheet-out).
      menu.close()
    } else {
      setDrag(null)
    }
  }

  const dragHandlers = {
    onPointerDown: handlePointerDown,
    onPointerMove: handlePointerMove,
    onPointerUp: handlePointerUp,
    onPointerCancel: () => {
      setStart(null)
      setDrag(null)
    },
  }

  return createPortal(
    <div ref={rootRef} className="fixed inset-0 z-[70]" inert={closing}>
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
        {...dragHandlers}
        onClickCapture={(event) => {
          if (!draggedRef.current) return
          draggedRef.current = false
          event.preventDefault()
          event.stopPropagation()
        }}
        onAnimationEnd={(event) => {
          if (event.animationName !== 'gl-sheet-out') return
          setDrag(null)
          closed()
        }}
        className={`absolute inset-x-0 bottom-0 max-h-[80dvh] overflow-y-auto overscroll-contain touch-none rounded-t-2xl bg-surface pb-[env(safe-area-inset-bottom)] shadow-dialog outline-none sm:mx-auto sm:w-96 ${
          closing
            ? 'animate-[gl-sheet-out_180ms_ease-in_forwards]'
            : `animate-[gl-sheet-in_240ms_cubic-bezier(0.2,0.8,0.2,1)] ${start?.dragging ? '' : 'transition-[translate] duration-200 ease-out'}`
        }`}
        style={drag ? { translate: `0 ${drag}px` } : undefined}
      >
        <div aria-hidden="true" className="flex h-6 items-center justify-center">
          <div className="h-1 w-9 rounded-full bg-line-strong" />
        </div>
        <CloseMenu.Provider value={actions}>
          {header && <div className="border-b border-line px-3 pt-0.5 pb-2.5">{header}</div>}
          <MenuBody label={label}>{children}</MenuBody>
        </CloseMenu.Provider>
      </div>
    </div>,
    document.body,
  )
}
