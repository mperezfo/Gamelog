import { memo, useMemo, type CSSProperties } from 'react'

import { useContextMenu, type ContextMenuState } from '../hooks/useContextMenu'
import { coverFocalStyle } from '../lib/cover'
import { genreColor, iconFile } from '../lib/genreIcons'
import type { MapGame, MapGenre } from '../lib/genreMap'
import { DRAWN, iconSize, type Drawn } from '../lib/genreMapDraw'
import type { Circle, Point } from '../lib/genreMapLayout'
import { NAME_MOST, type Places } from '../lib/genreMapScene'
import type { Game } from '../types/game'
import { CoverImage } from './CoverImage'
import { Emoji } from './Emoji'
import { GameMenuTrigger } from './GameContextMenu'
import { LinkMenu } from './LinkMenu'
import { LookupIcon } from './LookupIcon'

const MOVE = 'duration-[450ms] ease-(--ease-move) motion-reduce:transition-none in-data-still:transition-none'

/** Not at once, or a pointer on its way over the map would make it flash. */
const DIMMED = 'opacity-20 delay-100'

/** A request to open the menu of an island. */
export interface IslandMenuRequest extends Pick<ContextMenuState, 'source' | 'point' | 'open'> {
  index: number
  anchor: HTMLElement | null
}

/** The props for an element to open the menu of an island. There is one menu
 * for all the islands (see IslandMenu): one for each would slow the map
 * down. */
function useIslandMenu(index: number, onMenu: (request: IslandMenuRequest) => void, hint = true) {
  const { triggerProps } = useContextMenu<HTMLElement>(undefined, {
    hint,
    controlled: {
      open: false,
      onOpen: (source, point, anchor) => onMenu({ index, source, point, anchor, open: true }),
      onClose: () => {},
    },
  })
  // Not announced as a menu button: a click opens the island, not the menu.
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
  /** Its radius now, and its place and size on the map when no island is open.
   * It is rendered with the latter, and drawIsland moves and scales it. */
  r: number
  home: Drawn
  places: Places
  /** The width of a cover, with the space around it. */
  cover: number
  /** The scale of the map. */
  scale: number
  /** When it grows as the map opens, from 0 for the first one to 1. */
  enterAt: number
  open: boolean
  /** Whether it shows that no game has it as its main genre, which it only does
   * while no island is open. */
  empty: boolean
  /** How much of its colour it has: 2 for the island pointed at or open, 1 for
   * those that share games with it, and 0 for the rest. While a game is
   * pointed at, 2 for its genres and 0 for the rest. */
  tone: 0 | 1 | 2
  /** Whether another island is open, and shares no game with it: it is pale
   * then, unless it is pointed at. */
  behind: boolean
  aimed: boolean
  /** Whether the lines of the games go under it. */
  overLines: boolean
  /** Whether it is open, or was: its covers then move with it, those of the
   * games with another main genre too. */
  moves: boolean
  /** Whether there are covers on it, and whether they can be pressed. */
  covers: 'none' | 'seen' | 'pressable'
  /** Whether its covers can be rendered yet. */
  withCovers: boolean
  /** The genre that a game has to have for its cover to be there. */
  only: number | null
  /** Whether it is dimmed because other islands stand out, and which of its
   * covers stand out: those of the games with a genre, or that of one game. */
  dimmed: boolean
  genreMarked: number | null
  gameMarked: number | null
  /** Whether its covers need more detail. */
  sharp: boolean
}

