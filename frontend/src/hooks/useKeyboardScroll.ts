import { useEffect, type RefObject } from 'react'

/** More than a browser's own bars take from the page as they come and go, and
 * less than any keyboard, in px. */
const KEYBOARD_MIN = 100

/**
 * Keeps the field being typed into in view as a phone's keyboard comes up,
 * and puts the form back where it was as the keyboard goes away. Both at
 * once, with no animation, as the browser does.
 *
 * It does not go back when a finger has scrolled it since, when focus has
 * moved on to a button or a list, or when going back would take the field
 * out of view.
 */
export function useKeyboardScroll(formRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    let scroller = formRef.current?.parentElement
    while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement
    if (!scroller || !window.matchMedia('(pointer: coarse)').matches) return
    const box = scroller

    // The page without a keyboard.
    let width = window.innerWidth
    let height = window.innerHeight
    /** Where the form was before the keyboard. */
    let before: number | null = null
    let touchedAt = 0

    function handleResize() {
      const turned = window.innerWidth !== width
      if (!turned && window.innerHeight < height - KEYBOARD_MIN) {
        before ??= box.scrollTop
        const focused = document.activeElement
        if (box.contains(focused)) focused?.scrollIntoView({ block: 'nearest' })
        return
      }
      width = window.innerWidth
      height = window.innerHeight
      if (before !== null && !turned && canGoTo(before)) box.scrollTop = before
      before = null
    }

    function canGoTo(top: number) {
      const focused = document.activeElement
      // On nothing in particular, after a tap outside the field.
      if (!focused || focused.contains(box)) return true
      if (!box.contains(focused) || !focused.matches('input, textarea')) return false
      const field = focused.getBoundingClientRect()
      const start = field.top - box.getBoundingClientRect().top + box.scrollTop - top
      return start >= 0 && start + field.height <= box.clientHeight
    }

    function handleTouchStart() {
      touchedAt = box.scrollTop
    }

    // Not on touchmove: the gesture for Back starts on the page, which gets a
    // move or two before the phone takes it over and cancels it.
    function handleTouchEnd() {
      if (box.scrollTop !== touchedAt) before = null
    }

    window.addEventListener('resize', handleResize)
    box.addEventListener('touchstart', handleTouchStart, { passive: true })
    box.addEventListener('touchend', handleTouchEnd)
    return () => {
      window.removeEventListener('resize', handleResize)
      box.removeEventListener('touchstart', handleTouchStart)
      box.removeEventListener('touchend', handleTouchEnd)
    }
  }, [formRef])
}
