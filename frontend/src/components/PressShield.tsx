import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { useNestedPanel } from '../hooks/useNestedPanel'

/**
 * An invisible cover over the page while a panel is open, so that, like a
 * desktop's own menus, a click anywhere else only closes the panel rather
 * than also pressing whatever it lands on. It has a plain arrow for a
 * pointer, and stays until the click that closed the panel is over. A turn
 * of the wheel closes the panel too, and a right-click elsewhere opens the
 * menu of what is there instead, as if the panel had not been open.
 *
 * Render it right before the panel: it is drawn at the panels' own level
 * (see Popover), and added to the page just before its panel, so that it
 * lies under that panel but over every panel opened before it, such as a
 * popover a menu was opened from. A click on that popover then closes the
 * menu without also pressing what is under it there. Pressing the shield
 * closes this panel but not that popover, of which it counts as a part.
 */
export function PressShield({ open, onClose }: { open: boolean; onClose: () => void }) {
  const shieldRef = useRef<HTMLDivElement>(null)
  // The press that closed the panel, until its click is done.
  const [pressing, setPressing] = useState(false)
  const releaseTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(releaseTimer.current), [])
  const shielded = open || pressing
  const [shieldContains] = useState(() => (node: Node) => Boolean(shieldRef.current?.contains(node)))
  useNestedPanel(shielded, shieldContains)

  if (!shielded) return null
  return createPortal(
    <div
      ref={shieldRef}
      aria-hidden="true"
      className="fixed inset-0 z-[70] cursor-default"
      onPointerDown={() => {
        setPressing(true)
        onClose()
      }}
      // Nor does it take focus away from where it was, such as the search
      // box a menu was opened from.
      onMouseDown={(event) => event.preventDefault()}
      // After the click. A tap's click comes after the finger lifts, not
      // always in the same go: the shield waits for it, or a moment if none
      // comes.
      onPointerUp={() => {
        clearTimeout(releaseTimer.current)
        releaseTimer.current = setTimeout(() => setPressing(false), 400)
      }}
      onClick={() => {
        clearTimeout(releaseTimer.current)
        setPressing(false)
      }}
      onPointerCancel={() => setPressing(false)}
      onContextMenu={(event) => {
        event.preventDefault()
        setPressing(false)
        // Passed on to whatever the shield covers at that point.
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
      onWheel={onClose}
    />,
    document.body,
  )
}
