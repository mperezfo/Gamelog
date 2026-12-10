import { useContext, useId } from 'react'

import { closeGameMenu, openGameMenu, useGameMenuOpenFor } from '../lib/gameMenu'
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
  return triggerProps
}
