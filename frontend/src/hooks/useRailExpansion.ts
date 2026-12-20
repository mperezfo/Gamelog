import { useCallback, useEffect, useRef, useState, type FocusEvent, type MouseEvent } from 'react'

/**
 * Whether the sidebar's collapsed rail is widened for the pointer or the
 * focus inside it, or for a link's menu opened from it. `railHandlers` and
 * `asideRef` go on the sidebar, `onMenuOpenChange` on its links' menus, and
 * `collapse` forgets the hover and the focus, for a click that should
 * narrow the rail under the pointer.
 */
export function useRailExpansion() {
  // Hover and keyboard focus are tracked separately, not folded into one
  // "interacting" flag: typing in the search box can easily outlast the
  // pointer staying over the sidebar (reading results while the mouse
  // drifts off, say), and a single flag cleared by mouseleave would collapse
  // the rail out from under a still-focused search box.
  const [hovering, setHovering] = useState(false)
  const [focusWithin, setFocusWithin] = useState(false)
  // A link's menu covers the page while it is open (see ContextMenu), which
  // takes the pointer, and with it the hover, off the rail: it stays open
  // under its menu until that closes.
  const [menuOpen, setMenuOpen] = useState(false)
  // Once the menu closes, the rail goes back to following the pointer and
  // the focus, though neither has told it anything meanwhile: the pointer
  // may have left the rail with no mouseleave to say so (the menu's shield
  // was over it), and Escape puts focus back on the link, which would hold
  // the rail open until something else is clicked. So the pointer's last
  // place is kept, and the rail stays open only if it is over it. The focus
  // is only kept if it is being moved with the keyboard (see
  // installInputModality), as it would be after opening the menu with the
  // menu key.
  const asideRef = useRef<HTMLElement>(null)
  const pointerRef = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => {
    function handleMouseMove(event: globalThis.MouseEvent) {
      pointerRef.current = { x: event.clientX, y: event.clientY }
    }
    document.addEventListener('mousemove', handleMouseMove, { capture: true, passive: true })
    return () => document.removeEventListener('mousemove', handleMouseMove, { capture: true })
  }, [])
  const handleMenuOpenChange = useCallback((open: boolean) => {
    setMenuOpen(open)
    if (open) return
    const point = pointerRef.current
    const rect = asideRef.current?.getBoundingClientRect()
    setHovering(
      Boolean(point && rect && point.x >= rect.left && point.x < rect.right && point.y >= rect.top && point.y < rect.bottom),
    )
    if (document.documentElement.dataset.input === 'keyboard') return
    setFocusWithin(false)
    // Let go of the link too, as after a click (see blurAfterClick): left
    // focused, it is focused again whenever the window comes back from
    // another one, which would open the rail by itself.
    const focused = document.activeElement
    if (focused instanceof HTMLElement && asideRef.current?.contains(focused)) focused.blur()
  }, [])

  // A tab sent to the background takes no mouseleave with it: a middle
  // click that opens a section in a new tab, say, would come back to a rail
  // still expanded with the pointer long gone. Moving over the rail again
  // brings the hover back (see onMouseMove below).
  useEffect(() => {
    function handleVisibilityChange() {
      if (document.hidden) setHovering(false)
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange)
  }, [])

  function handleBlur(event: FocusEvent<HTMLElement>) {
    if (!event.currentTarget.contains(event.relatedTarget)) setFocusWithin(false)
  }

  return {
    asideRef,
    expanded: hovering || focusWithin || menuOpen,
    railHandlers: {
      onMouseEnter: (event: MouseEvent<HTMLElement>) => setHovering(event.currentTarget.contains(event.target as Node)),
      onMouseLeave: () => setHovering(false),
      // Only ever a change after the tab was hidden with the pointer over
      // the rail: otherwise it is already true, and setting it again does
      // nothing. A link's menu, and the shield over the page around it, are
      // drawn elsewhere but belong to the rail in React's tree, so their
      // events bubble up here: the pointer over them is not over the rail,
      // and no mouseleave would ever say so once they are gone.
      onMouseMove: (event: MouseEvent<HTMLElement>) => setHovering(event.currentTarget.contains(event.target as Node)),
      onFocus: (event: FocusEvent<HTMLElement>) => {
        if (event.currentTarget.contains(event.target)) setFocusWithin(true)
      },
      onBlur: handleBlur,
    },
    onMenuOpenChange: handleMenuOpenChange,
    collapse: () => {
      setHovering(false)
      setFocusWithin(false)
    },
  }
}
