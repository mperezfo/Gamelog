import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'

import { isGameMenuOpen, useGameMenuIsOpen } from '../lib/gameMenu'

/** How long the pointer rests on something before its preview opens, so
 * that passing over it on the way somewhere else does not flash it. */
const OPEN_DELAY_MS = 300

/** How long a preview stays once the pointer has left both what opened it
 * and the preview itself, so that a pointer cutting a corner between them
 * does not close it. */
const CLOSE_GRACE_MS = 150

/**
 * When a games preview pointed at with a mouse opens and closes, for one or
 * several things that open one (the bars of a chart, say, each with a key).
 * Moving from one of them to the next while a preview shows switches it at
 * once, without waiting all over again. A touch screen has no hover, so
 * there nothing opens.
 *
 * A game's menu opened from the preview keeps it open while it shows, even
 * as the pointer leaves for the menu or the page under it: the preview
 * closes once the menu has, if the pointer has not come back to it. So does
 * anything else that sets `held`, such as the menu of the link that opened
 * it (see GamesPreviewLink). A preview not yet shown when that opens is not
 * shown at all.
 */
export function useHoverPreview<K>({ held = false }: { held?: boolean } = {}) {
  const [open, setOpen] = useState<K | null>(null)
  const openRef = useRef<K | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  // The pointer left while a game's menu was open.
  const leftRef = useRef(false)
  const hold = useGameMenuIsOpen() || held
  const holdRef = useRef(hold)
  useEffect(() => {
    holdRef.current = hold
  }, [hold])

  const set = useCallback((next: K | null) => {
    openRef.current = next
    setOpen(next)
  }, [])

  useEffect(() => {
    if (hold) {
      if (openRef.current === null) clearTimeout(timer.current)
      return
    }
    if (!leftRef.current) return
    leftRef.current = false
    if (openRef.current !== null) timer.current = setTimeout(() => set(null), CLOSE_GRACE_MS)
  }, [hold, set])

  return {
    open,
    /** The pointer reached what opens the preview of `key`. */
    enter: (key: K, event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      clearTimeout(timer.current)
      leftRef.current = false
      if (openRef.current !== null) set(key)
      else timer.current = setTimeout(() => set(key), OPEN_DELAY_MS)
    },
    /** The pointer left it, or the preview. */
    leave: (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      clearTimeout(timer.current)
      if (isGameMenuOpen() || holdRef.current) {
        leftRef.current = true
        return
      }
      if (openRef.current !== null) timer.current = setTimeout(() => set(null), CLOSE_GRACE_MS)
    },
    /** The pointer is over the preview itself. */
    keep: () => {
      clearTimeout(timer.current)
      leftRef.current = false
    },
    close: () => {
      clearTimeout(timer.current)
      set(null)
    },
  }
}
