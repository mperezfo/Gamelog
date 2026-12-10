import type { HTMLAttributes } from 'react'
import { useNavigate } from 'react-router-dom'

import { useContextMenu, type ContextMenuState } from '../hooks/useContextMenu'
import { useUpdateGame } from '../hooks/useGames'
import { copyText } from '../lib/clipboard'
import { coverFocalStyle } from '../lib/cover'
import { isInstalled } from '../lib/display'
import { gameInput } from '../lib/gameInput'
import { GAME_STATUSES, STATUS_DOT, STATUS_LABELS, type Game } from '../types/game'
import { ContextMenu, MenuChoices, MenuItem } from './ContextMenu'
import { CoverImage } from './CoverImage'
import { Emoji } from './Emoji'
import { CopyIcon, ExpandIcon, ExternalLinkIcon, LinkIcon } from './icons'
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
  const { triggerProps, menu } = useContextMenu<HTMLDivElement>(ref)
  return (
    <>
      <div {...props} {...triggerProps}>
        {children}
      </div>
      <GameContextMenu game={game} menu={menu} />
    </>
  )
}

/** What can be done with a game from wherever it shows, held on a touch
 * screen or right-clicked (see useContextMenu). */
export function GameContextMenu({ game, menu }: { game: Game; menu: ContextMenuState }) {
  const navigate = useNavigate()
  const path = `/games/${game.slug}`

  return (
    <ContextMenu
      menu={menu}
      label={game.title}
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
      <StatusChoices game={game} />
      <MenuItem icon={<ExpandIcon />} onSelect={() => navigate(path)} leavesPage>
        Open full page
      </MenuItem>
      <MenuItem icon={<CopyIcon />} onSelect={() => void copyText(game.title)}>
        Copy title
      </MenuItem>
      {/* The installed app has no tabs. */}
      {!isInstalled() && (
        <>
          <MenuItem icon={<ExternalLinkIcon />} onSelect={() => window.open(path, '_blank', 'noopener')}>
            Open in new tab
          </MenuItem>
          <MenuItem icon={<LinkIcon />} onSelect={() => void copyText(new URL(path, window.location.origin).href)}>
            Copy link
          </MenuItem>
        </>
      )}
    </ContextMenu>
  )
}

/** Moves the game to another status, as a drag between the board's columns
 * would, which a phone cannot do. Its own component so that the update is
 * only set up while the menu is showing, not for every game on the page. */
function StatusChoices({ game }: { game: Game }) {
  const update = useUpdateGame()
  return (
    <MenuChoices
      label="Status"
      value={game.status}
      options={GAME_STATUSES.map((status) => ({
        value: status,
        label: STATUS_LABELS[status],
        marker: <span aria-hidden="true" className={`size-2 rounded-full ${STATUS_DOT[status]}`} />,
      }))}
      onSelect={(status) => update.mutate({ id: game.id, input: gameInput(game, { status }) })}
    />
  )
}
