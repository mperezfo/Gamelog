import { memo, useMemo, type CSSProperties } from 'react'

import { useContextMenu, type ContextMenuState } from '../hooks/useContextMenu'
import { coverFocalStyle } from '../lib/cover'
import { genreColor } from '../lib/genreIcons'
import type { MapGame, MapGenre } from '../lib/genreMap'
import type { Circle, Point } from '../lib/genreMapLayout'
import type { Arrangement } from '../lib/genreMapScene'
import type { Game } from '../types/game'
import { CoverImage } from './CoverImage'
import { Emoji } from './Emoji'
import { GameMenuTrigger } from './GameContextMenu'
import { LinkMenu } from './LinkMenu'
import { LookupIcon } from './LookupIcon'

const MOVE = 'duration-[450ms] ease-(--ease-move) motion-reduce:transition-none in-data-still:transition-none'

/** Not at once, or a pointer on its way over the map would make it flash. */
const DIMMED = 'opacity-20 delay-100'

/** The greatest size of an icon on screen, in pixels: beyond that, making the
 * map larger does not make it larger. */
const MOST_ICON = 36
const iconSize = (r: number) => Math.min(8 + r * 0.32, 26)

/** An island that asks for its menu. */
export interface IslandMenuRequest extends Pick<ContextMenuState, 'source' | 'point' | 'open'> {
  index: number
  anchor: HTMLElement | null
}

/** What opens the menu of an island. There is one menu for all of them (see
 * IslandMenu): one for each would slow the map down. */
function useIslandMenu(index: number, onMenu: (request: IslandMenuRequest) => void) {
  const { triggerProps } = useContextMenu<HTMLElement>(undefined, {
    controlled: {
      open: false,
      onOpen: (source, point, anchor) => onMenu({ index, source, point, anchor, open: true }),
      onClose: () => {},
    },
  })
  // It is not a menu button: what a click does comes first.
  return { ...triggerProps, 'aria-haspopup': undefined, 'aria-expanded': undefined }
}

/** The menu of an island: how many games its genre has, and the way to
 * them. */
export function IslandMenu({
  entry,
  to,
  request,
  onClose,
}: {
  entry: MapGenre
  to: string
  request: IslandMenuRequest
  onClose: () => void
}) {
  const { anchor, ...rest } = request
  const anchorRef = useMemo(() => ({ current: anchor }), [anchor])
  const { genre, count } = entry
  return (
    <LinkMenu
      to={to}
      label={genre.name}
      menu={{ ...rest, anchorRef, close: onClose }}
      inPlace
      header={
        <div className="flex items-center gap-2 text-sm">
          {genre.icon && <LookupIcon value={genre.icon} color={genreColor(genre)} />}
          <span className="min-w-0 truncate font-medium text-ink">
            <Emoji value={genre.name} />
          </span>
          <span className="ml-auto shrink-0 pl-3 text-ink-faint">{gamesOf(count)}</span>
        </div>
      }
    />
  )
}

const gamesOf = (count: number) => (count === 1 ? '1 game' : `${count} games`)

interface IslandProps {
  entry: MapGenre
  genres: MapGenre[]
  index: number
  onMenu: (request: IslandMenuRequest) => void
  circle: Circle
  /** The radius it has on the map, which it is drawn at before it is
   * scaled. */
  size: number
  arrangement: Arrangement
  /** The scale of the map. */
  scale: number
  open: boolean
  /** How much of its colour it has: 0 at rest, 1 for one that shares games
   * with the one pointed at or open, and 2 for that one. */
  tone: 0 | 1 | 2
  /** How blurred it is, from 0 to 1, for one in the background. */
  behind: number | null
  /** Whether the lines of the games go under it. */
  overLines: boolean
  /** Whether there are covers on it, and whether they can be pressed. */
  covers: 'none' | 'seen' | 'pressable'
  /** Whether there can be any yet. */
  withCovers: boolean
  /** The genre that a game has to have for its cover to be there. */
  only: number | null
  /** Whether all its covers are dimmed, or those of the games without a
   * genre, or other than one. */
  dimmed: boolean
  genreKept: number | null
  gameKept: number | null
  large: boolean
  /** The size of the titles under its covers, if they have them. */
  titles: number | null
}

