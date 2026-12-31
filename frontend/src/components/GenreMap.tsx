import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react'

import { usePhone } from '../hooks/usePhone'
import { useHighlightPreview } from '../hooks/useHighlightPreview'
import { coverFocalStyle } from '../lib/cover'
import { genreColor } from '../lib/genreIcons'
import { genreMapOf, type GenreMapData, type MapGame } from '../lib/genreMap'
import { LABEL_GAP, LABEL_HEIGHT, placeGames, placeIslands, radiusFor, type Circle, type Point } from '../lib/genreMapLayout'
import { isPageCovered, isTypingTarget } from '../lib/keyboard'
import type { Highlight, SetPreview, Share } from '../lib/stats'
import { useVariant } from '../prototype/variants'
import type { Game } from '../types/game'
import type { Lookup } from '../types/lookup'
import { CoverImage } from './CoverImage'
import { Emoji } from './Emoji'
import { Empty } from './Empty'
import { GameMenuTrigger } from './GameContextMenu'
import { ChevronLeftIcon } from './icons'
import { LookupIcon } from './LookupIcon'

interface GenreMapProps {
  games: Game[]
  /** The breakdown's rows for the genres, used to highlight a genre across
   * the whole page. */
  rows: Share[]
  /** The current highlight in Stats, wherever it was set. The map shows it
   * too. */
  active: Highlight | null
  onPreview: SetPreview
  onPin: (highlight: Highlight) => void
  onOpenGame: (game: Game) => void
  /** The slug of the genre whose island is open, if any. */
  into: string | null
  onEnter: (slug: string) => void
  onLeave: () => void
}

/** The width of a cover in pixels, including the space around it. */
const COVER = 27
const COVER_ON_PHONE = 19

/** The space between islands. */
const GAP = 9
const GAP_ON_PHONE = 5

/** The minimum height of the map, so that the covers have room to grow in a
 * year with few games. */
const MIN_HEIGHT = 280

/** The maximum scale of an island when it is opened. */
const MAX_SCALE = 4.5

const MOVE = 'duration-[400ms] ease-(--ease-move) motion-reduce:transition-none'

/**
 * The played games as a map: an island for each genre, with the covers of
 * the games that have it as their main genre. The ring round a cover shows
 * the game's second genre, and the islands of genres that have games in
 * common are close to each other.
 *
 * Pointing at an island highlights its genre across the whole page, as
 * pointing at a row of the breakdown does. On the map, it also highlights
 * the games on other islands that have that genre. Pressing an island opens
 * it: it is enlarged until its covers are large enough to look at, and to
 * press on a phone. Escape, Back or a press outside the island closes it.
 */
export function GenreMap(props: GenreMapProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const box = ref.current
    if (!box) return
    // Rounded down to a multiple of 8, so that the layout is not recalculated
    // for every pixel while the window is being resized.
    const measure = () => setWidth(Math.floor(box.clientWidth / 8) * 8)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  const map = useMemo(() => genreMapOf(props.games), [props.games])

  if (map.genres.length === 0) return <Empty>Played games appear here once they have a genre.</Empty>
  return <div ref={ref}>{width > 0 && <Stage {...props} map={map} width={width} />}</div>
}

