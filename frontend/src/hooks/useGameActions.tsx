import type { ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'

import { errorMessage } from '../api/client'
import { CopyIcon, DownloadIcon, ExpandIcon, ExternalLinkIcon, LinkIcon, TrashIcon } from '../components/icons'
import { copyText } from '../lib/clipboard'
import { isInstalled } from '../lib/display'
import { downloadFile } from '../lib/download'
import { gamePath } from '../lib/gameMenu'
import { showNotice } from '../lib/notice'
import type { Game } from '../types/game'
import { useDeleteGame } from './useGames'
import { useOffline } from './useOffline'

/** One thing that can be done with a game, from its menu or the palette. */
export interface GameAction {
  id: string
  label: string
  icon: ReactElement
  /** Actions of one section sit together, apart from the next. */
  section: 'open' | 'copy' | 'delete'
  /** Where it goes, for a menu to draw it as a link. */
  to?: string
  run: () => void
  danger?: boolean
  disabled?: boolean
}

/**
 * What can be done with a game, in the order its menu shows it (see
 * GameContextMenu) and the palette lists it (see GamePanel): written once,
 * so that the two never disagree.
 *
 * `onLeave` runs before leaving for the game's page or a new tab.
 * `openFullPage` stands in for going to the game's page, for the panel,
 * which asks first when changes would be lost; `onDeleted` runs once a
 * delete has gone through.
 */
export function useGameActions(
  game: Game,
  { onLeave, openFullPage, onDeleted }: { onLeave?: () => void; openFullPage?: () => void; onDeleted?: () => void } = {},
): GameAction[] {
  const path = gamePath(game)
  const offline = useOffline()
  const remove = useDeleteGame()
  const navigate = useNavigate()
  const installed = isInstalled()

  const actions: (GameAction | false)[] = [
    {
      id: 'open',
      label: 'Open full page',
      icon: <ExpandIcon />,
      section: 'open',
      to: path,
      run:
        openFullPage ??
        (() => {
          onLeave?.()
          navigate(path)
        }),
    },
    // The installed app has no tabs.
    !installed && {
      id: 'open-tab',
      label: 'Open in new tab',
      icon: <ExternalLinkIcon />,
      section: 'open',
      run: () => {
        onLeave?.()
        window.open(path, '_blank', 'noopener')
      },
    },
    { id: 'copy-title', label: 'Copy title', icon: <CopyIcon />, section: 'copy', run: () => void copyText(game.title) },
    !installed && {
      id: 'copy-link',
      label: 'Copy link',
      icon: <LinkIcon />,
      section: 'copy',
      run: () => void copyText(new URL(path, window.location.origin).href),
    },
    Boolean(game.cover_image_url) && {
      id: 'save-cover',
      label: 'Save cover',
      icon: <DownloadIcon />,
      section: 'copy',
      run: () => downloadFile(game.cover_image_url!, game.title),
    },
    // At once, with no confirmation: the notice it leaves undoes it (see
    // useDeleteGame). A failure says so the same way, the menu being gone.
    {
      id: 'delete',
      label: 'Delete',
      icon: <TrashIcon />,
      section: 'delete',
      danger: true,
      disabled: offline,
      run: () => {
        remove
          .mutateAsync(game)
          .then(() => onDeleted?.())
          .catch((error: unknown) => showNotice(errorMessage(error)))
      },
    },
  ]
  return actions.filter((action): action is GameAction => Boolean(action))
}