/** An island of the genre map, with its games on it. */
export const Island = memo(function Island({
  entry,
  genres,
  index,
  onMenu,
  circle,
  size,
  arrangement,
  scale,
  open,
  tone,
  behind,
  overLines,
  covers,
  withCovers,
  only,
  dimmed,
  genreKept,
  gameKept,
  large,
  titles,
}: IslandProps) {
  const { genre, count, games } = entry
  const triggerProps = useIslandMenu(index, onMenu)
  const grown = circle.r / size
  const at = { translate: `${circle.x}px ${circle.y}px` }
  const empty = games.length === 0
  return (
    // The island and its covers are apart, for the lines to go between them.
    <li>
      <div inert={behind !== null} className={`absolute size-0 transition-[translate,scale] ${MOVE} ${behind !== null ? '-z-1' : overLines ? 'z-2' : ''}`} style={{ ...at, scale: grown }}>
        <span
          className={`absolute -translate-1/2 rounded-full transition-opacity ${MOVE} ${behind === null ? 'opacity-0' : ''}`}
          style={blurred(size, behind ?? 0)}
        />
        <button
          {...triggerProps}
          type="button"
          data-island={index}
          aria-label={`${genre.name}: ${gamesOf(count)}`}
          aria-expanded={open}
          className={[
            `tint-exact absolute flex -translate-1/2 items-center justify-center rounded-full transition-opacity ${MOVE}`,
            'before:absolute before:inset-0 before:rounded-full before:bg-current before:transition-opacity before:duration-200 motion-reduce:before:transition-none',
            'focus-visible:ring-[length:calc(var(--line)*2)] focus-visible:ring-accent/60 focus-visible:outline-none',
            empty ? `border-(length:--line) border-dashed bg-canvas ${tone === 0 ? 'border-line-strong' : 'border-current'}` : 'bg-sunken',
            tone === 2 ? 'before:opacity-25' : tone === 1 ? 'before:opacity-15' : 'before:opacity-0',
            behind === null ? '' : 'opacity-0',
          ].join(' ')}
          style={
            {
              '--tint': genreColor(genre) ?? 'var(--gl-ink-faint)',
              width: size * 2,
              height: size * 2,
              '--line': `${1 / grown / scale}px`,
            } as CSSProperties
          }
        >
          {genre.icon && (
            <span
              aria-hidden="true"
              className={`relative flex transition-[opacity,scale] ${MOVE} ${covers === 'none' ? '' : 'opacity-0'}`}
              style={{ fontSize: iconSize(size), scale: Math.min(iconSize(circle.r), MOST_ICON / scale) / iconSize(size) / grown }}
            >
              <LookupIcon value={genre.icon} color={genreColor(genre)} />
            </span>
          )}
        </button>
      </div>
      {withCovers && !empty && (
        <ul
          aria-label={genre.name}
          inert={covers !== 'pressable'}
          className={`absolute z-3 size-0 transition-[translate,scale,opacity,visibility] ${MOVE} ${covers === 'none' ? 'invisible opacity-0' : dimmed ? DIMMED : ''}`}
          style={{ ...at, scale: circle.r / arrangement.r / DRAWN }}
        >
          {games.map((placed) => (
            <Mark
              key={placed.game.id}
              placed={placed}
              genres={genres}
              {...arrangement.places.get(placed.game.id)!}
              shown={only === null || placed.genres.includes(only)}
              dimmed={(genreKept !== null && !placed.genres.includes(genreKept)) || (gameKept !== null && placed.game.id !== gameKept)}
              large={large}
              title={titles}
            />
          ))}
        </ul>
      )}
    </li>
  )
})

/** An island out of focus: its edges fade out, and the further it is the more
 * they do. A gradient rather than a blur, which takes a phone much longer to
 * draw. */
