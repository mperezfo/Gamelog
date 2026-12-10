import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { Popover } from './Popover'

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
 * pressing whatever it lands on: an invisible shield covers the page while
 * it is open, and stays until that tap is over.
 */
export function HeldGamesPreview({ anchor, onClose, 'aria-label': ariaLabel, children }: HeldGamesPreviewProps) {
  const anchorRef = useMemo(() => ({ current: anchor }), [anchor])
  const panelRef = useRef<HTMLDivElement>(null)
  // The shield's press that closed the list, until its click is done.
  const [pressing, setPressing] = useState(false)
  const releaseTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(releaseTimer.current), [])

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
      {(anchor !== null || pressing) &&
        createPortal(
          <div
            aria-hidden="true"
            className="fixed inset-0 z-[69]"
            onPointerDown={() => {
              setPressing(true)
              onClose()
            }}
            // A tap's click comes after the finger lifts, not always in the
            // same go: the shield waits for it, or a moment if none comes.
            onPointerUp={() => {
              clearTimeout(releaseTimer.current)
              releaseTimer.current = setTimeout(() => setPressing(false), 400)
            }}
            onClick={() => {
              clearTimeout(releaseTimer.current)
              setPressing(false)
            }}
            onPointerCancel={() => setPressing(false)}
            onContextMenu={(event) => event.preventDefault()}
          />,
          document.body,
        )}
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
