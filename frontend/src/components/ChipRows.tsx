import { useCallback, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'

import { FOLD_TIMING, OPEN_TIMING, scrollAlong, scrollerOf, slideHeight, type Scrolled } from '../lib/slideHeight'
import { ChevronDownIcon } from './icons'

/** Rows of chips before the rest folds away. */
const ROWS = 2
/** Between two chips, as `gap-1.5` has it. */
const GAP = 6
/** How a chip goes to a new place: as the app's `--ease-move`, which a
 * script cannot read. */
const MOVE_TIMING: KeyframeAnimationOptions = { duration: 200, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }

export const CHIP = 'inline-flex items-center gap-1 rounded-control px-2 py-1 text-xs font-medium disabled:opacity-50'

interface ChipRowsProps<T extends { key: string }> {
  items: T[]
  /** Which are never folded away. */
  keeps: (item: T) => boolean
  /** Whether what is past the first rows folds away at all. */
  folds: boolean
  open: boolean
  onToggle: () => void
  /** The width of what goes before the chips, which draws itself over the
   * room left for it: as it is now, and the most it grows to. */
  lead: number
  widestLead: number
  /** After the last chip. */
  children?: ReactNode
  /** Draws a chip, in an element with its key as `data-chip` and `spare`
   * pixels of margin after it. */
  chip: (item: T, spare: number) => ReactNode
}

/**
 * Chips cut to two rows, with the rest behind "Show all".
 *
 * The rows are always those there are with the lead at its widest. While it
 * is narrower, what it would take is left free at the end of the first row:
 * growing moves the chips beside it along, and no chip to another row.
 */
export function ChipRows<T extends { key: string }>({
  items,
  keeps,
  folds,
  open,
  onToggle,
  lead,
  widestLead,
  children,
  chip,
}: ChipRowsProps<T>) {
  const boxRef = useRef<HTMLDivElement>(null)
  const { room, sizes } = useSizes(boxRef)

  const foldKey = open ? 'fewer' : 'all'
  const foldWidth = sizes.get(foldKey) ?? 0
  const widthOf = (item: T) => sizes.get(item.key) ?? 0
  // Until every chip has been measured, which is before any is seen.
  const ready = room > 0 && items.every((item) => sizes.has(item.key))
  const foldable = folds && !(ready && rowsOf([widestLead, ...items.map(widthOf)], room).length <= ROWS)

  let shown = items
  if (ready && foldable && !open) {
    shown = items.filter(keeps)
    for (const item of items) {
      if (shown.includes(item)) continue
      const more = items.filter((other) => other === item || shown.includes(other))
      if (rowsOf([widestLead, ...more.map(widthOf), foldWidth], room).length > ROWS) break
      shown = more
    }
  }

  // How many share the first row with the lead.
  const beside = ready ? rowsOf([widestLead, ...shown.map(widthOf), ...(foldable ? [foldWidth] : [])], room)[0] - 1 : 0
  const spare = ready ? widestLead - lead : 0

  const beforeToggle = useMoves(boxRef, ready ? room : 0, open)

  return (
    // Rows at the top, rather than spread out while it is taller than them.
    <div ref={boxRef} className="flex flex-wrap content-start gap-1.5">
      <span aria-hidden="true" className="h-6" style={{ width: lead, marginRight: beside === 0 ? spare : 0 }} />
      {shown.map((item, index) => chip(item, index === beside - 1 ? spare : 0))}
      {children}
      {foldable && (
        <button
          type="button"
          data-chip={foldKey}
          aria-expanded={open}
          onClick={() => {
            beforeToggle()
            onToggle()
          }}
          className={`${CHIP} gap-0.5 pr-1 text-ink-faint transition-colors duration-75 enabled:hover:bg-hover enabled:hover:text-ink`}
        >
          {open ? 'Show fewer' : `Show all ${items.length}`}
          <ChevronDownIcon
            className={`size-3.5 transition-transform duration-200 motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
          />
        </button>
      )}
    </div>
  )
}

/** The width of the box and of each chip that has been in it, known before
 * they are seen. */
function useSizes(boxRef: RefObject<HTMLDivElement | null>) {
  const [layout, setLayout] = useState<{ room: number; sizes: ReadonlyMap<string, number> }>({ room: 0, sizes: new Map() })

  const measure = useCallback(() => {
    const box = boxRef.current
    if (!box) return
    const room = usedWidth(box)
    const widths = [...box.querySelectorAll<HTMLElement>('[data-chip]')].map(
      (element) => [element.dataset.chip!, usedWidth(element)] as const,
    )
    setLayout((current) =>
      current.room === room && widths.every(([key, width]) => current.sizes.get(key) === width)
        ? current
        : { room, sizes: new Map([...current.sizes, ...widths]) },
    )
  }, [boxRef])

  // A chip picked or dropped can change size, so after every change.
  useLayoutEffect(() => measure())
  useLayoutEffect(() => {
    const observer = new ResizeObserver(measure)
    observer.observe(boxRef.current!)
    return () => observer.disconnect()
  }, [boxRef, measure])

  return layout
}

/** Its width to a fraction of a pixel, and not scaled by a panel that is
 * still opening. */
const usedWidth = (element: HTMLElement) => parseFloat(getComputedStyle(element).width) || 0

/** How many of these widths go in each row. */
function rowsOf(widths: number[], room: number): number[] {
  const rows = [0]
  let taken = 0
  for (const width of widths) {
    if (taken > 0 && taken + width > room) {
      rows.push(0)
      taken = 0
    }
    rows[rows.length - 1]++
    taken += width + GAP
  }
  return rows
}

/** Chips slide to their new place from wherever they are, and the box to its
 * new height as it folds and opens. Not while `room` is 0 or as it changes,
 * and at once where the system asks for less motion.
 *
 * Returns what to call just before folding or opening. */
function useMoves(boxRef: RefObject<HTMLDivElement | null>, room: number, open: boolean): () => void {
  // How tall it was, and where the page was, as it was folded or opened.
  const turned = useRef<{ height: number; along: Scrolled | null } | null>(null)
  const last = useRef({ room: 0, places: new Map<string, { x: number; y: number }>() })
  const slides = useRef(new WeakMap<Element, Animation>())

  useLayoutEffect(() => {
    const box = boxRef.current
    if (!box || room === 0) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const from = turned.current
    turned.current = null
    const timing = from ? (open ? OPEN_TIMING : FOLD_TIMING) : MOVE_TIMING

    const before = last.current.room === room ? last.current.places : null
    const places = new Map<string, { x: number; y: number }>()
    for (const element of box.querySelectorAll<HTMLElement>('[data-chip]')) {
      // The button that folds is one, whatever it says.
      const key = element.hasAttribute('aria-expanded') ? 'fold' : element.dataset.chip!
      const now = { x: element.offsetLeft, y: element.offsetTop }
      const then = before?.get(key)
      places.set(key, now)
      if (still || !then || (then.x === now.x && then.y === now.y)) continue
      // Opening shows it as the box gets to it, rather than over the chips.
      if (from && open && key === 'fold') continue
      const slide = slides.current.get(element)
      const { m41, m42 } = new DOMMatrix(slide?.playState === 'running' ? getComputedStyle(element).transform : undefined)
      slide?.cancel()
      slides.current.set(
        element,
        element.animate(
          [{ transform: `translate(${then.x + m41 - now.x}px, ${then.y + m42 - now.y}px)` }, { transform: 'none' }],
          timing,
        ),
      )
    }
    last.current = { room, places }

    if (!from) return
    const height = box.offsetHeight
    // Folding, the button stays where it was pressed.
    const along = open ? null : from.along
    if (!still) slideHeight(box, from.height, height, timing, along)
    else if (along) scrollAlong(along, from.height - height)
  })

  return () => {
    const box = boxRef.current
    const scroller = scrollerOf(box)
    if (box) turned.current = { height: box.offsetHeight, along: scroller && { scroller, top: scroller.scrollTop } }
  }
}
