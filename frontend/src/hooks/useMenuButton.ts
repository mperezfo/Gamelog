import { useRef, useState, type MouseEvent, type PointerEvent } from 'react'

import type { ContextMenuState } from './useContextMenu'

/**
 * A menu opened by a button of its own, such as the three dots at the end
 * of a list's row, rather than by holding or right-clicking something (see
 * useContextMenu). Spread `buttonProps` on the button and hand `menu` to a
 * ContextMenu: a tap opens it as a sheet, a click or a key as a menu right
 * under the button, lined up with its right edge.
 */
export function useMenuButton<T extends HTMLElement = HTMLButtonElement>() {
  const anchorRef = useRef<T>(null)
  const [open, setOpen] = useState(false)
  const [source, setSource] = useState<'touch' | 'mouse'>('mouse')
  const [point, setPoint] = useState({ x: 0, y: 0 })
  const pointerType = useRef('mouse')

  const buttonProps = {
    ref: anchorRef,
    'aria-haspopup': 'menu' as const,
    'aria-expanded': open,
    onPointerDown(event: PointerEvent<T>) {
      pointerType.current = event.pointerType
    },
    onClick(event: MouseEvent<T>) {
      if (open) {
        setOpen(false)
        return
      }
      const rect = event.currentTarget.getBoundingClientRect()
      setSource(pointerType.current === 'touch' ? 'touch' : 'mouse')
      setPoint({ x: rect.right, y: rect.bottom })
      setOpen(true)
      // A key has no pointer: the next one starts from a mouse again.
      pointerType.current = 'mouse'
    },
  }

  // Its right edge under the button's, as the button sits at the end of
  // what it is for.
  const menu: ContextMenuState<T> = {
    anchorRef,
    open,
    source,
    point,
    placement: 'bottom-end',
    close: () => setOpen(false),
  }
  return { buttonProps, menu }
}
