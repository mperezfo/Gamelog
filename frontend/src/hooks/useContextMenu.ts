import { useEffect, useRef, useState, type MouseEvent, type RefObject, type TouchEvent } from 'react'

import { LONG_PRESS_MS, PRESS_SLOP, swallowNextClick } from '../lib/longPress'

/** How long a finger rests on something before it starts to sink in, as a
 * hint that holding it opens something: long enough that a plain tap ends
 * before it, so that only a press that is turning into a long one shows it. */
const HINT_DELAY_MS = 150

export interface Frame {
  left: number
  top: number
  width: number
  height: number
}

interface Press {
  x: number
  y: number
  long: boolean
  hint: ReturnType<typeof setTimeout>
  timer: ReturnType<typeof setTimeout>
}

export interface ContextMenuState<T extends HTMLElement = HTMLElement> {
  /** What the menu is about, which opens it. */
  anchorRef: RefObject<T | null>
  open: boolean
  /** Where it was opened from: a long press on a touch screen, or a
   * right-click (or the keyboard's menu key). */
  source: 'touch' | 'mouse'
  /** Where the finger or the pointer was, in the viewport. */
  point: { x: number; y: number }
  /** Where the element was as the menu opened, at its own size rather than
   * the smaller one it sinks to while held. */
  frame: Frame
  close: () => void
}

/**
 * A menu of things to do with an element, opened by holding it on a touch
 * screen or by a right-click (or the menu key) elsewhere: the app's own, in
 * place of the browser's. Spread `triggerProps` on the element and hand
 * `menu` to a ContextMenu.
 *
 * On a touch screen the element sinks in a little while it is held, so that
 * a press about to open something feels different from a tap, and the phone
 * gives a short buzz as the menu opens, where the browser lets it. The click
 * a long press would end in is swallowed, so it never also presses the
 * element; and a tap on the element while its menu is open only closes it.
 */
export function useContextMenu<T extends HTMLElement = HTMLElement>() {
  const anchorRef = useRef<T>(null)
  const [open, setOpen] = useState(false)
  const [source, setSource] = useState<'touch' | 'mouse'>('mouse')
  const [point, setPoint] = useState({ x: 0, y: 0 })
  const [frame, setFrame] = useState<Frame>({ left: 0, top: 0, width: 0, height: 0 })
  const pressRef = useRef<Press | null>(null)

  function endPress() {
    const press = pressRef.current
    if (!press) return
    clearTimeout(press.hint)
    clearTimeout(press.timer)
    if (anchorRef.current) delete anchorRef.current.dataset.holding
    pressRef.current = null
  }

  useEffect(() => endPress, [])

  function show(from: 'touch' | 'mouse', x: number, y: number) {
    const anchor = anchorRef.current
    if (anchor) {
      const rect = anchor.getBoundingClientRect()
      const width = anchor.offsetWidth
      const height = anchor.offsetHeight
      setFrame({ left: rect.left + rect.width / 2 - width / 2, top: rect.top + rect.height / 2 - height / 2, width, height })
    }
    setSource(from)
    setPoint({ x, y })
    setOpen(true)
  }

  function openFromPress(press: Press) {
    if (press.long) return
    press.long = true
    clearTimeout(press.hint)
    if (anchorRef.current) delete anchorRef.current.dataset.holding
    show('touch', press.x, press.y)
    try {
      navigator.vibrate?.(10)
    } catch {
      // Not allowed yet, before the page has been interacted with.
    }
  }

  const triggerProps = {
    ref: anchorRef,
    'data-context-menu': '',
    'aria-haspopup': 'menu' as const,
    'aria-expanded': open,
    onContextMenu(event: MouseEvent<T>) {
      event.preventDefault()
      // Android sends one for a long press too, sometimes before the timer
      // below: that is the same press, not a right-click.
      const press = pressRef.current
      if (press) {
        openFromPress(press)
        return
      }
      show('mouse', event.clientX, event.clientY)
    },
    onClickCapture(event: MouseEvent<T>) {
      if (!open) return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    },
    onTouchStart(event: TouchEvent<T>) {
      endPress()
      if (event.touches.length !== 1) return
      const { clientX: x, clientY: y } = event.touches[0]
      const press: Press = {
        x,
        y,
        long: false,
        hint: setTimeout(() => {
          if (anchorRef.current) anchorRef.current.dataset.holding = ''
        }, HINT_DELAY_MS),
        timer: setTimeout(() => openFromPress(press), LONG_PRESS_MS),
      }
      pressRef.current = press
    },
    onTouchMove(event: TouchEvent<T>) {
      const press = pressRef.current
      if (!press || press.long) return
      const touch = event.touches[0]
      if (event.touches.length !== 1 || Math.hypot(touch.clientX - press.x, touch.clientY - press.y) > PRESS_SLOP) {
        endPress()
      }
    },
    onTouchEnd(event: TouchEvent<T>) {
      const press = pressRef.current
      if (press?.long) {
        if (event.cancelable) event.preventDefault()
        swallowNextClick()
      }
      endPress()
    },
    onTouchCancel() {
      endPress()
    },
  }

  const menu: ContextMenuState<T> = { anchorRef, open, source, point, frame, close: () => setOpen(false) }

  return { triggerProps, menu }
}
