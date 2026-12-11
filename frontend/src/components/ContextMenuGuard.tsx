import { useEffect } from 'react'

/** Whether the browser's own menu should still open on `target`: in a
 * field, for pasting and for spelling suggestions. */
function keepsNativeMenu(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest('input, textarea, [contenteditable]'))
}

/**
 * Holds back the browser's own menu everywhere but in text fields, as an app
 * has none: on a right-click, a long press, the keyboard's menu key or
 * Shift+F10, on a desktop, in a phone's browser and in the installed app
 * alike (iOS's is held back in CSS; see index.css). Where Gamelog has a menu
 * of its own it opens instead (see useContextMenu); elsewhere nothing does.
 *
 * Links lose it too: a middle click or Ctrl/Cmd+click still opens one in a
 * new tab, and the sidebar's links have a menu of their own for it (see
 * useLinkMenu).
 */
export function ContextMenuGuard() {
  useEffect(() => {
    function handleContextMenu(event: MouseEvent) {
      if (!keepsNativeMenu(event.target)) event.preventDefault()
    }
    document.addEventListener('contextmenu', handleContextMenu, true)
    return () => document.removeEventListener('contextmenu', handleContextMenu, true)
  }, [])
  return null
}
