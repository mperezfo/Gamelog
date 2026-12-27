import { useContext, useId, type MouseEvent } from 'react'

import { isInstalled } from '../lib/display'
import { closeGameMenu, gamePath, openGameMenu, useGameMenuOpenFor } from '../lib/gameMenu'
import { openInNewTab } from '../lib/newTab'
import type { Game } from '../types/game'
import { useContextMenu } from './useContextMenu'
import { NestedPanels } from './useNestedPanel'

/**
 * A game's menu for an element that stands for it: spread what this returns
 * on the element. The menu itself is drawn once for the whole app (see
 * GameMenuHost), not beside each element: it outlasts what opened it, such
 * as a search result or a list in a popup that closes as the menu takes the
 * focus or the pointer, and a page of a few hundred games does not carry a
 * few hundred menus.
 *
 * A middle click on it opens the game's page in a new tab, as it would on a
 * link to it: most of what stands for a game is a button that opens its
 * panel. Not in the installed app, which has no tabs.
 */
export function useGameMenu<T extends HTMLElement = HTMLButtonElement>(
  game: Game | undefined,
  {
    ref,
    hint,
    keepFocus = false,
    onLeave,
  }: {
    ref?: (node: T | null) => void
    hint?: boolean
    /** Leaves focus where it is when the menu opens with a mouse (see
     * Popover's `keepFocus`). A sheet on a touch screen still takes it, or
     * the keyboard would stay up over it. */
    keepFocus?: boolean
    /** See GameMenuRequest's `onLeave`. */
    onLeave?: () => void
  } = {},
) {
  const owner = useId()
  const parent = useContext(NestedPanels)
  const open = useGameMenuOpenFor(owner)
  const { triggerProps } = useContextMenu<T>(ref, {
    hint,
    controlled: {
      open,
      onOpen: (source, point, anchor) => {
        if (game) openGameMenu({ game, source, point, anchor, owner, parent, keepFocus, onLeave })
      },
      onClose: closeGameMenu,
    },
  })
  if (isInstalled()) return triggerProps
  return {
    ...triggerProps,
    // Nor does it start the browser's autoscroll.
    onMouseDown(event: MouseEvent<T>) {
      if (event.button === 1) event.preventDefault()
    },
    onAuxClick(event: MouseEvent<T>) {
      // Taken already by a game's element inside this one.
      if (event.button !== 1 || !game || event.defaultPrevented) return
      event.preventDefault()
      openInNewTab(gamePath(game), event)
    },
  }
}