function blurred(size: number, soft: number): CSSProperties {
  const width = size * 2 * (1 + soft * 0.5)
  return {
    width,
    height: width,
    background: `radial-gradient(closest-side, var(--gl-sunken) ${Math.round((1 - soft) * 98)}%, transparent)`,
  }
}

interface IslandNameProps {
  entry: MapGenre
  index: number
  onMenu: (request: IslandMenuRequest) => void
  /** The middle of the island, and its top. */
  x: number
  y: number
  shown: boolean
  strong: boolean
}

/** The name of an island. It is a part of it for the pointer: where covers
 * fill the island, there is little else to press. */
export const IslandName = memo(function IslandName({ entry, index, onMenu, x, y, shown, strong }: IslandNameProps) {
  const triggerProps = useIslandMenu(index, onMenu)
  return (
    <div className={`absolute size-0 transition-[translate,opacity] ${MOVE} ${shown ? '' : 'opacity-0'}`} style={{ translate: `${x}px ${y}px` }}>
      <span
        {...triggerProps}
        data-island-name={index}
        className={`absolute bottom-0 left-0 w-max origin-bottom -translate-x-1/2 scale-(--name-scale) pb-[5px] text-xs leading-none font-medium transition-colors duration-150 before:absolute before:-inset-x-1.5 before:-top-2 before:bottom-0 ${shown ? 'pointer-events-auto' : ''} ${strong ? 'text-ink' : 'text-ink-muted'}`}
      >
        <Emoji value={entry.genre.name} />
      </span>
    </div>
  )
})

/** The size that covers are drawn at, in pixels and with the space around
 * them, before they are scaled down to fit their island. If they were drawn
 * at the size they have on the map, the browser would round each side to a
 * whole pixel, and they would not look round once the map is larger. */
const DRAWN = 100
const SIDE = DRAWN * 0.92

/** `x` and `y` are measured from the middle of the island. One unit is the
 * width of a cover with the space around it. */
interface MarkProps extends Point {
  placed: MapGame
  genres: MapGenre[]
  shown: boolean
  dimmed: boolean
  large: boolean
  /** The size of its title, if it is there. */
  title: number | null
}

/** A game: its cover. */
const Mark = memo(function Mark({ placed, genres, x, y, shown, dimmed, large, title }: MarkProps) {
  const { game } = placed
  const label = `${game.title}: ${placed.genres.map((index) => genres[index].genre.name).join(', ')}`
  return (
    <li
      className={`absolute transition-[opacity,translate] ${MOVE} hover:z-1 ${shown ? (dimmed ? DIMMED : '') : 'opacity-0'}`}
      style={{ translate: `${x * DRAWN - SIDE / 2}px ${y * DRAWN - SIDE / 2}px`, width: SIDE, height: SIDE }}
    >
      <GameMenuTrigger game={game}>
        {(triggerProps) => (
          <button
            {...triggerProps}
            type="button"
            data-game={game.id}
            aria-label={label}
            data-tooltip={label}
            inert={!shown}
            className={`size-full overflow-hidden rounded-full transition-[scale,translate] ${MOVE} focus-visible:ring-4 focus-visible:ring-accent focus-visible:outline-none ${title === null ? 'pointer-fine:hover:scale-[1.06]' : '-translate-y-[10%] scale-[0.78]'}`}
          >
            <Face game={game} large={large} />
          </button>
        )}
      </GameMenuTrigger>
      {title !== null && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -inset-x-1 bottom-0 animate-appear truncate text-center leading-tight font-medium text-ink"
          style={{ fontSize: title }}
        >
          {game.title}
        </span>
      )}
    </li>
  )
})

/** A separate component, so that showing or dimming a few hundred games does
 * not render their covers again. */
const Face = memo(function Face({ game, large }: { game: Game; large: boolean }) {
  return (
    <CoverImage
      url={game.cover_image_url}
      game={game}
      size={large ? 'md' : 'sm'}
      className="size-full bg-well"
      style={coverFocalStyle(game)}
      iconClassName="size-1/2"
    />
  )
})
