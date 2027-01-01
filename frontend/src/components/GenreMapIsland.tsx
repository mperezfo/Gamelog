import { memo, useMemo, type CSSProperties } from 'react'

import { useContextMenu, type ContextMenuState } from '../hooks/useContextMenu'
import { coverFocalStyle } from '../lib/cover'
import { genreColor } from '../lib/genreIcons'
import type { MapGame, MapGenre } from '../lib/genreMap'
import type { Circle, Point } from '../lib/genreMapLayout'
import type { Places } from '../lib/genreMapScene'
import type { Variant } from '../prototype/variants'
import type { Game } from '../types/game'
import { CoverImage } from './CoverImage'
import { Emoji } from './Emoji'
import { GameMenuTrigger } from './GameContextMenu'
import { LinkMenu } from './LinkMenu'
import { LookupIcon } from './LookupIcon'

const MOVE = 'duration-[450ms] ease-(--ease-move) motion-reduce:transition-none in-data-still:transition-none'

/** Not at once, or a pointer on its way over the map would make it flash. */
const DIMMED = 'opacity-20 delay-100'

/** An island behind an open one. */
const BEHIND: Record<Variant<'rest'>, string> = {
  pale: 'bg-sunken opacity-60 hover:opacity-100',
  outline: 'border-(length:--line) border-line-strong opacity-70 hover:opacity-100',
  icons: 'opacity-80 hover:opacity-100',
  hidden: 'opacity-0',
}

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
  const { genre, games } = entry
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
          <span className="ml-auto shrink-0 pl-3 text-ink-faint">{gamesOf(games.length)}</span>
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
  places: Places
  /** The width of a cover, with the space around it. */
  cover: number
  /** The scale of the map. */
  scale: number
  /** When it grows as the map opens, from 0 for the first one to 1. */
  enterAt: number
  open: boolean
  /** How much of its colour it has: 0 at rest, 1 for one that shares games
   * with the one pointed at or open, and 2 for that one. */
  tone: 0 | 1 | 2
  /** How it looks behind an open one, for those that share no game with it. */
  behind: Variant<'rest'> | null
  /** Whether the lines of the games go under it. */
  overLines: boolean
  /** Whether there are covers on it, and whether they can be pressed. */
  covers: 'none' | 'seen' | 'pressable'
  /** Whether there can be any yet. */
  withCovers: boolean
  /** The genre that a game has to have for its cover to be there. */
  only: number | null
  /** Whether that is also its main genre, unless the island is open. */
  once: boolean
  /** Whether other islands stand out, or some of its covers do: those of the
   * games with a genre, or that of one game. */
  dimmed: boolean
  genreMarked: number | null
  gameMarked: number | null
  mark: Variant<'mark'>
  /** Whether its covers need more detail. */
  sharp: boolean
}

/** An island of the genre map, with its games on it. */
export const Island = memo(function Island({
  entry,
  genres,
  index,
  onMenu,
  circle,
  size,
  places,
  cover,
  scale,
  enterAt,
  open,
  tone,
  behind,
  overLines,
  covers,
  withCovers,
  only,
  once,
  dimmed,
  genreMarked,
  gameMarked,
  mark,
  sharp,
}: IslandProps) {
  const { genre, games } = entry
  const triggerProps = useIslandMenu(index, onMenu)
  const grown = circle.r / size
  const at = { translate: `${circle.x}px ${circle.y}px` }
  const isHere = ({ genres }: MapGame) => open || !once || genres[0] === index
  const empty = !games.some(isHere)
  // Only where there are rings: for hundreds of covers it takes too long.
  const ring = (genreMarked !== null || gameMarked !== null) && {
    '--tint': genreColor(genres[genreMarked ?? index].genre) ?? 'var(--gl-ink-faint)',
    '--pixel': `${DRAWN / cover / scale}px`,
  }
  const lookOf = (placed: MapGame): Look => {
    if (!isHere(placed) || (only !== null && !placed.genres.includes(only))) return 'none'
    if (genreMarked === null && gameMarked === null) return 'plain'
    if (gameMarked === null ? placed.genres.includes(genreMarked!) : placed.game.id === gameMarked) return mark
    if (mark === 'larger') return 'smaller'
    // The games next to the one pointed at stay, to go from one to another.
    return mark === 'only' && gameMarked === null ? 'none' : 'dimmed'
  }
  return (
    // The island and its covers are apart, for the lines to go between them.
    <li>
      <div inert={behind === 'hidden'} className={`absolute size-0 transition-[translate,scale] ${MOVE} ${behind !== null ? '-z-1' : overLines ? 'z-2' : ''}`} style={{ ...at, scale: grown }}>
        <button
          {...triggerProps}
          type="button"
          data-island={index}
          aria-label={`${genre.name}: ${gamesOf(games.length)}`}
          aria-expanded={open}
          className={[
            `group/island tint-exact absolute flex -translate-1/2 items-center justify-center rounded-full transition-opacity ${MOVE}`,
            'before:absolute before:inset-0 before:rounded-full before:bg-current before:transition-opacity before:duration-200 motion-reduce:before:transition-none',
            'focus-visible:ring-[length:calc(var(--line)*2)] focus-visible:ring-accent/60 focus-visible:outline-none',
            behind === null
              ? empty
                ? `border-(length:--line) border-dashed bg-canvas ${tone === 0 ? 'border-line-strong' : 'border-current'}`
                : 'bg-sunken'
              : BEHIND[behind],
            tone === 2 ? 'before:opacity-25' : tone === 1 ? 'before:opacity-15' : 'before:opacity-0',
            'in-data-entering:genre-map-enter',
          ].join(' ')}
          style={
            {
              '--tint': genreColor(genre) ?? 'var(--gl-ink-faint)',
              width: size * 2,
              height: size * 2,
              '--line': `${1 / grown / scale}px`,
              '--enter': enterAt,
            } as CSSProperties
          }
        >
          {genre.icon && (
            <span
              aria-hidden="true"
              className={`relative flex transition-[opacity,scale,filter] ${MOVE} ${covers === 'none' ? (behind === null ? '' : 'opacity-70 grayscale pointer-fine:group-hover/island:opacity-100 pointer-fine:group-hover/island:grayscale-0') : 'opacity-0'}`}
              style={{ fontSize: iconSize(size), scale: Math.min(iconSize(circle.r), MOST_ICON / scale) / iconSize(size) / grown }}
            >
              <LookupIcon value={genre.icon} color={genreColor(genre)} />
            </span>
          )}
        </button>
      </div>
      {withCovers && (
        <ul
          aria-label={genre.name}
          inert={covers !== 'pressable'}
          className={`absolute z-3 size-0 transition-[translate,scale,opacity,visibility] ${MOVE} ${covers === 'none' ? 'invisible opacity-0' : dimmed ? DIMMED : ''}`}
          style={{ ...at, scale: cover / DRAWN, ...ring }}
        >
          {games.map((placed) => (
            <Mark
              key={placed.game.id}
              placed={placed}
              genres={genres}
              {...(places.get(placed.game.id) ?? MIDDLE)}
              look={lookOf(placed)}
              pressable={open}
              sharp={sharp}
            />
          ))}
        </ul>
      )}
    </li>
  )
})

