import type { ContextMenuState } from '../hooks/useContextMenu'
import { isInstalled } from '../lib/display'
import { downloadFile } from '../lib/download'
import { ContextMenu, MenuItem } from './ContextMenu'
import { DownloadIcon, ExternalLinkIcon } from './icons'

interface CoverMenuProps {
  menu: ContextMenuState
  url: string
  /** What the image is saved as. */
  fileName: string
}

/** What a cover offers when held or right-clicked, wherever it is shown on
 * its own: the browser's own menu for a picture is held back (see
 * ContextMenuGuard). */
export function CoverMenu({ menu, url, fileName }: CoverMenuProps) {
  return (
    <ContextMenu menu={menu} label="Cover">
      {/* The installed app has no tabs. */}
      {!isInstalled() && (
        <MenuItem icon={<ExternalLinkIcon />} onSelect={() => window.open(url, '_blank', 'noopener')}>
          Open image in new tab
        </MenuItem>
      )}
      <MenuItem icon={<DownloadIcon />} onSelect={() => downloadFile(url, fileName)}>
        Save cover
      </MenuItem>
    </ContextMenu>
  )
}
