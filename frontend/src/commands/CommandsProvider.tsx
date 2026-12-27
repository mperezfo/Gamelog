import { useEffect, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'

import { useShortcutsOn } from '../hooks/useShortcutsOn'
import { useVimKeys } from '../hooks/useVimKeys'
import { debug } from '../lib/console'
import { ignoreRestingPointer } from '../lib/inputModality'
import { isPageCovered, isTypingTarget } from '../lib/keyboard'
import { eventKey, isModifier, kindOf, type KeyNotation } from './keys'
import { CommandsContext, PendingKeysContext, commandFor, startsSequence, type CommandRegistry } from './registry'

/** What keeps a combination to itself: a menu, a popover, a dialog. Not the
 * game panel, whose commands the palette is for. */
const COVERED_FOR_COMBINATIONS = '[data-popover], [role="menu"], [role="dialog"]:not([data-game-panel])'

/**
 * Where the commands on screen are kept, and the one listener for every key
 * of the catalogue (see its rules there): a key pressed runs the command
 * bound to it now.
 *
 * The first key of a sequence waits for the next, shown by whatever reads
 * usePendingKeys (the sidebar, for `G`). That key, whatever it is, is taken:
 * it runs the sequence's command if there is one, and nothing typed while
 * it waits leaks through to the page, where `N` or `F` would act on it. A
 * combination, a press anywhere, the window losing focus or a change of
 * page stops the wait and does nothing else. Nothing else does: a timeout
 * would take the sidebar's keys away from whoever is still reading them.
 */
export function CommandsProvider({ children }: { children: ReactNode }) {
  const [registry] = useState<CommandRegistry>(() => new Map())
  const [pending, setPending] = useState<KeyNotation | null>(null)
  const shortcutsOn = useShortcutsOn()
  useVimKeys(pending === null)

  const { pathname } = useLocation()
  const [pendingOn, setPendingOn] = useState(pathname)
  if (pendingOn !== pathname) {
    setPendingOn(pathname)
    setPending(null)
  }

  useEffect(() => {
    if (pending) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat) return
      const key = eventKey(event)
      if (key === null) return
      if (kindOf(key) === 'chord') {
        if (document.querySelector(COVERED_FOR_COMBINATIONS)) return
      } else if (!shortcutsOn || isTypingTarget(document.activeElement) || isPageCovered()) {
        return
      }
      if (startsSequence(registry, key)) {
        event.preventDefault()
        setPending(key)
        return
      }
      const bound = commandFor(registry, key)
      if (!bound) return
      event.preventDefault()
      debug('Ran a command', { command: bound.command.id, keys: key })
      bound.run()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [registry, pending, shortcutsOn])

  useEffect(() => {
    if (!pending) return
    function stop() {
      setPending(null)
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (isModifier(event)) return
      // A combination is the browser's or the system's, never a sequence's.
      const key = eventKey(event)
      if (key === null || kindOf(key) === 'chord') {
        stop()
        return
      }
      event.preventDefault()
      event.stopPropagation()
      stop()
      if (event.repeat) return
      const keys = `${pending} ${key}`
      const bound = commandFor(registry, keys)
      if (!bound) return
      debug('Ran a command', { command: bound.command.id, keys })
      // On the way to another page by keyboard, the mouse is not in use.
      ignoreRestingPointer()
      bound.run()
    }
    // Capturing on the window, ahead of every other key listener.
    window.addEventListener('keydown', handleKeyDown, true)
    window.addEventListener('pointerdown', stop, true)
    window.addEventListener('blur', stop)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
      window.removeEventListener('pointerdown', stop, true)
      window.removeEventListener('blur', stop)
    }
  }, [registry, pending])

  return (
    <CommandsContext value={registry}>
      <PendingKeysContext value={pending}>{children}</PendingKeysContext>
    </CommandsContext>
  )
}
