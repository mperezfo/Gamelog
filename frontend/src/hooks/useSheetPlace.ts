import { useLayoutEffect, useRef, type RefObject } from 'react'

import { isTypingTarget } from '../lib/keyboard'
import { EASE_MOVE, MOVE_MS } from '../lib/motion'
import { expectedKeyboard, KEYBOARD_STEADY_MS, keyboardCover, keyboardCut, noKeyboard } from '../lib/phoneKeyboard'

/** When a sheet that opens on a field calls the keyboard: far enough up to
 * already cover the part of the screen the keyboard takes. */
const KEYBOARD_AFTER_MS = 100
/** How long it waits for a keyboard that never comes, or never goes. */
const KEYBOARD_NONE_MS = 1000

/**
 * Keeps a sheet on the bottom of the screen, or on the phone's keyboard, and
 * slides it from wherever it is whenever its place or its height change.
 *
 * With a field of its own in use, it goes straight to the place it will have
 * over the keyboard, which then comes up over the empty part left below.
 * Android cuts the window to its final height as soon as the keyboard is
 * called, long before the keyboard is there, and fills the rest with the
 * manifest's background colour: the empty part has that colour already, so
 * there is nothing to see of it. The sheet stays in that place until the
 * keyboard has settled, and only then moves if it was not the right one: some
 * come up as one layout and change to another of another height.
 *
 * In the same way, left with no field in use, it goes straight to its place
 * without the keyboard, though the window is still short for a moment: a list
 * that took the place of the field would first fit in what the keyboard
 * leaves, and then change again.
 *
 * Everything is written as CSS variables on the sheet: `--lift`, how far its
 * lower edge is above the window's; `--from` and `--out`, for its way in and
 * out (see gl-sheet-in); and `--below`, the colour under it.
 */
export function useSheetPlace(boxRef: RefObject<HTMLDivElement | null>, closing: boolean) {
  /** How far above the bottom of the screen it stays, whatever the window
   * does, while the keyboard comes or goes; null once that is over. */
  const holdRef = useRef<number | null>(null)

  useLayoutEffect(() => {
    const box = boxRef.current!
    let cover = 0
    let came = false
    let focusing = 0
    let waiting = 0
    let top = 0

    /** To its place, sliding there from where it is. */
    const settle = () => {
      const lift = holdRef.current === null ? cover : holdRef.current - keyboardCut()
      box.style.setProperty('--lift', `${lift}px`)
      const place = box.offsetTop
      const risen = top - place
      top = place
      // Unless a finger has it, or it is on its way out.
      if (Math.abs(risen) < 2 || box.style.translate || box.closest('[inert]')) return
      // At once with reduced motion, though not before the next frame: the tap
      // that leaves a field has yet to reach the button it is on.
      const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : MOVE_MS
      // No lower than out of sight, or it would take a while to show at all.
      const from = Math.min(box.getBoundingClientRect().top - place + risen, box.offsetHeight)
      box.animate({ translate: [`0 ${from}px`, '0 0'] }, { duration, easing: EASE_MOVE, fill: 'backwards' })
    }

    /** The keyboard is where it is going to be. */
    const release = () => {
      if (box.closest('[inert]')) return
      if (holdRef.current && !came && !keyboardCut()) noKeyboard()
      holdRef.current = null
      // Only now: the browser moves the page itself to show the field.
      cover = keyboardCover()
      box.style.removeProperty('--below')
      settle()
    }
    const releaseIn = (time: number) => {
      clearTimeout(waiting)
      waiting = window.setTimeout(release, time)
    }

    const hold = (lift: number) => {
      holdRef.current = lift
      came = false
      if (lift) box.style.setProperty('--below', 'var(--gl-canvas)')
      else box.style.removeProperty('--below')
      releaseIn(KEYBOARD_NONE_MS)
      settle()
    }
    /** Makes room for the keyboard a field is about to call. */
    const handleField = (event: Event) => {
      const field = event.target as Element
      if (holdRef.current ?? keyboardCut()) return
      const tall = isTypingTarget(field) ? expectedKeyboard(field) : 0
      if (tall) hold(tall)
    }
    /** Goes back down along with it. */
    const handleLeave = (event: FocusEvent) => {
      if (!isTypingTarget(event.target as Element) || isTypingTarget(event.relatedTarget as Element | null)) return
      if (!box.closest('[inert]') && (holdRef.current || keyboardCut() || cover)) hold(0)
    }
    const handleResize = () => {
      // Unless it is the last keyboard, still on its way out.
      if (holdRef.current === null || (keyboardCut() && isTypingTarget(document.activeElement))) {
        came = true
        releaseIn(KEYBOARD_STEADY_MS)
      }
      settle()
    }

    top = box.offsetTop
    const field = document.activeElement
    if (field instanceof HTMLElement && box.contains(field) && isTypingTarget(field) && expectedKeyboard(field)) {
      // Straight there from out of sight, which is not a slide of its own.
      const cut = keyboardCut()
      holdRef.current = expectedKeyboard(field)
      box.style.setProperty('--below', 'var(--gl-canvas)')
      box.style.setProperty('--from', `${holdRef.current - cut}px`)
      box.style.setProperty('--lift', `${holdRef.current - cut}px`)
      top = box.offsetTop
      box.querySelector<HTMLElement>('[data-sheet]')!.focus({ preventScroll: true })
      focusing = window.setTimeout(() => field.focus({ preventScroll: true }), KEYBOARD_AFTER_MS)
      releaseIn(KEYBOARD_NONE_MS)
    }

    const view = window.visualViewport
    const observer = new ResizeObserver(settle)
    observer.observe(box)
    box.addEventListener('focusin', handleField)
    box.addEventListener('focusout', handleLeave)
    // A field that has the focus already calls the keyboard again.
    box.addEventListener('click', handleField)
    window.addEventListener('resize', handleResize)
    view?.addEventListener('resize', handleResize)
    view?.addEventListener('scroll', handleResize)
    return () => {
      clearTimeout(focusing)
      clearTimeout(waiting)
      observer.disconnect()
      box.removeEventListener('focusin', handleField)
      box.removeEventListener('focusout', handleLeave)
      box.removeEventListener('click', handleField)
      window.removeEventListener('resize', handleResize)
      view?.removeEventListener('resize', handleResize)
      view?.removeEventListener('scroll', handleResize)
    }
  }, [boxRef])

  // Down from where it is and out of the screen, as the keyboard leaves too.
  useLayoutEffect(() => {
    if (!closing) return
    const box = boxRef.current!
    holdRef.current ??= keyboardCut()
    box.style.setProperty('--out', `${window.innerHeight + keyboardCut() - box.offsetTop}px`)
  }, [boxRef, closing])
}
