import { useMemo, type HTMLAttributes, type ReactElement } from 'react'

import { errorMessage } from '../api/client'
import type { ContextMenuState, ContextMenuTriggerProps } from '../hooks/useContextMenu'
import { useGameMenu } from '../hooks/useGameMenu'
import { useDeleteGame, useGames } from '../hooks/useGames'
import { useOffline } from '../hooks/useOffline'
import { showNotice } from '../lib/notice'
import { NestedPanels } from '../hooks/useNestedPanel'
import { copyText } from '../lib/clipboard'
import { coverFocalStyle } from '../lib/cover'
import { isInstalled } from '../lib/display'
import { downloadFile } from '../lib/download'
import { closeGameMenu, gamePath, useGameMenuStore } from '../lib/gameMenu'
import type { Game } from '../types/game'
import { ContextMenu, MenuAction, MenuItem, MenuSeparator } from './ContextMenu'
import { CoverImage } from './CoverImage'
import { Emoji } from './Emoji'
import { CopyIcon, DownloadIcon, ExpandIcon, ExternalLinkIcon, LinkIcon, TrashIcon } from './icons'
import { PlatformBadge } from './PlatformBadge'

/** A box standing for a game, with its menu: for a card whose button
 * covers it rather than holds it (see UpcomingRelease), so that holding
 * the cover or the title opens the menu as well. */
export function GameMenuArea({
  game,
  ref,
  children,
  ...props
}: { game: Game; ref?: (node: HTMLDivElement | null) => void } & HTMLAttributes<HTMLDivElement>) {
  const triggerProps = useGameMenu<HTMLDivElement>(game, { ref })
  return (
    <div {...props} {...triggerProps}>
      {children}
    </div>
  )
}

/** A game's menu for an element drawn by someone else, such as a table's
 * row or a list's option, handed what to spread on it. */
export function GameMenuTrigger<T extends HTMLElement = HTMLButtonElement>({
  game,
  hint,
  keepFocus,
  onLeave,
  children,
}: {
  game: Game
  hint?: boolean
  keepFocus?: boolean
  onLeave?: () => void
  children: (triggerProps: ContextMenuTriggerProps<T>) => ReactElement
}) {
  return children(useGameMenu<T>(game, { hint, keepFocus, onLeave }))
}

/** The one game menu of the app, for whichever game asked last (see
 * useGameMenu), showing the game as the library has it now. */
export function GameMenuHost() {
  const { request, open } = useGameMenuStore()
  const games = useGames()
  const anchorRef = useMemo(() => ({ current: request?.anchor ?? null }), [request])
  if (!request) return null
  const game = games.data?.find((candidate) => candidate.id === request.game.id) ?? request.game
  const menu: ContextMenuState = {
    anchorRef,
    open,
    source: request.source,
    point: request.point,
    close: closeGameMenu,
  }
  return (
    <NestedPanels.Provider value={request.parent}>
      <GameContextMenu game={game} menu={menu} keepFocus={request.keepFocus} onLeave={request.onLeave} />
    </NestedPanels.Provider>
  )
}

/** What can be done with a game from wherever it shows, held on a touch
 * screen or right-clicked (see useContextMenu). */
function GameContextMenu({
  game,
  menu,
  keepFocus,
  onLeave,
}: {
  game: Game
  menu: ContextMenuState
  keepFocus?: boolean
  onLeave?: () => void
}) {
  const path = gamePath(game)
  const offline = useOffline()
  const remove = useDeleteGame()

  // At once, with no confirmation: the notice it leaves undoes it (see
  // useDeleteGame). A failure says so the same way, the menu being gone.
  function deleteGame() {
    remove.mutateAsync(game).catch((error: unknown) => showNotice(errorMessage(error)))
  }

  return (
    <ContextMenu
      menu={menu}
      label={game.title}
      keepFocus={keepFocus}
      header={
        <div className="flex items-center gap-3">
          <CoverImage
            url={game.cover_image_url}
            size="sm"
            className="aspect-[3/4] w-10 shrink-0 rounded-[3px] bg-well"
            style={coverFocalStyle(game)}
            iconClassName="size-4"
          />
          <div className="flex min-w-0 flex-col items-start gap-1">
            <span className="line-clamp-2 text-sm leading-snug font-medium break-words text-ink">
              <Emoji value={game.title} />
            </span>
            {/* All the games on it, on the Games page. */}
            {game.platform && (
              <MenuAction
                onSelect={onLeave}
                to={`/games?platform=${encodeURIComponent(game.platform.slug)}`}
                tooltip={`All ${game.platform.name} games`}
                className="-m-1 flex max-w-full rounded-[6px] p-1 transition-[filter] duration-75 hover:brightness-110 focus-visible:outline-2 focus-visible:outline-accent"
              >
                <PlatformBadge platform={game.platform} />
              </MenuAction>
            )}
          </div>
        </div>
      }
    >
      <MenuItem icon={<ExpandIcon />} onSelect={onLeave} to={path}>
        Open full page
      </MenuItem>
      {/* The installed app has no tabs. */}
      {!isInstalled() && (
        <MenuItem
          icon={<ExternalLinkIcon />}
          onSelect={() => {
            onLeave?.()
            window.open(path, '_blank', 'noopener')
          }}
        >
          Open in new tab
        </MenuItem>
      )}
      <MenuSeparator />
      <MenuItem icon={<CopyIcon />} onSelect={() => void copyText(game.title)}>
        Copy title
      </MenuItem>
      {!isInstalled() && (
        <MenuItem icon={<LinkIcon />} onSelect={() => void copyText(new URL(path, window.location.origin).href)}>
          Copy link
        </MenuItem>
      )}
      {game.cover_image_url && (
        <MenuItem icon={<DownloadIcon />} onSelect={() => downloadFile(game.cover_image_url!, game.title)}>
          Save cover
        </MenuItem>
      )}
      {/* Last and apart, in the colour of the app's other delete buttons. */}
      <MenuSeparator />
      <MenuItem icon={<TrashIcon />} tone="danger" disabled={offline} onSelect={deleteGame}>
        Delete
      </MenuItem>
    </ContextMenu>
  )
}
