import type { ContextMenuState } from '../hooks/useContextMenu'
import { copyText } from '../lib/clipboard'
import { ContextMenu, MenuItem } from './ContextMenu'
import { ExternalLinkIcon, LinkIcon } from './icons'

/** The app's own menu for a link, in place of the browser's (see
 * ContextMenuGuard): opening it in a new tab, or copying it. */
export function LinkMenu({
  to,
  label,
  menu,
  keepFocus,
}: {
  /** Where the link goes: an address of the app's, or of another site. */
  to: string
  /** Names the menu for assistive technology: the link's own text. */
  label: string
  menu: ContextMenuState
  /** See ContextMenu's `keepFocus`. */
  keepFocus?: boolean
}) {
  return (
    <ContextMenu menu={menu} label={label} keepFocus={keepFocus}>
      <MenuItem icon={<ExternalLinkIcon />} onSelect={() => window.open(to, '_blank', 'noopener')}>
        Open in new tab
      </MenuItem>
      <MenuItem icon={<LinkIcon />} onSelect={() => void copyText(new URL(to, window.location.origin).href)}>
        Copy link
      </MenuItem>
    </ContextMenu>
  )
}
