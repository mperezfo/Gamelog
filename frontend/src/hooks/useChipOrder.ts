import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'

import {
  MouseSensor,
  useSensor,
  useSensors,
  type ClientRect,
  type DragMoveEvent,
  type DragStartEvent,
} from '@dnd-kit/core'

import { swallowNextClick } from '../lib/longPress'
import { placeOf, slidePlace, type Place } from '../lib/slidePlace'

/**
 * Changes the order of the chips in a field: dragging one with the mouse,
 * while the others make room for it, or with the arrow keys, which go from
 * one to the next and, with Shift, move it. On a touch screen a drag scrolls,
 * and a menu moves them instead (see `moveFirst`).
 *
 * Draw the chips in the order of `shown`, each with its key as `data-chip`,
 * in a box that is their offset parent. `sensors` and `dragProps` are for the
 * DndContext around it.
 */
export function useChipOrder({
  boxRef,
  keys,
  onOrder,
}: {
  boxRef: RefObject<HTMLElement | null>
  keys: string[]
  onOrder: (keys: string[]) => void
}) {
  /** The one being dragged, and its place were it let go now. */
  const [drag, setDrag] = useState<{ key: string; to: number } | null>(null)
  /** The one the arrow keys are on. */
  const [marked, setMarked] = useState<string | null>(null)

  // As far as a card of the board (see LibraryBoard), so that a plain click
  // still opens the list.
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }))

  function placed(key: string, to: number): string[] {
    const others = keys.filter((other) => other !== key)
    return [...others.slice(0, to), key, ...others.slice(to)]
  }

  const held = drag?.key ?? null
  useSlides(boxRef, held)

  // Escape puts it back, and closes nothing around the field.
  const dragging = drag !== null
  useEffect(() => {
    if (!dragging) return
    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      // Nor does the button, which is still down, open the list as it is let
      // go.
      window.addEventListener('mouseup', swallowNextClick, { capture: true, once: true })
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [dragging])

  const dragProps = {
    onDragStart({ active }: DragStartEvent) {
      const key = String(active.id)
      setMarked(null)
      setDrag({ key, to: keys.indexOf(key) })
    },
    onDragMove({ active }: DragMoveEvent) {
      const at = active.rect.current.translated
      if (!at || !boxRef.current) return
      const to = nearestPlace(boxRef.current, String(active.id), at)
      // The last one can come after it has been let go.
      setDrag((current) => (current && current.to !== to ? { ...current, to } : current))
    },
    onDragEnd() {
      setDrag(null)
      if (drag && drag.to !== keys.indexOf(drag.key)) onOrder(placed(drag.key, drag.to))
    },
    onDragCancel: () => setDrag(null),
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === 'Escape' && marked !== null) {
      // The mark alone, not the panel the form is in.
      event.stopPropagation()
      setMarked(null)
      return
    }
    if ((event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || keys.length < 2) return
    event.preventDefault()
    const forward = event.key === 'ArrowRight'
    const at = marked === null ? -1 : keys.indexOf(marked)
    if (at === -1) {
      setMarked(forward ? keys[0] : keys[keys.length - 1])
      return
    }
    const to = at + (forward ? 1 : -1)
    if (to < 0 || to === keys.length) return
    if (event.shiftKey) onOrder(placed(keys[at], to))
    else setMarked(keys[to])
  }

  return {
    sensors,
    dragProps,
    keyProps: { onKeyDown: handleKeyDown, onBlur: () => setMarked(null) },
    shown: drag ? placed(drag.key, drag.to) : keys,
    held,
    marked,
    moveFirst: (key: string) => onOrder(placed(key, 0)),
  }
}

/** The place among the other chips of a box whose room is nearest to where
 * the one held is. Each is worked out from the widths of the chips, as the
 * box would lay them out: read from the screen, it would change as the others
 * make room, and a chip at the end of a row would go back and forth. */
function nearestPlace(box: HTMLElement, held: string, at: ClientRect): number {
  const chips = chipsOf(box)
  const others = chips.filter((element) => element.dataset.chip !== held).map((element) => element.getBoundingClientRect().width)
  const first = placeOf(chips[0])
  const { left, top } = box.getBoundingClientRect()
  const room = box.clientWidth - 2 * first.x
  const gap = parseFloat(getComputedStyle(box).columnGap)

  let nearest = { to: 0, distance: Infinity }
  for (let to = 0; to <= others.length; to++) {
    let [x, y] = [0, 0]
    for (const [index, width] of [...others.slice(0, to), at.width].entries()) {
      if (x > 0 && x + width > room) [x, y] = [0, y + at.height + gap]
      if (index < to) x += width + gap
    }
    const distance = Math.hypot(left + first.x + x - at.left, top + first.y + y - at.top)
    if (distance < nearest.distance) nearest = { to, distance }
  }
  return nearest.to
}

const chipsOf = (box: HTMLElement) => [...box.querySelectorAll<HTMLElement>('[data-chip]')]

/** Chips slide to their new place as they change order, but for the one held,
 * and for all of them as one comes or goes. */
function useSlides(boxRef: RefObject<HTMLElement | null>, held: string | null) {
  const last = useRef({ places: new Map<string, Place>(), held })

  useLayoutEffect(() => {
    if (!boxRef.current) return
    const chips = chipsOf(boxRef.current)
    const before = last.current
    const places = new Map(chips.map((element) => [element.dataset.chip!, placeOf(element)]))
    last.current = { places, held }

    const same = places.size === before.places.size && [...places.keys()].every((key) => before.places.has(key))
    if (!same || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    for (const element of chips) {
      const key = element.dataset.chip!
      // Let go, it goes there from the pointer (see DragOverlay).
      if (key !== held && key !== before.held) slidePlace(element, before.places.get(key)!)
    }
  })
}
