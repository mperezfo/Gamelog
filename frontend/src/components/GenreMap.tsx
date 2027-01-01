import {
  memo,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from 'react'

import { TRAVEL_MS, useMapCamera, type Limits, type View } from '../hooks/useMapCamera'
import { usePhone } from '../hooks/usePhone'
import { coverFocalStyle } from '../lib/cover'
import { genreColor } from '../lib/genreIcons'
import { genreMapOf, type GenreMapData, type MapGame } from '../lib/genreMap'
import {
  areaOf,
  around,
  gatherIslands,
  growIsland,
  placeIslands,
  settleCovers,
  widthLike,
  type Circle,
  type Island,
  type Point,
  type Scene,
} from '../lib/genreMapLayout'
import { isPageCovered, isTypingTarget } from '../lib/keyboard'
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
  onOpenGame: (game: Game) => void
  /** The slug of the genre whose island is open, if any. */
  into: string | null
  onEnter: (slug: string) => void
  onLeave: () => void
}

interface Size {
  width: number
  height: number
}

/** The space between islands, and around the map. */
const GAP = 9
const MARGIN = 16

/** The scale from which the islands show their covers, and the greatest. */
const COVERS_FROM = 1.6
const MOST = 5.5
/** How much larger than at first the map is when the small islands show their
 * names. */
const NAMES_FROM = 1.25

const MOVE = 'duration-[450ms] ease-(--ease-move) motion-reduce:transition-none in-data-still:transition-none'

/**
 * The played games as a map: an island for each genre, as large as the genre
 * has games. The islands of genres that have games in common are close to each
 * other, and pointing at one shows the games that have it, on their islands.
 *
 * The map can be dragged and made larger, and then shows the covers of the
 * games on all the islands, each on that of its main genre.
 *
 * Pressing an island opens it: it shows its games, and those that have it as
 * another genre, on theirs. Escape, Back or a press on the sea closes it.
 */
