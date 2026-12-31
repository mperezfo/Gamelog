import { useRef, type MouseEvent, type PointerEvent } from 'react'

/** How far the pointer moves before letting go is more than the end of a
 * plain click. */
const STILL_PX = 4

interface PressToChooseOptions {
  open: boolean
  onOpen: () => void
  onClose: () => void
}

/**
 * Press, drag, release, as in a desktop's own menus: a list opens as the
 * mouse goes down on its button, and letting go over an option chooses it.
 * A plain click still opens the list and leaves it open. For lists that
 * choose one value and close; a finger, whose drag scrolls, only taps.
 *
 * Spread `triggerProps` on the button, and give `panelRef` to its Popover.
 */
export function usePressToChoose({ open, onOpen, onClose }: PressToChooseOptions) {
  const panelRef = useRef<HTMLDivElement>(null)
  // The press opened the list, so the click it ends in must not close it.
  const openedByPress = useRef(false)

  function handlePointerDown(event: PointerEvent<HTMLButtonElement>) {
    openedByPress.current = false
    const trigger = event.currentTarget
    if (open || trigger.disabled || event.pointerType !== 'mouse' || event.button !== 0) return
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    // A button of its own inside this one, such as the × of a company, or
    // something to drag, which opens the list as it is let go instead.
    if ((event.target as Element).closest('button, [role="button"], [data-drag]') !== trigger) return

    const { clientX, clientY } = event
    function handleRelease(release: globalThis.MouseEvent) {
      if (release.button !== 0) return
      document.removeEventListener('mouseup', handleRelease, true)
      const target = release.target instanceof Element ? release.target : null
      if (target && trigger.contains(target)) return
      openedByPress.current = false
      // The list may have opened right under the pointer.
      if (Math.hypot(release.clientX - clientX, release.clientY - clientY) <= STILL_PX) return
      const panel = panelRef.current
      // Already closed, by Escape say, and only fading out.
      if (!panel || panel.inert) return
      if (!target || !panel.contains(target)) {
        onClose()
        return
      }
      // A click with a `detail`, which tells it from one by the keyboard.
      target.closest('button')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
    }
    document.addEventListener('mouseup', handleRelease, true)

    openedByPress.current = true
    // As the press is about to do, but before the list opens, which is when
    // it notes where focus goes back to (see useFocusReturn).
    trigger.focus({ preventScroll: true })
    onOpen()
  }

  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    const opened = openedByPress.current
    openedByPress.current = false
    // From the keyboard, a click has no press before it.
    if (opened && event.detail !== 0) return
    if (open) onClose()
    else onOpen()
  }

  return { panelRef, triggerProps: { onPointerDown: handlePointerDown, onClick: handleClick } }
}
