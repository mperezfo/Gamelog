import { useRef, useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'

import { SlidersIcon, XIcon } from '../components/icons'
import { VARIANTS, setVariant, useVariant, type Variant, type VariantGroup } from './variants'

/** Switches the variants, over anything else on screen. It never takes the
 * focus, so that a form or a menu under it stays as it is. Dragged by its
 * top out of the way. PROTOTYPE ONLY. */
export function PrototypePanel() {
  const [open, setOpen] = useState(false)
  const [place, setPlace] = useState({ x: 0, y: 0 })
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)

  const handle = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      drag.current = { x: event.clientX - place.x, y: event.clientY - place.y, moved: false }
      event.currentTarget.setPointerCapture(event.pointerId)
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (!drag.current) return
      const next = { x: event.clientX - drag.current.x, y: event.clientY - drag.current.y }
      if (Math.hypot(next.x - place.x, next.y - place.y) > 4) drag.current.moved = true
      if (drag.current.moved) setPlace(next)
    },
    onPointerUp() {
      const moved = drag.current?.moved
      drag.current = null
      if (!moved) setOpen(!open)
    },
  }

  return createPortal(
    <div
      data-prototype
      className="fixed right-2 bottom-40 z-[90] text-ink select-none"
      style={{ transform: `translate(${place.x}px, ${place.y}px)` }}
      onMouseDown={(event) => event.preventDefault()}
    >
      {open ? (
        <div className="flex max-h-[70dvh] w-72 flex-col rounded-control border border-line bg-surface shadow-popover">
          <div {...handle} className="flex shrink-0 cursor-move touch-none items-center justify-between border-b border-line px-3 py-2">
            <span className="text-xs font-semibold">Prototype</span>
            <XIcon className="size-4 text-ink-faint" />
          </div>
          <div className="flex flex-col gap-3 overflow-y-auto p-3">
            {(Object.keys(VARIANTS) as VariantGroup[]).map((group) => (
              <Group key={group} group={group} />
            ))}
          </div>
        </div>
      ) : (
        <button
          {...handle}
          type="button"
          tabIndex={-1}
          aria-label="Prototype"
          className="flex size-10 touch-none items-center justify-center rounded-full bg-warn text-warn-ink shadow-popover"
        >
          <SlidersIcon className="size-5" />
        </button>
      )}
    </div>,
    document.body,
  )
}

function Group<G extends VariantGroup>({ group }: { group: G }) {
  const { label, where, options } = VARIANTS[group]
  const chosen = useVariant(group)
  return (
    <div className="flex flex-col gap-1.5">
      <p className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium">{label}</span>
        <span className="truncate text-[11px] text-ink-faint">{where}</span>
      </p>
      <div className="flex flex-wrap gap-1">
        {Object.entries(options).map(([value, name]) => (
          <button
            key={value}
            type="button"
            tabIndex={-1}
            onClick={() => setVariant(group, value as Variant<G>)}
            className={`rounded-control px-2 py-1 text-xs ${value === chosen ? 'bg-ink text-canvas' : 'bg-sunken text-ink-muted hover:bg-hover'}`}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  )
}