export function GenreMap({ games, into: slug, ...props }: GenreMapProps) {
  const phone = usePhone()
  const ref = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState<Size | null>(null)
  useLayoutEffect(() => {
    const box = ref.current!
    const measure = () => {
      // Nothing before the bar at the top of a phone has told its height.
      if (box.clientHeight === 0) return
      const next = { width: box.clientWidth, height: box.clientHeight }
      setRoom((current) => (current?.width === next.width && current.height === next.height ? current : next))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  const map = useMemo(() => genreMapOf(games), [games])
  const found = map.genres.findIndex((entry) => entry.genre.slug === slug)

  return (
    <div
      ref={ref}
      // Over the page rather than in it on a phone: `main` keeps room at its
      // sides for a scrollbar, which would cut the map off before the edge of
      // the screen.
      className={`absolute inset-x-0 bottom-0 touch-none overflow-clip select-none data-dragged:cursor-grabbing ${phone ? 'top-(--top-bar)' : 'top-0'}`}
    >
      {map.genres.length === 0 ? (
        <Empty centred={phone}>Played games appear here once they have a genre.</Empty>
      ) : (
        room && <Stage {...props} map={map} room={room} phone={phone} boxRef={ref} into={found >= 0 ? found : null} />
      )}
    </div>
  )
}

interface StageProps extends Pick<GenreMapProps, 'onOpenGame' | 'onEnter' | 'onLeave'> {
  map: GenreMapData
  room: Size
  phone: boolean
  boxRef: RefObject<HTMLDivElement | null>
  /** The index of the genre whose island is open. */
  into: number | null
}

function Stage({ map, room, phone, boxRef, onOpenGame, into, onEnter, onLeave }: StageProps) {
  const kind = useVariant('open')
  const allNames = useVariant('names') === 'all'
  const sceneRef = useRef<HTMLDivElement>(null)
  const namesRef = useRef<HTMLDivElement>(null)
  const { genres } = map

  // It stays as it is when the height changes a little: the page makes room
  // for a notice.
  const [shape, setShape] = useState(room)
  if (shape.width !== room.width || Math.abs(shape.height - room.height) > 80) setShape(room)
  const base = useMemo(() => layOut(map, shape, phone), [map, shape, phone])
  const fit = Math.min(room.width / base.width, room.height / base.height, 1.5)
  const start = phone ? Math.max(1, fit) : fit

  // The map, or the island that is open among the others.
  const scene = useMemo(
    () => (into === null ? null : open(kind, { map, base, into, room: shape, phone, scale: start })),
    [kind, map, base, into, shape, phone, start],
  )
  const circles = scene?.circles ?? base.circles

  // The view that was last drawn through a render: at rest, or as the islands
  // start or stop showing something.
  const [seen, setSeen] = useState<View>({ x: 0, y: 0, scale: start })
  const detailOf = (scale: number) =>
    scale >= COVERS_FROM ? 3 : scale >= start * NAMES_FROM ? 2 : scale > start * 0.85 ? 1 : 0
  const detail = detailOf(seen.scale)
  const camera = useMapCamera(boxRef, {
    onDraw: (view) => {
      sceneRef.current!.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`
      namesRef.current!.style.setProperty('--name-scale', `${Math.min(allNames ? 1 : 1.25, 1 / view.scale)}`)
      if (detailOf(view.scale) !== detailOf(seen.scale)) setSeen(view)
    },
    onRest: setSeen,
  })

  const limits = useMemo((): Limits => {
    if (!scene) return { left: 0, top: 0, right: base.width, bottom: base.height, least: fit, most: MOST }
    const { view } = scene
    const least = Math.min(view.scale, (room.width / (scene.right - scene.left)) * 0.95, (room.height / (scene.bottom - scene.top)) * 0.95)
    // And what the view has around them.
    return {
      left: Math.min(scene.left - MARGIN, -view.x / view.scale),
      top: Math.min(scene.top - MARGIN, -view.y / view.scale),
      right: Math.max(scene.right + MARGIN, (room.width - view.x) / view.scale),
      bottom: Math.max(scene.bottom + MARGIN, (room.height - view.y) / view.scale),
      least,
      most: MOST,
    }
  }, [scene, base, room, fit])

  // Where the camera goes as an island opens or closes.
  const last = useRef<{ base: Base; into: number | null } | null>(null)
  const before = useRef<View | null>(null)
  useLayoutEffect(() => {
    const was = last.current
    last.current = { base, into }
    const { go, view } = camera.current!
    if (was?.base !== base) {
      // Another map, whose islands do not come from anywhere.
      before.current = null
      const list = sceneRef.current!
      list.toggleAttribute('data-still', true)
      void list.offsetWidth
      list.toggleAttribute('data-still', false)
      go(scene?.view ?? centredOn({ x: base.width / 2, y: base.height / 2 }, start, room), limits)
    } else if (scene) {
      if (was.into === null) before.current = view()
      go(scene.view, limits, TRAVEL_MS)
    } else if (was.into !== null) {
      const island = base.circles[was.into]
      go(showing(before.current ?? centredOn(island, start, room), island, room), limits, TRAVEL_MS)
    } else go(view(), limits)
  }, [camera, base, scene, into, limits, start, room])

  function leave() {
    if (into === null) return
    const scene = sceneRef.current!
    if (scene.contains(document.activeElement)) {
      scene.querySelector<HTMLElement>(`[data-island="${into}"]`)?.focus({ preventScroll: true })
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

  // By id: the genres of another period are others.
  const [pointed, setPointed] = useState<number | null>(null)
  const pointedAt = pointed === null ? -1 : genres.findIndex(({ genre }) => genre.id === pointed)
  const picked = pointedAt === into ? -1 : pointedAt
  const related = useMemo(() => relatedTo(map, into ?? picked), [map, into, picked])
  const pointing = (id: number) => {
    const release = () => setPointed((current) => (current === id ? null : current))
    return {
      // Not as it enters: an island may come under a pointer that is still.
      onPointerMove: (event: PointerEvent) => {
        if (event.pointerType === 'mouse' && event.buttons === 0) setPointed(id)
      },
      onPointerLeave: release,
      onFocus: (event: FocusEvent<HTMLElement>) => {
        if (!event.target.matches(':focus-visible')) return
        setPointed(id)
        // The keyboard may have gone to one that is off the screen.
        const { left, top, width } = event.target.getBoundingClientRect()
        const box = boxRef.current!.getBoundingClientRect()
        const { view, go } = camera.current!
        const { x, y, scale } = view()
        const at = { x: (left + width / 2 - box.left - x) / scale, y: (top + width / 2 - box.top - y) / scale, r: width / 2 / scale }
        const to = showing(view(), at, room)
        if (to.x !== x || to.y !== y) go(to, limits, TRAVEL_MS)
      },
      onBlur: release,
    }
  }

  // The genre whose games are shown. It stays once nothing is pointed at or
  // open, so that the same covers fade out, and no other ones with them.
  const [lit, setLit] = useState(into)
  const litNow = into ?? (picked >= 0 ? picked : null)
  if (litNow !== null && litNow !== lit) setLit(litNow)

  // After the first render: there are hundreds of covers, which nothing shows
  // yet, and which are then there as soon as something does.
  const withCovers = useDeferredValue(true, into !== null)
  const allCovers = into === null && detail === 3
  const scale = scene?.view.scale ?? seen.scale
  const pressable = phone ? (into === null ? 40 : 26) : 24

  return (
    <div className="absolute inset-0" onClick={leave}>
      <div className={`absolute inset-0 ${phone ? '' : 'genre-map-edges'}`}>
        <div ref={sceneRef} className="absolute top-0 left-0 isolate size-0 origin-top-left">
          <ul aria-label="Genres">
            {genres.map(({ genre, count, games }, index) => {
              const circle = circles[index]
              // It is drawn at the size it has on the map, and then scaled.
              const size = base.circles[index].r
              const grown = circle.r / size
              const inside = into === index
              const gone = scene?.alone === true && !inside && !related.has(index)
              const arrangement = scene?.arrangements.get(index) ?? base.arrangements[index]
              // Across, with the space around it.
              const cover = (circle.r / arrangement.r) * scale
              const shows = ({ genres }: MapGame) => lit !== null && (index === lit || genres.includes(lit))
              const lights = games.some(shows)
              const showsAny = allCovers ? games.length > 0 : litNow !== null && lights
              const inSight = isInSight(circle, seen, room)
              return (
                <li
                  key={genre.id}
                  {...pointing(genre.id)}
                  className={`absolute size-0 transition-[translate,scale,opacity] ${MOVE} ${gone ? 'pointer-events-none opacity-0' : into !== null && !inside && !related.has(index) ? 'opacity-35' : ''}`}
                  style={{ translate: `${circle.x}px ${circle.y}px`, scale: grown }}
                >
                  <button
                    type="button"
                    data-island={index}
                    aria-label={`${genre.name}: ${count === 1 ? '1 game' : `${count} games`}`}
                    aria-expanded={inside}
                    tabIndex={gone ? -1 : 0}
                    onClick={(event) => {
                      event.stopPropagation()
                      onEnter(genre.slug)
                    }}
                    className={islandClass(games.length === 0, index === picked || inside ? 2 : related.has(index) ? 1 : 0)}
                    style={{ ...tintOf(genre), width: size * 2, height: size * 2, '--line': `${1 / grown / scale}px` } as CSSProperties}
                  >
                    {genre.icon && (
                      <span
                        aria-hidden="true"
                        className={`relative flex transition-[opacity,scale] ${MOVE} ${showsAny ? 'opacity-0' : ''}`}
                        style={{ fontSize: iconSize(size), scale: Math.min(iconSize(circle.r), MOST_ICON / scale) / iconSize(size) / grown }}
                      >
                        <LookupIcon value={genre.icon} color={genreColor(genre)} />
                      </span>
                    )}
                  </button>
                  {withCovers && games.length > 0 && (
                    <ul
                      aria-label={genre.name}
                      inert={!showsAny || cover < pressable}
                      className={`absolute size-0 transition-[scale,opacity,visibility] ${MOVE} ${showsAny ? '' : 'invisible opacity-0'}`}
                      style={{ scale: size / arrangement.r / DRAWN }}
                    >
                      {games.map((placed) => (
                        <Mark
                          key={placed.game.id}
                          placed={placed}
                          genres={genres}
                          {...(arrangement.places.get(placed.game.id) ?? base.arrangements[index].places.get(placed.game.id)!)}
                          shown={allCovers || !lights || shows(placed)}
                          dimmed={picked >= 0 && !placed.genres.includes(picked)}
                          large={inSight && cover * window.devicePixelRatio > 200}
                          onOpenGame={onOpenGame}
                        />
                      ))}
                    </ul>
                  )}
                </li>
              )
            })}
          </ul>
          <div ref={namesRef} aria-hidden="true" className="pointer-events-none">
            {genres.map(({ genre, count }, index) => {
              const { x, y, r } = circles[index]
              const strong = index === picked || index === into
              const shown =
                scene !== null
                  ? (index === into && !phone) || related.has(index) || (!scene.alone && allNames && index !== into)
                  : allNames || strong || related.has(index) || detail > 1 || count * (detail === 1 ? 4 : 2.5) >= genres[0].count
              return (
                <div
                  key={genre.id}
                  className={`absolute size-0 transition-[translate,opacity] ${MOVE} ${shown ? '' : 'opacity-0'}`}
                  style={{ translate: `${x}px ${y - r}px` }}
                >
                  {/* A part of its island for a press: where covers fill the
                      island, there is little else to press. */}
                  <span
                    {...pointing(genre.id)}
                    onClick={(event) => {
                      event.stopPropagation()
                      onEnter(genre.slug)
                    }}
                    className={`absolute bottom-0 left-0 w-max origin-bottom -translate-x-1/2 scale-(--name-scale) pb-[5px] text-xs leading-none font-medium transition-colors duration-150 before:absolute before:-inset-x-1.5 before:-top-2 before:bottom-0 ${shown ? 'pointer-events-auto' : ''} ${strong ? 'text-ink' : 'text-ink-muted'}`}
                  >
                    <Emoji value={genre.name} />
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      </div>
      {into !== null && !phone && (
        <div className="pointer-events-none absolute inset-x-0 top-0 mx-auto max-w-5xl px-(--page-pad)">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation()
              leave()
            }}
            className="pointer-events-auto -ml-1.5 flex h-7 animate-appear items-center gap-1 rounded-control bg-canvas/80 px-1.5 text-xs text-ink-faint transition-colors duration-75 hover:bg-hover hover:text-ink"
          >
            <ChevronLeftIcon className="size-3.5" />
            All genres
          </button>
        </div>
      )}
    </div>
  )
}

/** The places of some covers on an island, by the id of their games, and the
 * radius of that island in widths of a cover. */
interface Arrangement {
  places: Map<number, Point>
  r: number
}

interface Base extends Size {
  islands: Island[]
  circles: Circle[]
  arrangements: Arrangement[]
}

/** The places of the islands on the map, and of the games on them. */
function layOut({ genres, ties }: GenreMapData, room: Size, phone: boolean): Base {
  const inner = { width: room.width - MARGIN * 2, height: room.height - MARGIN * 2 }
  const islandsAt = (size: number) =>
    genres.map(({ genre, count }) => ({ r: (14 + Math.sqrt(count) * 5) * size, label: labelWidth(genre) }))
  // On a computer, as large as they can be for the map to fit.
  const size = phone ? 1.25 : largest(1, 1.5, (size) => areaOf(islandsAt(size), GAP) < inner.width * inner.height)
  const islands = islandsAt(size)
  const across = phone ? widthLike(islands, GAP, inner) : Math.sqrt((areaOf(islands, GAP) * inner.width) / inner.height)
  const laid = placeIslands(islands, ties, across, GAP)
  const { left, top, right, bottom } = around(laid.circles, islands)
  const circles = laid.circles.map(({ x, y, r }) => ({ x: x - left + MARGIN, y: y - top + MARGIN, r }))
  return {
    islands,
    circles,
    width: right - left + MARGIN * 2,
    height: bottom - top + MARGIN * 2,
    arrangements: genres.map(({ games }, index) => arrange(games, index, circles)),
  }
}

/** Places games on an island. Those with another genre go on the side of its
 * island. */
function arrange(games: MapGame[], island: number, circles: Circle[]): Arrangement {
  const { x, y } = circles[island]
  const { places, r } = settleCovers(
    games.map(({ game, genres }) => {
      const other = circles[genres.find((genre) => genre !== island) ?? -1]
      return { seed: game.id, toward: other ? Math.atan2(other.y - y, other.x - x) : null }
    }),
  )
  return { places: new Map(games.map(({ game }, index) => [game.id, places[index]])), r: r + 0.22 }
}

/** The largest number in a range for which `fits` is true, or the least. */
function largest(least: number, most: number, fits: (value: number) => boolean): number {
  for (let step = 0; step < 12; step++) {
    const middle = (least + most) / 2
    if (fits(middle)) least = middle
    else most = middle
  }
  return least
}

/** How many games each genre shares with this one. */
function relatedTo({ ties }: GenreMapData, index: number): Map<number, number> {
  return new Map(ties.flatMap(({ a, b, count }) => (a === index ? [[b, count]] : b === index ? [[a, count]] : [])))
}

interface OpenScene extends Scene {
  /** Where it is seen from. */
  view: View
  /** Of the islands whose games are not where they are on the map. */
  arrangements: Map<number, Arrangement>
  /** Whether the genres that share no games with it are hidden. */
  alone: boolean
}

interface OpenOptions {
  map: GenreMapData
  base: Base
  into: number
  room: Size
  phone: boolean
  /** That of the map at first. */
  scale: number
}

/** What an open island looks like. PROTOTYPE: one of the three stays. */
function open(kind: 'gather' | 'camera' | 'grow', options: OpenOptions): OpenScene {
  const { base, into, room, phone, scale } = options
  const { r } = base.arrangements[into]
  const own = base.circles[into]
  const everything = { left: 0, top: 0, right: base.width, bottom: base.height }
  const most = phone ? 60 : 76
  if (kind === 'camera') {
    const size = Math.min(Math.min(room.width, room.height) * (phone ? 0.31 : 0.29), most * r)
    return { circles: base.circles, ...everything, view: centredOn(own, size / own.r, room), arrangements: new Map(), alone: false }
  }
  if (kind === 'grow') {
    const size = Math.min(Math.min(room.width, room.height) * (phone ? 0.33 : 0.25), most * r) / scale
    const grown = growIsland(base.islands, base.circles, into, Math.max(size, own.r), GAP)
    const all = Math.min((room.width - MARGIN) / (grown.right - grown.left), (room.height - MARGIN) / (grown.bottom - grown.top))
    const middle = { x: (grown.left + grown.right) / 2, y: (grown.top + grown.bottom) / 2 }
    const whole = centredOn(middle, phone ? scale : Math.min(scale, all), room)
    return { ...grown, view: showing(whole, grown.circles[into], room), arrangements: new Map(), alone: false }
  }
  return gather(options, most)
}

function gather({ map, base, into, room, phone }: OpenOptions, most: number): OpenScene {
  const related = relatedTo(map, into)
  const inner = { width: room.width - MARGIN * 2, height: room.height - MARGIN * 2 }
  const arrangements = new Map(
    [...related.keys()].map((index) => {
      const shared = map.genres[index].games.filter(({ genres }) => genres.includes(into))
      return [index, arrange(shared, index, base.circles)]
    }),
  )
  // All the covers are as large as they can be for the islands to fit.
  const own = base.arrangements[into]
  const islandsWith = (cover: number) =>
    base.islands.map(({ label }, index) => {
      if (index === into) return { label: phone ? 0 : label, r: Math.max(own.r * cover, phone ? 40 : 52) }
      const shared = arrangements.get(index)
      return { label, r: Math.max((phone ? 15 : 19) + Math.sqrt(related.get(index) ?? 0) * 5, shared?.places.size ? shared.r * cover : 0) }
    })
  const shown = (islands: Island[]) => islands.filter((_, index) => index === into || related.has(index))
  const cover = largest(14, most, (size) => areaOf(shown(islandsWith(size)), GAP) < inner.width * inner.height)
  const scene = gatherIslands(islandsWith(cover), base.circles, into, related, inner, GAP)
  arrangements.set(into, arrange(map.genres[into].games, into, scene.circles))

  const scale = Math.min(1, inner.width / (scene.right - scene.left), inner.height / (scene.bottom - scene.top))
  const middle = { x: (scene.left + scene.right) / 2, y: (scene.top + scene.bottom) / 2 }
  return { ...scene, view: centredOn(middle, scale, room), arrangements, alone: true }
}

const centredOn = ({ x, y }: Point, scale: number, room: Size): View => ({
  x: room.width / 2 - x * scale,
  y: room.height / 2 - y * scale,
  scale,
})

/** The nearest view that has all of an island on screen. */
function showing(view: View, { x, y, r }: Circle, room: Size): View {
  const edge = r * view.scale + 24
  const hold = (at: number, size: number) => (size < edge * 2 ? size / 2 : Math.min(size - edge, Math.max(edge, at)))
  const [left, top] = [view.x + x * view.scale, view.y + y * view.scale]
  return { ...view, x: view.x + hold(left, room.width) - left, y: view.y + hold(top, room.height) - top }
}

function isInSight({ x, y, r }: Circle, view: View, room: Size): boolean {
  const [left, top, size] = [view.x + x * view.scale, view.y + y * view.scale, r * view.scale]
  return left > -size && left < room.width + size && top > -size && top < room.height + size
}

/** The size of the icon on an island, and its greatest on screen, in pixels:
 * beyond that, making the map larger does not make it larger. */
const iconSize = (r: number) => Math.min(8 + r * 0.32, 26)
const MOST_ICON = 36

const context = document.createElement('canvas').getContext('2d')!

/** The width of a genre's name. */
function labelWidth(genre: Lookup): number {
  context.font = '500 12px Figtree, sans-serif'
  return context.measureText(genre.name).width + 2
}

const tintOf = (genre: Lookup) => ({ '--tint': genreColor(genre) ?? 'var(--gl-ink-faint)' }) as CSSProperties

/** `tone` is how much of its colour it has: 0 at rest, 1 for one that shares
 * games with the one pointed at or open, and 2 for that one. */
function islandClass(empty: boolean, tone: 0 | 1 | 2): string {
  return [
    'tint-exact absolute flex -translate-1/2 items-center justify-center rounded-full',
    'before:absolute before:inset-0 before:rounded-full before:bg-current before:transition-opacity before:duration-200 motion-reduce:before:transition-none',
    'focus-visible:ring-[length:calc(var(--line)*2)] focus-visible:ring-accent/60 focus-visible:outline-none',
    empty ? `border-(length:--line) border-dashed ${tone === 0 ? 'border-line-strong' : 'border-current'}` : 'bg-sunken',
    tone === 2 ? 'before:opacity-25' : tone === 1 ? 'before:opacity-15' : 'before:opacity-0',
  ].join(' ')
}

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
  genres: GenreMapData['genres']
  shown: boolean
  dimmed: boolean
  large: boolean
  onOpenGame: (game: Game) => void
}

/** A game: its cover, which opens it. */
const Mark = memo(function Mark({ placed, genres, x, y, shown, dimmed, large, onOpenGame }: MarkProps) {
  const { game } = placed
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
            inert={!shown}
            onClick={(event: MouseEvent) => {
              event.stopPropagation()
              onOpenGame(game)
            }}
            className={`absolute overflow-hidden rounded-full transition-[opacity,scale,translate] ${MOVE} hover:z-1 focus-visible:z-1 focus-visible:ring-4 focus-visible:ring-accent focus-visible:outline-none pointer-fine:hover:scale-[1.06] ${shown ? (dimmed ? 'opacity-15' : '') : 'opacity-0'}`}
            style={{ translate: `${x * DRAWN - SIDE / 2}px ${y * DRAWN - SIDE / 2}px`, width: SIDE, height: SIDE }}
          >
            <Face game={game} large={large} />
          </button>
        )}
      </GameMenuTrigger>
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
