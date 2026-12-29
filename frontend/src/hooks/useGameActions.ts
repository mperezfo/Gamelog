import { useNavigate } from 'react-router-dom'

import { errorMessage } from '../api/client'
import { COMMANDS, type StaticCommand } from '../commands/catalogue'
import { copyText } from '../lib/clipboard'
import { isInstalled } from '../lib/display'
import { downloadFile } from '../lib/download'
import { gamePath } from '../lib/gameMenu'
import { showFailure } from '../lib/notice'
import type { Game } from '../types/game'
import { useDeleteGame } from '../queries/useGames'
import { useOffline } from '../queries/useOffline'
import { usePhone } from './usePhone'

/** One thing that can be done with a game, from its menu or the palette:
 * what it is called and drawn with is its command's (see the catalogue). */
interface GameAction {
  command: StaticCommand
  /** Actions of one section sit together, apart from the next. */
  section: 'open' | 'copy' | 'delete'
  /** Where it goes, for a menu to draw it as a link. */
  to?: string
  run: () => void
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
  const phone = usePhone()

  const actions: (GameAction | false)[] = [
    // On a phone the panel is as large as the page.
    !phone && {
      command: COMMANDS.openFullPage,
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
      command: COMMANDS.openInNewTab,
      section: 'open',
      run: () => {
        onLeave?.()
        window.open(path, '_blank', 'noopener')
      },
    },
    { command: COMMANDS.copyTitle, section: 'copy', run: () => void copyText(game.title) },
    !installed && {
      command: COMMANDS.copyLink,
      section: 'copy',
      run: () => void copyText(new URL(path, window.location.origin).href),
    },
    Boolean(game.cover_image_url) && {
      command: COMMANDS.saveCover,
      section: 'copy',
      run: () => downloadFile(game.cover_image_url!, game.title),
    },
    // At once, with no confirmation: the notice it leaves undoes it (see
    // useDeleteGame). A failure says so the same way, the menu being gone.
    {
      command: COMMANDS.deleteGame,
      section: 'delete',
      disabled: offline,
      run: () => {
        remove
          .mutateAsync(game)
          .then(() => onDeleted?.())
          .catch((error: unknown) => showFailure(`Not deleted. ${errorMessage(error)}`))
      },
    },
  ]
  return actions.filter((action): action is GameAction => Boolean(action))
}
