import { useEffect, useRef, type TouchEvent } from 'react'

import { LONG_PRESS_MS, PRESS_SLOP, swallowNextClick } from '../lib/longPress'

interface Press {
  element: HTMLElement
  x: number
  y: number
  long: boolean
  timer: ReturnType<typeof setTimeout>
}

/**
 * A long press on a touch screen, for a whole list or chart at once rather
 * than for each of its rows: spread the returned handlers on the container,
 * and mark what can be held inside it with `data-hold`. `onHold` gets the
 * element held. The click the press would end in is swallowed, so a row
 * held is not also pressed, and the phone buzzes briefly where it can.
 *
 * Like useContextMenu, which does the same for one element and its menu,
 * and the tooltips' long press, which `data-hold` keeps out of the way.
 */
export function useHold<T extends HTMLElement>(onHold: (element: HTMLElement) => void) {
  const pressRef = useRef<Press | null>(null)
  const onHoldRef = useRef(onHold)
  useEffect(() => {
    onHoldRef.current = onHold
  })

  function endPress() {
    const press = pressRef.current
    if (!press) return
    clearTimeout(press.timer)
    pressRef.current = null
  }

  useEffect(() => endPress, [])

  return {
    onTouchStart(event: TouchEvent<T>) {
      endPress()
      if (event.touches.length !== 1) return
      const element = (event.target as Element).closest<HTMLElement>('[data-hold]')
      if (!element || !event.currentTarget.contains(element)) return
      const { clientX: x, clientY: y } = event.touches[0]
      const press: Press = {
        element,
        x,
        y,
        long: false,
        timer: setTimeout(() => {
          press.long = true
          onHoldRef.current(element)
          try {
            navigator.vibrate?.(10)
          } catch {
            // Not allowed yet, before the page has been interacted with.
          }
        }, LONG_PRESS_MS),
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
      if (pressRef.current?.long) {
        if (event.cancelable) event.preventDefault()
        swallowNextClick()
      }
      endPress()
    },
    onTouchCancel() {
      endPress()
    },
  }
}