function Stage({ map, width, rows, active, onPreview, onPin, onOpenGame, into: slug, onEnter, onLeave }: GenreMapProps & { map: GenreMapData; width: number }) {
  const phone = usePhone()
  const plain = useVariant('phone') === 'plain' && phone
  const emptyOnMap = useVariant('empty') === 'map'
  const labels = useVariant('labels')
  const stageRef = useRef<HTMLDivElement>(null)
  const { genres } = map

  const { circles, height } = useMemo(() => layOut(map, width, { phone, plain, emptyOnMap }), [map, width, phone, plain, emptyOnMap])
  const spots = useMemo(
    () => genres.map(({ games }, index) => (circles[index] ? placeGames(games, index, circles) : [])),
    [genres, circles],
  )

  const found = genres.findIndex(({ genre, games }) => genre.slug === slug && games.length > 0)
  const into = found >= 0 ? found : null
  // The last island that was open keeps its covers while it shrinks back to its
  // size on the map.
  const [visited, setVisited] = useState(into)
  if (into !== null && into !== visited) setVisited(into)

  // The part of the map that is on screen. An open island is enlarged to fit in
  // it.
  const [seen, setSeen] = useState({ top: 0, height })
  useLayoutEffect(() => {
    if (into !== null && stageRef.current) setSeen(bringIntoView(stageRef.current))
  }, [into, width, height])
  const zoom = zoomTo(into === null ? undefined : circles[into], width, seen)

  function leave() {
    if (into === null) return
    if (stageRef.current?.contains(document.activeElement)) {
      stageRef.current.querySelector<HTMLElement>(`[data-island="${into}"]`)?.focus({ preventScroll: true })
    }
    onLeave()
  }
  const leaveRef = useRef(leave)
  useEffect(() => {
    leaveRef.current = leave
  })
  useEffect(() => {
    if (into === null) return
    // Listens in the capture phase, to run before a menu or dialog over the
    // page closes with the same key press. At that point the page still counts
    // as covered, so the island stays open.
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || isPageCovered() || isTypingTarget(document.activeElement)) return
      event.preventDefault()
      leaveRef.current()
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [into])

  const rowOf = useMemo(() => new Map(rows.map((row) => [row.lookup?.id, row])), [rows])
  const preview = useHighlightPreview(onPreview)
  const pointing = (index: number) => {
    const row = rowOf.get(genres[index].genre.id)
    if (!row) return {}
    return {
      ...preview.item(row),
      // Unlike the rows of a list, islands have empty space between them, so
      // the preview has to be cleared when the pointer leaves one.
      onPointerLeave: () => onPreview((current) => (current?.key === row.key ? null : current)),
    }
  }

  const picked = active ? genres.findIndex(({ genre }) => rowOf.get(genre.id)?.key === active.key) : -1
  const joined = map.ties.filter(({ a, b }) => a === picked || b === picked)
  const near = new Set([picked, ...joined.flatMap(({ a, b }) => [a, b])])
  const dimmed = (index: number) =>
    into !== null
      ? index !== into
      : picked >= 0
        ? !near.has(index)
        : plain && Boolean(active) && !genres[index].games.some(({ game }) => active!.test(game))

  const empty = genres.map((_, index) => index).filter((index) => genres[index].games.length === 0)

  return (
    <div className="flex flex-col gap-3">
      <div
        ref={stageRef}
        className="relative self-center"
        style={{ margin: -EDGE }}
        onClick={leave}
      >
        <div
          // While an island is open, the ones around it fade out at the edges
          // of the map.
          className={`box-content overflow-clip ${into === null ? '' : 'mask-x-from-[calc(100%-1.5rem)] mask-y-from-[calc(100%-1rem)]'}`}
          style={{ width, height, padding: EDGE }}
        >
          <div
            className={`relative isolate size-full origin-top-left transition-transform ${MOVE}`}
            style={{ transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`, '--ring': `${2 / zoom.scale}px` } as CSSProperties}
          >
            <svg width={width} height={height} aria-hidden="true" className="pointer-events-none absolute inset-0 z-1 overflow-visible text-ink-faint">
              {into === null &&
                joined.map(({ a, b, count }) => <Join key={`${a}:${b}`} from={circles[a]} to={circles[b]} count={count} />)}
            </svg>
            <ul aria-label="Genres">
              {genres.map(({ genre, count, games }, index) => {
                const circle = circles[index]
                if (!circle) return null
                const inside = into === index
                const islandProps = {
                  circle,
                  genre,
                  empty: games.length === 0,
                  lit: index === picked,
                  dimmed: dimmed(index),
                }
                return (
                  <li key={genre.id} {...pointing(index)}>
                    <button
                      type="button"
                      data-island={index}
                      aria-label={`${genre.name}: ${count === 1 ? '1 game' : `${count} games`}`}
                      aria-expanded={games.length > 0 ? inside : undefined}
                      aria-pressed={games.length === 0 ? picked === index : undefined}
                      data-tooltip={games.length === 0 ? 'Not the main genre of any game' : undefined}
                      tabIndex={into === null || inside ? 0 : -1}
                      onClick={(event) => {
                        if (into !== null && !inside) return
                        event.stopPropagation()
                        if (games.length > 0) onEnter(genre.slug)
                        else onPin(rowOf.get(genre.id)!)
                      }}
                      className={islandClass(islandProps)}
                      style={islandStyle(islandProps)}
                    >
                      {plain && <PlainFace genre={genre} count={labels === 'name' ? null : count} hidden={into !== null} r={circle.r} />}
                    </button>
                    {(!plain || inside || visited === index) && (
                      <ul
                        aria-label={genre.name}
                        inert={into !== null && !inside}
                        className={`absolute z-2 size-0 ${
                          plain ? `transition-opacity duration-200 motion-reduce:transition-none ${inside ? 'animate-appear' : 'opacity-0'}` : ''
                        }`}
                        style={{ left: circle.x, top: circle.y, transform: `scale(${circle.r / radiusFor(games.length) / DRAWN})` }}
                      >
                        {games.map((placed, spot) => (
                          <Mark
                            key={placed.game.id}
                            placed={placed}
                            genres={map.genres}
                            x={spots[index][spot].x}
                            y={spots[index][spot].y}
                            dimmed={Boolean(active && !inside && !active.test(placed.game)) || (into !== null && !inside)}
                            inside={inside}
                            onOpenGame={onOpenGame}
                          />
                        ))}
                      </ul>
                    )}
                    <Name
                      genre={genre}
                      count={labels === 'name' || plain ? null : count}
                      icon={!plain}
                      circle={circle}
                      scale={zoom.scale}
                      dimmed={dimmed(index)}
                      hidden={into !== null && !inside}
                    />
                  </li>
                )
              })}
            </ul>
          </div>
        </div>
        {into !== null && (
          <p
            className="pointer-events-none absolute inset-x-2 animate-appear text-center text-xs text-balance text-ink-muted"
            style={{ top: zoom.bottom + EDGE + 6 }}
          >
            {about(map, into)}
          </p>
        )}
        {into !== null && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation()
              leave()
            }}
            className="absolute left-2 flex h-7 animate-appear items-center gap-1 rounded-control border border-line bg-surface pr-2 pl-1 text-xs font-medium text-ink shadow-popover before:absolute before:-inset-2 hover:bg-hover"
            style={{ top: seen.top + EDGE * 2 }}
          >
            <ChevronLeftIcon className="size-3.5" />
            All genres
          </button>
        )}
      </div>

      {!emptyOnMap && empty.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-1 gap-y-1 text-xs text-ink-faint">
          <span className="mr-1">Never the main genre:</span>
          {empty.map((index) => (
            <button
              key={genres[index].genre.id}
              type="button"
              aria-pressed={picked === index}
              onClick={() => onPin(rowOf.get(genres[index].genre.id)!)}
              {...pointing(index)}
              className={`flex h-7 items-center gap-1 rounded-control px-1.5 text-ink-muted transition-colors duration-75 hover:bg-hover hover:text-ink ${picked === index ? 'bg-hover text-ink' : ''}`}
            >
              <Label genre={genres[index].genre} count={labels === 'name' ? null : genres[index].count} />
            </button>
          ))}
        </div>
      )}

      <p className="text-xs text-ink-faint">{legend(map, labels === 'sentence')}</p>
    </div>
  )
}

/** How to read the map. */
function legend({ genres, ties }: GenreMapData, together: boolean): string {
  const text = 'Each game is on the island of its main genre. The ring around its cover shows its second genre.'
  const [first] = ties
  if (!together || !first || first.count < 2) return text
  return `${text} ${genres[first.a].genre.name} and ${genres[first.b].genre.name} appear together most often: ${first.count} games have both.`
}

/** How many games are on the open island, and how many more games with its
 * genre are on other islands. */
function about({ genres }: GenreMapData, index: number): string {
  const { genre, games, count } = genres[index]
  const text = `${games.length === 1 ? '1 game has' : `${games.length} games have`} ${genre.name} as ${games.length === 1 ? 'its' : 'their'} main genre.`
  const others = count - games.length
  if (others === 0) return text
  return `${text} ${
    others === 1
      ? '1 more also has it, but is on the island of its own main genre.'
      : `${others} more also have it, but are on the islands of their own main genres.`
  }`
}

/** The places of the islands, and nothing for a genre with no island. */
function layOut(
  { genres, ties }: GenreMapData,
  width: number,
  { phone, plain, emptyOnMap }: { phone: boolean; plain: boolean; emptyOnMap: boolean },
): { circles: (Circle | undefined)[]; height: number } {
  const shown = genres.map((_, index) => index).filter((index) => emptyOnMap || genres[index].games.length > 0)
  const place = new Map(shown.map((index, at) => [index, at]))
  const unit = phone ? COVER_ON_PHONE : COVER
  const islands = shown.map((index) => {
    const { genre, count, games } = genres[index]
    return {
      r: plain ? 14 + Math.sqrt(count) * 5 : radiusFor(games.length) * unit,
      label: labelWidth(genre, count, !plain),
    }
  })
  const laid = placeIslands(
    islands,
    ties.flatMap(({ a, b, count }) => (place.has(a) && place.has(b) ? [{ a: place.get(a)!, b: place.get(b)!, count }] : [])),
    width,
    phone ? GAP_ON_PHONE : GAP,
  )
  const height = Math.max(laid.height, MIN_HEIGHT)
  const down = (height - laid.height) / 2
  return {
    circles: genres.map((_, index) => {
      const at = place.get(index)
      return at === undefined ? undefined : { ...laid.circles[at], y: laid.circles[at].y + down }
    }),
    height,
  }
}

const context = document.createElement('canvas').getContext('2d')!

/** The width of a genre's label: its name, plus its icon and its number of
 * games if they are shown next to it. */
function labelWidth(genre: Lookup, count: number, whole: boolean): number {
  context.font = '500 11px Figtree, sans-serif'
  return context.measureText(whole ? `${genre.name} ${count}` : genre.name).width + (whole && genre.icon ? 18 : 2)
}

/** The padding of the map, so that a cover at the edge of the map is not cut
 * off when it grows. */
const EDGE = 8

/** The minimum height of the part of the map that is on screen while an
 * island is open. If less than this is visible, the page scrolls. */
const MIN_SEEN = 280

/** The part of the map that is on screen, measured from the top of the map.
 * If only a little of it is visible, the page scrolls to show more. */
function bringIntoView(stage: HTMLElement): { top: number; height: number } {
  const scroller = stage.closest('main')!
  const page = scroller.getBoundingClientRect()
  const box = stage.getBoundingClientRect()
  const [top, height] = [box.top + EDGE, box.height - EDGE * 2]
  const from = page.top + (parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0) - top
  const to = page.bottom - top
  const seen = { top: Math.max(from, 0), bottom: Math.min(to, height) }
  if (seen.bottom - seen.top >= Math.min(MIN_SEEN, height)) return { top: seen.top, height: seen.bottom - seen.top }

  const part = Math.min(MIN_SEEN, height)
  const start = Math.min(Math.max(from, 0), height - part)
  const by = start < from ? start - from : start + part + EDGE - to
  scroller.scrollBy({ top: by, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  return { top: start, height: part }
}

/** The height reserved for the text under an open island. */
const ABOUT_HEIGHT = 32

/** The scale and translation that make an island as large as possible, up to
 * MAX_SCALE, within the part of the map that is on screen. */
function zoomTo(island: Circle | undefined, width: number, seen: { top: number; height: number }) {
  if (!island) return { scale: 1, x: 0, y: 0, bottom: 0 }
  // With a margin around it.
  const room = island.r * 2 + 14
  const scale = Math.max(1, Math.min(MAX_SCALE, width / room, (seen.height - LABEL_HEIGHT - ABOUT_HEIGHT) / room))
  const middle = seen.top + (seen.height + LABEL_HEIGHT - ABOUT_HEIGHT) / 2
  return { scale, x: width / 2 - island.x * scale, y: middle - island.y * scale, bottom: middle + island.r * scale }
}

const tintOf = (genre: Lookup) => ({ '--tint': genreColor(genre) ?? 'var(--gl-ink-faint)' }) as CSSProperties

interface IslandLook {
  circle: Circle
  genre: Lookup
  empty: boolean
  lit: boolean
  dimmed: boolean
}

function islandClass({ empty, lit, dimmed }: IslandLook): string {
  return [
    'tint-exact absolute flex items-center justify-center rounded-full transition-[opacity,background-color] duration-150 ease-out',
    'before:absolute before:inset-0 before:rounded-full before:bg-current',
    'focus-visible:ring-(length:--ring) focus-visible:ring-accent/60 focus-visible:outline-none',
    empty ? 'border border-dashed border-current before:opacity-5' : lit ? 'before:opacity-25' : 'before:opacity-15',
    dimmed ? 'opacity-35' : '',
  ].join(' ')
}

function islandStyle({ circle, genre }: IslandLook): CSSProperties {
  return { ...tintOf(genre), left: circle.x - circle.r, top: circle.y - circle.r, width: circle.r * 2, height: circle.r * 2 }
}

/** What an island shows when its covers are not drawn on the map: the genre's
 * icon and its number of games. */
function PlainFace({ genre, count, hidden, r }: { genre: Lookup; count: number | null; hidden: boolean; r: number }) {
  return (
    <span
      aria-hidden="true"
      className={`relative flex flex-col items-center leading-none transition-opacity duration-150 ${hidden ? 'opacity-0' : ''}`}
      style={{ fontSize: Math.min(6 + r * 0.3, 20) }}
    >
      {genre.icon && <LookupIcon value={genre.icon} color={genreColor(genre)} />}
      {count !== null && <span className="mt-px text-[10px] font-medium text-ink">{count}</span>}
    </span>
  )
}

/** The line between two islands that share games: the more they share, the
 * thicker. */
function Join({ from, to, count }: { from?: Circle; to?: Circle; count: number }) {
  if (!from || !to) return null
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  const distance = Math.hypot(dx, dy) || 1
  const at = (share: number) => ({ x: from.x + dx * share, y: from.y + dy * share })
  const [start, end] = [at(from.r / distance), at(1 - to.r / distance)]
  return (
    <line
      x1={start.x}
      y1={start.y}
      x2={end.x}
      y2={end.y}
      stroke="currentColor"
      strokeWidth={1 + count * 0.6}
      strokeLinecap="round"
      className="animate-appear opacity-55"
    />
  )
}

/** The size that covers are drawn at, in pixels and with the space around
 * them, before a transform scales them down to fit their island. If they
 * were drawn at the size they have on the map, the browser would round each
 * side to a whole pixel, and they would not look round when the island is
 * enlarged. */
const DRAWN = 100
const SIDE = DRAWN * 0.9
/** What a ring takes from each side of a cover, with the gap between the
 * two. */
const RING = SIDE * 0.09

/** `x` and `y` are measured from the middle of the island. One unit is the
 * width of a cover with the space around it. */
interface MarkProps extends Point {
  placed: MapGame
  genres: GenreMapData['genres']
  dimmed: boolean
  /** Whether the game is on the open island. */
  inside: boolean
  onOpenGame: (game: Game) => void
}

/** A game: its cover, with a ring in the colour of its second genre. */
const Mark = memo(function Mark({ placed, genres, x, y, dimmed, inside, onOpenGame }: MarkProps) {
  const { game } = placed
  const second = placed.genres[1] === undefined ? undefined : genres[placed.genres[1]].genre
  const label = `${game.title}: ${placed.genres.map((index) => genres[index].genre.name).join(', ')}`
  return (
    <li>
      <GameMenuTrigger game={game}>
        {(triggerProps) => (
          <button
            {...triggerProps}
            type="button"
            aria-label={label}
            data-tooltip={label}
            tabIndex={inside ? 0 : -1}
            onClick={(event: MouseEvent) => {
              event.stopPropagation()
              onOpenGame(game)
            }}
            className={[
              'absolute rounded-full transition-[opacity,scale] duration-150 ease-out hover:z-1 pointer-fine:hover:scale-[1.2] motion-reduce:transition-none',
              'focus-visible:z-1 focus-visible:ring-4 focus-visible:ring-accent focus-visible:outline-none',
              // Covers are too small to tap until their island is open. Until
              // then, a tap goes through them to the island and opens it.
              inside ? '' : 'pointer-coarse:pointer-events-none',
              dimmed ? 'opacity-15' : '',
            ].join(' ')}
            style={{ left: x * DRAWN - SIDE / 2, top: y * DRAWN - SIDE / 2, width: SIDE, height: SIDE }}
          >
            <span
              className="tint-exact absolute overflow-hidden rounded-full"
              style={
                second
                  ? {
                      ...tintOf(second),
                      inset: RING,
                      boxShadow: `0 0 0 ${RING * 0.4}px var(--gl-canvas), 0 0 0 ${RING}px currentColor`,
                    }
                  : { inset: 0 }
              }
            >
              <Face game={game} large={inside} />
            </span>
          </button>
        )}
      </GameMenuTrigger>
    </li>
  )
})

/** A separate component, so that dimming a few hundred games does not
 * re-render their covers. */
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

/** A genre's name above its island, at the same size however large the island
 * is. */
function Name({
  genre,
  count,
  icon,
  circle,
  scale,
  dimmed,
  hidden,
}: {
  genre: Lookup
  count: number | null
  icon: boolean
  circle: Circle
  scale: number
  dimmed: boolean
  hidden: boolean
}) {
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute z-3 flex w-max origin-bottom items-center gap-1 text-[11px] leading-none font-medium text-ink transition-[opacity,transform] ${MOVE} ${hidden ? 'opacity-0' : dimmed ? 'opacity-25' : ''}`}
      style={{
        left: circle.x,
        top: circle.y - circle.r - LABEL_GAP - LABEL_HEIGHT,
        height: LABEL_HEIGHT,
        transform: `translateX(-50%) scale(${1 / scale})`,
      }}
    >
      <Label genre={genre} count={count} icon={icon} />
    </span>
  )
}

function Label({ genre, count, icon = true }: { genre: Lookup; count: number | null; icon?: boolean }) {
  return (
    <>
      {icon && genre.icon && (
        <span className="flex text-xs" aria-hidden="true">
          <LookupIcon value={genre.icon} color={genreColor(genre)} />
        </span>
      )}
      <Emoji value={genre.name} />
      {count !== null && <span className="text-ink-faint">{count}</span>}
    </>
  )
}
