import { Fragment, useMemo, type HTMLAttributes, type ReactElement } from 'react'

import type { ContextMenuState, ContextMenuTriggerProps } from '../hooks/useContextMenu'
import { useGameActions } from '../hooks/useGameActions'
import { useGameMenu } from '../hooks/useGameMenu'
import { useGames } from '../queries/useGames'
import { NestedPanels } from '../hooks/useNestedPanel'
import { coverFocalStyle } from '../lib/cover'
import { closeGameMenu, useGameMenuStore } from '../lib/gameMenu'
import type { Game } from '../types/game'
import { lookupGamesPath, seeGamesOf } from '../types/lookup'
import { ContextMenu, MenuAction, MenuItem, MenuSeparator } from './ContextMenu'
import { CoverImage } from './CoverImage'
import { Emoji } from './Emoji'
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
  const actions = useGameActions(game, { onLeave })

  return (
    <ContextMenu
      menu={menu}
      label={game.title}
      keepFocus={keepFocus}
      header={
        <div className="flex items-center gap-3">
          <CoverImage
            url={game.cover_image_url}
            game={game}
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
                to={lookupGamesPath('platforms', game.platform)}
                tooltip={seeGamesOf('platforms', game.platform.name)}
                className="-m-1 flex max-w-full rounded-[6px] p-1 transition-[filter] duration-75 hover:brightness-110 focus-visible:outline-2 focus-visible:outline-accent"
              >
                <PlatformBadge platform={game.platform} />
              </MenuAction>
            )}
          </div>
        </div>
      }
    >
      {actions.map(({ command, section, disabled, to, run }, index) => (
        <Fragment key={command.id}>
          {/* The delete last and apart, in the colour of the app's other
              delete buttons. */}
          {index > 0 && actions[index - 1].section !== section && <MenuSeparator />}
          <MenuItem
            icon={<command.icon />}
            tone={command.danger ? 'danger' : undefined}
            disabled={disabled}
            // A link, for the menu to open it as one (see MenuItem).
            to={to}
            onSelect={to ? onLeave : run}
          >
            {command.label}
          </MenuItem>
        </Fragment>
      ))}
    </ContextMenu>
  )
}
