import { useEffect } from 'react'

import { useContextMenu } from './useContextMenu'
import { copyText } from '../lib/clipboard'
import { isInstalled } from '../lib/display'
import { ContextMenu, MenuItem } from '../components/ContextMenu'
import { ExternalLinkIcon, LinkIcon } from '../components/icons'

/**
 * The menu of one of the app's own links, in place of the browser's (see
 * ContextMenuGuard): opening it in a new tab, or copying it. Spread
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
  }: {
    /** Another ref for the link, for one that needs it too. */
    ref?: (node: T | null) => void
    /** Told when the menu opens and closes, for a link inside something
     * that should stay as it is while it is open (see Sidebar). */
    onOpenChange?: (open: boolean) => void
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
    menu: enabled ? (
      <ContextMenu menu={menu} label={label}>
        <MenuItem icon={<ExternalLinkIcon />} onSelect={() => window.open(to, '_blank', 'noopener')}>
          Open in new tab
        </MenuItem>
        <MenuItem icon={<LinkIcon />} onSelect={() => void copyText(new URL(to, window.location.origin).href)}>
          Copy link
        </MenuItem>
      </ContextMenu>
    ) : null,
  }
}
