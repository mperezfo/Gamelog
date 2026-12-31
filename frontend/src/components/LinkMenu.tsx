import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'

import type { ContextMenuState } from '../hooks/useContextMenu'
import { useUnsavedChangesContext } from '../hooks/unsavedChanges'
import { copyText } from '../lib/clipboard'
import { isInstalled } from '../lib/display'
import { ContextMenu, MenuItem } from './ContextMenu'
import { ExternalLinkIcon, GridIcon, LinkIcon } from './icons'

/** The app's own menu for a link, in place of the browser's (see
 * ContextMenuGuard): opening it in a new tab, or copying it. */
export function LinkMenu({
  to,
  label,
  menu,
  header,
  keepFocus,
  inPlace = false,
  children,
}: {
  /** Where the link goes: an address of the app's, or of another site. */
  to: string
  /** Names the menu for assistive technology: the link's own text. */
  label: string
  menu: ContextMenuState
  /** See ContextMenu's `header`. */
  header?: ReactNode
  /** See ContextMenu's `keepFocus`. */
  keepFocus?: boolean
  /** Goes there in the same tab as well: for something that is not itself a
   * link, whose click does something else (see useGamesLink). */
  inPlace?: boolean
  /** Entries before the link's own. */
  children?: ReactNode
}) {
  return (
    <ContextMenu menu={menu} label={label} header={header} keepFocus={keepFocus}>
      {children}
      {inPlace && <ShowGames to={to} name={label} />}
      {!isInstalled() && (
        <MenuItem icon={<ExternalLinkIcon />} onSelect={() => window.open(to, '_blank', 'noopener')}>
          Open in new tab
        </MenuItem>
      )}
      <MenuItem icon={<LinkIcon />} onSelect={() => void copyText(new URL(to, window.location.origin).href)}>
        Copy link
      </MenuItem>
    </ContextMenu>
  )
}

/** Goes to the games in the same tab, asking first when that leaves changes
 * behind: then once the menu has closed, which on a touch screen is a step
 * back in history. */
function ShowGames({ to, name }: { to: string; name: string }) {
  const unsaved = useUnsavedChangesContext()
  const navigate = useNavigate()
  return (
    <MenuItem
      icon={<GridIcon />}
      to={unsaved.dirty ? undefined : to}
      onSelect={unsaved.dirty ? () => unsaved.requestLeave(() => navigate(to)) : undefined}
    >
      See {name} games
    </MenuItem>
  )
}
