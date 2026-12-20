import { useEffect, useMemo, useRef, type ReactNode } from 'react'

import { Popover } from './Popover'
import { PressShield } from './PressShield'

interface HeldGamesPreviewProps {
  /** What was held, which the list hangs off; null while there is none. */
  anchor: HTMLElement | null
  onClose: () => void
  'aria-label'?: string
  children: ReactNode
}

/**
 * The list of games a mouse previews by pointing (see GamesPreviewLink),
 * for a touch screen, where a long press on the row or the bar opens it
 * instead (see useHold): right under it, until a tap somewhere else or a
 * scroll of the page. A game's menu opened from it keeps it open.
 *
 * Like a menu, a tap anywhere else only closes it, rather than also
 * pressing whatever it lands on (see PressShield).
 */
export function HeldGamesPreview({ anchor, onClose, 'aria-label': ariaLabel, children }: HeldGamesPreviewProps) {
  const anchorRef = useMemo(() => ({ current: anchor }), [anchor])
  const panelRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  useEffect(() => {
    if (!anchor) return
    // The list's own scroll is reading it, not leaving it.
    function handleScroll(event: Event) {
      if (event.target instanceof Node && panelRef.current?.contains(event.target)) return
      onCloseRef.current()
    }
    document.addEventListener('scroll', handleScroll, { capture: true, passive: true })
    return () => document.removeEventListener('scroll', handleScroll, { capture: true })
  }, [anchor])

  return (
    <>
      <PressShield open={anchor !== null} onClose={onClose} />
      <Popover
        ref={panelRef}
        anchorRef={anchorRef}
        open={anchor !== null}
        onClose={onClose}
        placement="bottom"
        aria-label={ariaLabel}
        keepFocus
      >
        {children}
      </Popover>
    </>
  )
}
