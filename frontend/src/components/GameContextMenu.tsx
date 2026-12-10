import { useMemo, type HTMLAttributes, type ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'

import type { ContextMenuState, ContextMenuTriggerProps } from '../hooks/useContextMenu'
import { useGameMenu } from '../hooks/useGameMenu'
import { useGames } from '../hooks/useGames'
import { NestedPanels } from '../hooks/useNestedPanel'
import { copyText } from '../lib/clipboard'
import { coverFocalStyle } from '../lib/cover'
import { isInstalled } from '../lib/display'
import { closeGameMenu, useGameMenuStore } from '../lib/gameMenu'
import type { Game } from '../types/game'
import { ContextMenu, MenuItem, MenuSeparator } from './ContextMenu'
import { CoverImage } from './CoverImage'
import { Emoji } from './Emoji'
import { CopyIcon, DeviceIcon, ExpandIcon, ExternalLinkIcon, LinkIcon, TagIcon } from './icons'
import { LookupIcon } from './LookupIcon'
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
  const navigate = useNavigate()
  const path = `/games/${game.slug}`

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
            <PlatformBadge platform={game.platform} />
          </div>
        </div>
      }
    >
      <MenuItem
        icon={<ExpandIcon />}
        onSelect={() => {
          onLeave?.()
          navigate(path)
        }}
        leavesPage
      >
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
      {(game.platform || (game.genres ?? []).length > 0) && <MenuSeparator />}
      {/* The games it has something in common with, on the Games page. */}
      {game.platform && (
        <MenuItem
          icon={<DeviceIcon />}
          onSelect={() => {
            onLeave?.()
            navigate(`/games?platform=${encodeURIComponent(game.platform!.slug)}`)
          }}
          leavesPage
        >
          All <Emoji value={game.platform.name} /> games
        </MenuItem>
      )}
      {(game.genres ?? []).map((genre) => (
        <MenuItem
          key={genre.id}
          icon={genre.icon ? <LookupIcon value={genre.icon} color={genre.color} /> : <TagIcon />}
          onSelect={() => {
            onLeave?.()
            navigate(`/games?genre=${encodeURIComponent(genre.slug)}`)
          }}
          leavesPage
        >
          All <Emoji value={genre.name} /> games
        </MenuItem>
      ))}
      <MenuSeparator />
      <MenuItem icon={<CopyIcon />} onSelect={() => void copyText(game.title)}>
        Copy title
      </MenuItem>
      {!isInstalled() && (
        <MenuItem icon={<LinkIcon />} onSelect={() => void copyText(new URL(path, window.location.origin).href)}>
          Copy link
        </MenuItem>
      )}
    </ContextMenu>
  )
}
