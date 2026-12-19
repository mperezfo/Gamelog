import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'

import { useShortcut } from './useShortcut'

/** The attribute a sidebar link names its key with, for the key to find it. */
export const SECTION_KEY_ATTRIBUTE = 'data-section-key'

/** Clicks the sidebar's link with that key, as its key after `G` does. */
export function clickSection(key: string) {
  document.querySelector<HTMLElement>(`[${SECTION_KEY_ATTRIBUTE}="${CSS.escape(key)}"]`)?.click()
}

/** Keys that only modify another, and so neither pick nor put away. */
const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'OS'])

/**
 * `G`, then a section's own key: whether the keys are showing beside the
 * sidebar's links (see Sidebar), and the listener that takes the next key.
 *
 * That key, if it is a link's, clicks the link, so that going there is the
 * click in every way (asking first when changes would be left behind, back
 * to the top of the page already open). Any other key, `Esc` included, a
 * press anywhere, the window losing focus or a change of page puts the keys
 * away and does nothing else: nothing typed while they show leaks through
 * to the page, where `N` or `F` would act on it. They stay until then: a
 * timeout would take them away from whoever is still reading them.
 */
export function useSectionKeys() {
  const [showing, setShowing] = useState(false)
  useShortcut('g', () => setShowing(true), !showing)

  const { pathname } = useLocation()
  const [shownOn, setShownOn] = useState(pathname)
  if (shownOn !== pathname) {
    setShownOn(pathname)
    setShowing(false)
  }

  useEffect(() => {
    if (!showing) return
    function hide() {
      setShowing(false)
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (MODIFIERS.has(event.key)) return
      // A combination is the browser's or the system's, never a section's.
      if (event.metaKey || event.ctrlKey || event.altKey) {
        hide()
        return
      }
      event.preventDefault()
      event.stopPropagation()
      hide()
      if (event.repeat) return
      clickSection(event.key.toLowerCase())
    }
    // Capturing on the window, ahead of every other key listener.
    window.addEventListener('keydown', handleKeyDown, true)
    window.addEventListener('pointerdown', hide, true)
    window.addEventListener('blur', hide)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
      window.removeEventListener('pointerdown', hide, true)
      window.removeEventListener('blur', hide)
    }
  }, [showing])

  return showing
}
