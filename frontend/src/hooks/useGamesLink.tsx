import type { MouseEvent, ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'

import { openInNewTab } from '../lib/newTab'
import { lookupGamesPath, type Lookup, type LookupKind } from '../types/lookup'
import { useUnsavedChangesContext } from './unsavedChanges'
import { useLinkMenu } from './useLinkMenu'

/**
 * The way to the games of a genre, a developer, a publisher or a platform
 * from something that stands for it but already does something else when
 * clicked, such as a genre to pick in the game form. Ctrl+click goes there,
 * asking first when that leaves changes behind, and a middle click opens them
 * in a new tab; a right-click or a long press opens a link's menu, with both.
 * Spread `triggerProps` on it and render `menu` beside it. With no `item`, or
 * one not created yet, there is nowhere to go.
 */
export function useGamesLink<T extends HTMLElement = HTMLButtonElement>(
  kind: LookupKind,
  item: Lookup | undefined,
  /** Entries of its own, before the way to its games. */
  { extra }: { extra?: ReactNode } = {},
) {
  const to = item ? lookupGamesPath(kind, item) : ''
  const navigate = useNavigate()
  const unsaved = useUnsavedChangesContext()
  const { triggerProps: menuProps, menu } = useLinkMenu<T>(to, item?.name ?? '', { inPlace: true, extra })
  if (!item) return { triggerProps: {}, menu: null }

  const triggerProps = {
    ...menuProps,
    // It is not a menu button: what a click does comes first.
    'aria-haspopup': undefined,
    'aria-expanded': undefined,
    onClickCapture(event: MouseEvent<T>) {
      if (!event.ctrlKey && !event.metaKey) {
        menuProps.onClickCapture?.(event)
        return
      }
      event.preventDefault()
      event.stopPropagation()
      unsaved.requestLeave(() => navigate(to))
    },
    // Nor does a middle press start the browser's autoscroll.
    onMouseDown(event: MouseEvent<T>) {
      if (event.button === 1) event.preventDefault()
    },
    onAuxClick(event: MouseEvent<T>) {
      if (event.button === 1) openInNewTab(to, event)
    },
  }

  return { triggerProps, menu }
}