/** An island of the genre map, with its games on it. */
export const Island = memo(function Island({
  entry,
  genres,
  index,
  onMenu,
  r,
  home,
  places,
  cover,
  scale,
  enterAt,
  open,
  empty,
  tone,
  behind,
  aimed,
  overLines,
  moves,
  covers,
  withCovers,
  only,
  dimmed,
  genreMarked,
  gameMarked,
  sharp,
}: IslandProps) {
  const { genre, games, main } = entry
  const triggerProps = useIslandMenu(index, onMenu)
  const pale = behind && !aimed
  // One pixel on the screen.
  const pixel = home.r / r / scale
  // Only where there are rings: for hundreds of covers it takes too long.
  const ring = (genreMarked !== null || gameMarked !== null) && {
    '--tint': genreColor(genres[genreMarked ?? index].genre) ?? 'var(--gl-ink-faint)',
    '--pixel': `${DRAWN / cover / scale}px`,
  }
  const lookOf = (placed: MapGame): Look => {
    if ((!open && placed.genres[0] !== index) || (only !== null && !placed.genres.includes(only))) return 'none'
    if (genreMarked === null && gameMarked === null) return 'plain'
    return (gameMarked === null ? placed.genres.includes(genreMarked!) : placed.game.id === gameMarked) ? 'marked' : 'dimmed'
  }
  return (
    // The island and its covers are separate elements, for the lines to go
    // between them.
    <li>
      <div className={`absolute size-0 ${behind ? '-z-1' : overLines ? 'z-2' : ''}`}>
        <button
          {...triggerProps}
          type="button"
          data-island={index}
          aria-label={`${genre.name}: ${gamesOf(games.length)}`}
          aria-expanded={open}
          className={[
            'tint-exact absolute flex -translate-1/2 items-center justify-center rounded-full',
            // On a phone it gets its colour at once, as feedback for a tap.
            'before:absolute before:inset-0 before:rounded-full before:bg-current pointer-fine:before:transition-opacity before:duration-200 motion-reduce:before:transition-none',
            'focus-visible:ring-[length:calc(var(--island-pixel)*2)] focus-visible:ring-accent/60 focus-visible:outline-none',
            empty ? 'bg-canvas' : 'bg-sunken',
            pale ? 'opacity-60' : '',
            tone === 2 ? 'before:opacity-25' : tone === 1 ? 'before:opacity-15' : 'before:opacity-0',
            'in-data-entering:genre-map-enter',
          ].join(' ')}
          style={
            {
              '--tint': genreColor(genre) ?? 'var(--gl-ink-faint)',
              width: home.r * 2,
              height: home.r * 2,
              '--island-pixel': `${pixel}px`,
              '--enter': enterAt,
            } as CSSProperties
          }
        >
          {empty && (
            // Not a border, which is at least a pixel wide before the map makes
            // it larger.
            <svg aria-hidden="true" className={`absolute inset-0 size-full ${tone === 0 ? 'text-line-strong' : ''}`} fill="none" stroke="currentColor">
              <circle cx={home.r} cy={home.r} r={home.r - pixel / 2} strokeWidth={pixel} strokeDasharray={pixel * 3} />
            </svg>
          )}
          {genre.icon && (
            <span
              aria-hidden="true"
              data-icon
              className={`relative flex duration-200 pointer-fine:transition-opacity motion-reduce:transition-none ${covers === 'none' || empty ? '' : 'opacity-0'}`}
              style={{ fontSize: iconSize(home.r) }}
            >
              {/* At once: of all that changes as an island opens, this is what
                  a phone takes longest to fade. */}
              <span className={`flex ${pale ? 'text-ink-faint opacity-70' : ''} ${pale && !iconFile(genre.icon) ? 'grayscale' : ''}`}>
                <LookupIcon value={genre.icon} color={pale ? null : genreColor(genre)} />
              </span>
            </span>
          )}
        </button>
      </div>
      {withCovers && (
        <ul
          aria-label={genre.name}
          aria-hidden={covers !== 'pressable'}
          // The browser skips hidden covers altogether, and nothing that they
          // inherit changes as they come and go: otherwise all of them would be
          // styled again.
          className={`pointer-events-none absolute z-3 size-0 transition-discrete transition-[opacity,content-visibility] duration-200 motion-reduce:transition-none in-data-still:transition-none ${covers === 'none' ? 'opacity-0 [content-visibility:hidden]' : dimmed ? DIMMED : ''}`}
          style={{ translate: `${home.x}px ${home.y}px`, scale: home.cover / DRAWN, ...ring }}
        >
          {(moves ? games : main).map((placed) => (
            <Mark
              key={placed.game.id}
              placed={placed}
              genres={genres}
              {...(places.get(placed.game.id) ?? MIDDLE)}
              look={lookOf(placed)}
              pressable={covers === 'pressable'}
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
  shown: boolean
  /** Whether it is hidden at once rather than little by little. */
  goes?: boolean
  strong: boolean
  scale: number
  /** Where its island is, for a name that does not move: drawName moves the
   * others. */
  at?: Circle
  /** The same as `enterAt` of the island. */
  enterAt?: number
}

/** The name of an island, which is a part of it for the pointer. */
export const IslandName = memo(function IslandName({ entry, index, onMenu, shown, goes = false, strong, scale, at, enterAt = 0 }: IslandNameProps) {
  // Without the hint of a long press, which would scale it: it has a scale of
  // its own.
  const triggerProps = useIslandMenu(index, onMenu, false)
  return (
    <div className={`absolute size-0 ${at ? 'animate-appear' : goes ? '' : `transition-opacity ${MOVE}`} ${shown ? '' : 'opacity-0'}`} style={at && { translate: `${at.x}px ${at.y - at.r}px` }}>
      <span
        {...triggerProps}
        data-island-name={index}
        className={`absolute bottom-0 left-0 w-max origin-bottom -translate-x-1/2 pb-[5px] text-xs leading-none font-medium transition-colors duration-150 before:absolute before:-inset-x-1.5 before:-top-2 before:bottom-0 in-data-entering:genre-map-enter-name ${shown ? 'pointer-events-auto' : ''} ${strong ? 'text-ink' : 'text-ink-muted'}`}
        style={{ '--enter': enterAt, scale } as CSSProperties}
      >
        <span className="block overflow-x-clip text-ellipsis whitespace-nowrap" style={{ maxWidth: NAME_MOST }}>
          <Emoji value={entry.genre.name} />
        </span>
      </span>
    </div>
  )
})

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

type Look = 'none' | 'plain' | 'marked' | 'dimmed'

const LOOKS: Record<Look, string> = { none: 'opacity-0', plain: '', marked: 'z-1', dimmed: DIMMED }

/** The cover of a game, which can be pressed only on an open island. */
const Mark = memo(function Mark({ placed, genres, x, y, look, pressable, sharp }: MarkProps) {
  const { game } = placed
  return (
    <li
      className={`absolute transition-[opacity,translate] ${MOVE} hover:z-1 ${LOOKS[look]}`}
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
              className="peer pointer-events-auto absolute inset-0 z-1 rounded-full focus-visible:ring-4 focus-visible:ring-accent focus-visible:outline-none"
            />
          )}
        </GameMenuTrigger>
      )}
      <div
        className={`size-full rounded-full transition-[scale,translate] ${MOVE} pointer-fine:peer-hover:scale-[1.06] in-data-titled:-translate-y-[10%] in-data-titled:scale-[0.78] in-data-titled:peer-hover:scale-[0.82] ${look === 'marked' ? 'genre-map-ring' : ''}`}
      >
        <Face game={game} large={sharp} />
      </div>
      {/* The title is already there, hidden, for GenreMap to show it while the
          map gets larger, without a render. */}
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
      // Too small for it, and there are hundreds.
      overlay={false}
      className="size-full rounded-full bg-well"
      style={coverFocalStyle(game)}
      iconClassName="size-1/2"
    />
  )
})
