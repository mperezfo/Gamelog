import { useEffect } from 'react'

/** Whether Gamelog runs as the installed app rather than in a browser tab. */
function isInstalled() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

/** Whether a long press on `target` should still open the browser's menu:
 * in a field, to paste, and on a link in a browser, to open it in a new tab
 * or copy it. The installed app has no tabs, so there a link has nothing to
 * offer. */
function keepsNativeMenu(target: EventTarget | null) {
  if (!(target instanceof Element)) return false
  if (target.closest('input, textarea, [contenteditable]')) return true
  return Boolean(target.closest('a[href]')) && !isInstalled()
}

/** Holds back the browser's own menu on a long press on a touch screen,
 * which an app does not have (iOS's is held back in CSS; see index.css). A
 * right-click with a mouse keeps it. */
export function ContextMenuGuard() {
  useEffect(() => {
    let touch = false
    function handlePointerDown(event: PointerEvent) {
      touch = event.pointerType === 'touch'
    }
    function handleContextMenu(event: MouseEvent) {
      if (touch && !keepsNativeMenu(event.target)) event.preventDefault()
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    document.addEventListener('contextmenu', handleContextMenu, true)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
      document.removeEventListener('contextmenu', handleContextMenu, true)
    }
  }, [])
  return null
}
