import { useMemo, useRef, type FocusEvent, type PointerEvent } from 'react'

import type { Highlight, SetPreview } from '../lib/stats'

/**
 * What makes the items of a list (the rows of a breakdown, the bars of the
 * scores) preview their highlight while pointed at or reached with the
 * keyboard: `list` goes on the element around them, `item` on each one.
 *
 * Only a real pointer previews: on a touch screen a tap fires the enter
 * events too, and the preview would then outlast unpinning the item. Focus
 * is the same: only the keyboard's, not the one a click leaves.
 *
 * The pointer lets go of an item on leaving the whole list, not the item.
 * Even with items that touch, Firefox can find only the list under the
 * pointer for a pixel between two of them, when they do not start on a
 * whole pixel, and the preview would flicker off and back on there.
 *
 * Leaving the list or losing focus only ever takes back that item's own
 * preview. Pressing on another item blurs the one clicked before it, and
 * that blur would otherwise wipe the new one's preview while the button is
 * held, flashing the pinned highlight back until the click lands.
 *
 * What it returns stays the same from one render to the next, for a
 * memoized item.
 */
export function useHighlightPreview(onPreview: SetPreview) {
  // The item the pointer reached last, until it leaves the list.
  const pointed = useRef<string | null>(null)
  return useMemo(() => {
    const release = (key: string | null) => onPreview((current) => (current?.key === key ? null : current))

    return {
      list: {
        onPointerLeave: () => {
          release(pointed.current)
          pointed.current = null
        },
      },
      item: (highlight: Highlight) => ({
        onPointerEnter: (event: PointerEvent) => {
          if (event.pointerType !== 'mouse') return
          pointed.current = highlight.key
          onPreview(highlight)
        },
        onFocus: (event: FocusEvent<HTMLElement>) => {
          if (event.target.matches(':focus-visible')) onPreview(highlight)
        },
        onBlur: () => release(highlight.key),
      }),
    }
  }, [onPreview])
}
