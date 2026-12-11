import { useEffect } from 'react'

import { useContextMenu } from './useContextMenu'
import { isInstalled } from '../lib/display'
import { LinkMenu } from '../components/LinkMenu'

/**
 * The menu of one of the app's own links (see LinkMenu). Spread
 * `triggerProps` on the link and render `menu` beside it.
 *
 * The installed app has no tabs, so there a link has no menu: its
 * `triggerProps` are then empty, and `menu` is nothing.
 */
export function useLinkMenu<T extends HTMLElement = HTMLAnchorElement>(
  /** The app's address the link goes to. */
  to: string,
  /** Names the menu for assistive technology: the link's own text. */
  label: string,
  {
    ref,
    onOpenChange,
    keepFocus,
  }: {
    /** Another ref for the link, for one that needs it too. */
    ref?: (node: T | null) => void
    /** Told when the menu opens and closes, for a link inside something
     * that should stay as it is while it is open (see Sidebar). */
    onOpenChange?: (open: boolean) => void
    /** See ContextMenu's `keepFocus`. */
    keepFocus?: boolean
  } = {},
) {
  const { triggerProps, menu } = useContextMenu<T>(ref)
  const enabled = !isInstalled()

  useEffect(() => {
    if (!onOpenChange || !menu.open) return
    onOpenChange(true)
    return () => onOpenChange(false)
  }, [menu.open, onOpenChange])

  return {
    triggerProps: enabled ? triggerProps : {},
    menu: enabled ? <LinkMenu to={to} label={label} menu={menu} keepFocus={keepFocus} /> : null,
  }
}
