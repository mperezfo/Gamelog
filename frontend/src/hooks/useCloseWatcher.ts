import { useEffect, useRef } from 'react'

declare global {
  interface Window {
    /** Not in every browser, nor in TypeScript's own types yet. */
    CloseWatcher?: new () => { onclose: (() => void) | null; destroy: () => void }
  }
}

/** A phone's back button or gesture closes the last thing opened, and not
 * what is under it. Not with an entry in history, as for a dialog (see
 * useBackCloses): a filter changes the address while its list is open.
 *
 * `held` is for what opens under a finger that is still down. It only asks
 * once the finger is up: until then the browser takes it and what is under it
 * for one thing, and closes both. */
export function useCloseWatcher(open: boolean, onClose: () => void, held = false) {
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })
  useEffect(() => {
    if (!open || !window.CloseWatcher || !window.matchMedia('(pointer: coarse)').matches) return
    let watcher: InstanceType<typeof window.CloseWatcher> | undefined
    function watch() {
      watcher = new window.CloseWatcher!()
      watcher.onclose = () => onCloseRef.current()
    }
    if (held) window.addEventListener('touchend', watch, { capture: true, once: true })
    else watch()
    return () => {
      window.removeEventListener('touchend', watch, true)
      watcher?.destroy()
    }
  }, [open, held])
}
