import { useEffect, useRef } from 'react'

declare global {
  interface Window {
    /** Not in every browser, nor in TypeScript's own types yet. */
    CloseWatcher?: new () => { onclose: (() => void) | null; destroy: () => void }
  }
}

/** A phone's back button or gesture closes the last thing opened, and not
 * what is under it. Not with an entry in history, as for a dialog (see
 * useBackCloses): a filter changes the address while its list is open. */
export function useCloseWatcher(open: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })
  useEffect(() => {
    if (!open || !window.CloseWatcher || !window.matchMedia('(pointer: coarse)').matches) return
    const watcher = new window.CloseWatcher()
    watcher.onclose = () => onCloseRef.current()
    return () => watcher.destroy()
  }, [open])
}
