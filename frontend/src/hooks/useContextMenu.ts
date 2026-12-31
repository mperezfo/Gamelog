import { useCallback, useEffect, useRef, useState, type MouseEvent, type RefObject, type TouchEvent } from 'react'

import { LONG_PRESS_MS, PRESS_SLOP, swallowNextClick } from '../lib/longPress'
import { LAYER_MS } from '../lib/motion'

/** How long a finger rests on something before it starts to change, as a
 * hint that holding it opens something: long enough that a plain tap ends
 * before it, so that only a press that is turning into a long one shows it.
 * The change then lasts until the menu opens. */
const HINT_DELAY_MS = 150

/** Where the hint ends up: the element sinks in a little. Played with the
 * Web Animations API rather than a CSS transition, which the element's own
 * `transition-*` utilities would override, and from wherever the element
 * stands, so that it can play back the same way afterwards. */
const HINT_KEYFRAMES: Keyframe[] = [{ scale: '0.96' }]

/** How long after a touch ends a `contextmenu` still belongs to it: Android
 * can send one for a long press after the touch is over, which is not a
 * right-click. */
const TOUCH_MENU_GRACE_MS = 1000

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
export function useContextMenu<T extends HTMLElement = HTMLElement>(
  /** Another ref for the element, for one that needs it too. */
  ref?: (node: T | null) => void,
  {
    hint = true,
    controlled,
  }: {
    /** Whether the element sinks in while held: not for one wider than the
     * screen, such as a table's row, which its tap highlight marks already. */
    hint?: boolean
    /** For a menu kept somewhere else than beside its element (see
     * useGameMenu): whether it is open, and what opening and closing it
     * do, in place of this hook's own state. */
    controlled?: {
      open: boolean
      onOpen: (source: 'touch' | 'mouse', point: { x: number; y: number }, anchor: T | null) => void
      onClose: () => void
    }
  } = {},
) {
  const anchorRef = useRef<T>(null)
  const setAnchor = useCallback(
    (node: T | null) => {
      anchorRef.current = node
      ref?.(node)
    },
    [ref],
  )
  const [localOpen, setOpen] = useState(false)
  const open = controlled ? controlled.open : localOpen
  const close = controlled ? controlled.onClose : () => setOpen(false)
  const [source, setSource] = useState<'touch' | 'mouse'>('mouse')
  const [point, setPoint] = useState({ x: 0, y: 0 })
  const pressRef = useRef<Press | null>(null)
  const hintRef = useRef<Animation | null>(null)
  const lastTouchRef = useRef(-Infinity)

  function startHint() {
    const element = anchorRef.current
    if (!element || !hint || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    settleHint()
    hintRef.current = element.animate(HINT_KEYFRAMES, {
      duration: LONG_PRESS_MS - HINT_DELAY_MS,
      easing: 'ease',
      fill: 'forwards',
    })
  }

  /** Lets the element back up from wherever the hint has got to, quicker
   * than it went down. A new animation with both ends given, rather than
   * the hint played backwards: Chrome on Android sometimes showed a
   * reversed one at full size for a frame, then sunk in again and left it
   * there. */
  function settleHint() {
    const animation = hintRef.current
    if (!animation) return
    hintRef.current = null
    const element = anchorRef.current
    const from = element ? getComputedStyle(element).scale : 'none'
    animation.cancel()
    if (!element || from === 'none') return
    element.animate([{ scale: from }, { scale: '1' }], { duration: LAYER_MS, easing: 'ease-out' })
  }

  function endPress() {
    const press = pressRef.current
    if (!press) return
    clearTimeout(press.hint)
    clearTimeout(press.timer)
    settleHint()
    pressRef.current = null
  }

  useEffect(
    () => () => {
      endPress()
      hintRef.current?.cancel()
    },
    [],
  )

  function show(from: 'touch' | 'mouse', x: number, y: number) {
    if (controlled) {
      controlled.onOpen(from, { x, y }, anchorRef.current)
      return
    }
    setSource(from)
    setPoint({ x, y })
    setOpen(true)
  }

  function openFromPress(press: Press) {
    if (press.long) return
    press.long = true
    clearTimeout(press.hint)
    settleHint()
    show('touch', press.x, press.y)
    try {
      navigator.vibrate?.(10)
    } catch {
      // Not allowed yet, before the page has been interacted with.
    }
  }

  const triggerProps = {
    ref: setAnchor,
    'data-context-menu': '',
    'aria-haspopup': 'menu' as const,
    'aria-expanded': open,
    onContextMenu(event: MouseEvent<T>) {
      // Something inside it with a menu of its own opens that one alone.
      if ((event.target as Element).closest('[data-context-menu]') !== event.currentTarget) return
      event.preventDefault()
      // Android sends one for a long press too, sometimes before the timer
      // below: that is the same press, not a right-click.
      const press = pressRef.current
      if (press) {
        openFromPress(press)
        return
      }
      if (performance.now() - lastTouchRef.current < TOUCH_MENU_GRACE_MS) return
      // The keyboard's menu key has no pointer to open at: under the
      // element's corner instead.
      if (event.clientX === 0 && event.clientY === 0 && anchorRef.current) {
        const rect = anchorRef.current.getBoundingClientRect()
        show('mouse', rect.left, rect.bottom)
      } else {
        show('mouse', event.clientX, event.clientY)
      }
    },
    onClickCapture(event: MouseEvent<T>) {
      if (!open) return
      event.preventDefault()
      event.stopPropagation()
      close()
    },
    onTouchStart(event: TouchEvent<T>) {
      endPress()
      // Held for something inside it: a menu of its own, or a tooltip (see
      // Tooltips). Android's own event for a long press is not a right-click
      // here either.
      if ((event.target as Element).closest('[data-context-menu], [data-tooltip-hold]') !== event.currentTarget) {
        lastTouchRef.current = performance.now()
        return
      }
      if (event.touches.length !== 1) return
      const { clientX: x, clientY: y } = event.touches[0]
      const press: Press = {
        x,
        y,
        long: false,
        hint: setTimeout(startHint, HINT_DELAY_MS),
        timer: setTimeout(() => openFromPress(press), LONG_PRESS_MS),
      }
      pressRef.current = press
      // A second finger ends it too, on whatever it lands.
      window.addEventListener('touchstart', () => !press.long && endPress(), { capture: true, once: true, passive: true })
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
      lastTouchRef.current = performance.now()
      const press = pressRef.current
      if (press?.long) {
        if (event.cancelable) event.preventDefault()
        swallowNextClick()
      }
      endPress()
    },
    onTouchCancel() {
      lastTouchRef.current = performance.now()
      endPress()
    },
  }

  const menu: ContextMenuState<T> = { anchorRef, open, source, point, close }

  return { triggerProps, menu }
}

/** What useContextMenu has its element spread. */
export type ContextMenuTriggerProps<T extends HTMLElement> = ReturnType<typeof useContextMenu<T>>['triggerProps']