interface IslandNameProps {
  entry: MapGenre
  index: number
  onMenu: (request: IslandMenuRequest) => void
  /** The middle of the island, and its top. */
  x: number
  y: number
  shown: boolean
  strong: boolean
  /** As for the island. */
  enterAt: number
}

/** The name of an island, which is a part of it for the pointer. */
export const IslandName = memo(function IslandName({ entry, index, onMenu, x, y, shown, strong, enterAt }: IslandNameProps) {
  const triggerProps = useIslandMenu(index, onMenu)
  return (
    <div className={`absolute size-0 transition-[translate,opacity] ${MOVE} ${shown ? '' : 'opacity-0'}`} style={{ translate: `${x}px ${y}px` }}>
      <span
        {...triggerProps}
        data-island-name={index}
        className={`absolute bottom-0 left-0 w-max origin-bottom -translate-x-1/2 scale-(--name-scale) pb-[5px] text-xs leading-none font-medium transition-colors duration-150 before:absolute before:-inset-x-1.5 before:-top-2 before:bottom-0 in-data-entering:genre-map-enter-name ${shown ? 'pointer-events-auto' : ''} ${strong ? 'text-ink' : 'text-ink-muted'}`}
        style={{ '--enter': enterAt } as CSSProperties}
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
const MIDDLE: Point = { x: 0, y: 0 }
const SIDE = DRAWN * 0.92

/** `x` and `y` are measured from the middle of the island. One unit is the
 * width of a cover with the space around it. */
interface MarkProps extends Point {
  placed: MapGame
  genres: MapGenre[]
  look: Look
  pressable: boolean
  sharp: boolean
}

type Look = 'none' | 'plain' | 'dimmed' | 'smaller' | Variant<'mark'>

const LOOKS: Record<Look, string> = {
  none: 'opacity-0',
  plain: '',
  only: '',
  ring: 'z-1',
  larger: 'z-1 scale-[1.16]',
  dimmed: DIMMED,
  smaller: `${DIMMED} scale-75`,
}

/** The cover of a game, which can be pressed only on an open island. */
const Mark = memo(function Mark({ placed, genres, x, y, look, pressable, sharp }: MarkProps) {
  const { game } = placed
  return (
    <li
      className={`absolute transition-[opacity,translate,scale] ${MOVE} hover:z-1 ${LOOKS[look]}`}
      style={{ translate: `${x * DRAWN - SIDE / 2}px ${y * DRAWN - SIDE / 2}px`, width: SIDE, height: SIDE }}
    >
      {pressable && (
        <GameMenuTrigger game={game}>
          {(triggerProps) => (
            <button
              {...triggerProps}
              type="button"
              data-game={game.id}
              aria-label={`${game.title}: ${placed.genres.map((index) => genres[index].genre.name).join(', ')}`}
              data-tooltip={game.title}
              inert={look === 'none'}
              className="peer absolute inset-0 z-1 rounded-full focus-visible:ring-4 focus-visible:ring-accent focus-visible:outline-none"
            />
          )}
        </GameMenuTrigger>
      )}
      <div
        className={`size-full overflow-hidden rounded-full transition-[scale,translate] ${MOVE} pointer-fine:peer-hover:scale-[1.06] in-data-titled:-translate-y-[10%] in-data-titled:scale-[0.78] in-data-titled:peer-hover:scale-[0.82] ${look === 'ring' ? 'genre-map-ring' : ''}`}
      >
        <Face game={game} large={sharp} />
      </div>
      {/* Ready for GenreMap to show them while the map gets larger, without a
          render. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -inset-x-1 bottom-0 hidden animate-appear truncate text-center text-(length:--title) leading-tight font-medium text-ink in-data-titled:block"
      >
        {game.title}
      </span>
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
