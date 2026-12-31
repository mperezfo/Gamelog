import {
  memo,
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

import { useDragScroll } from '../hooks/useDragScroll'
import { usePhone } from '../hooks/usePhone'
import { coverFocalStyle } from '../lib/cover'
import { genreColor } from '../lib/genreIcons'
import { genreMapOf, type GenreMapData, type MapGame } from '../lib/genreMap'
import { LABEL_GAP, LABEL_HEIGHT, packCovers, placeIslands, radiusFor, widthLike, type Circle, type Point } from '../lib/genreMapLayout'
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

/** The width of a cover in pixels, including the space around it, where the
 * map shows them all. */
const COVER = 27

/** The space between islands, and around the map. */
const GAP = 9
const MARGIN = 8
const MARGIN_ON_PHONE = 16

/** The maximum scale of an island when it is opened. */
const MAX_SCALE = 4.5

const MOVE = 'duration-[400ms] ease-(--ease-move) motion-reduce:transition-none'

/**
 * The played games as a map: an island for each genre, as large as the genre
 * has games. The islands of genres that have games in common are close to each
 * other, and pointing at one gives them their colour.
 *
 * Pressing an island opens it: it is enlarged, and shows the covers of the
 * games that have it as their main genre. Escape, Back or a press outside the
 * island closes it.
 *
 * On a phone the map fills the page and is larger than the screen: it scrolls
 * in both directions, and the page does not.
 */
export function GenreMap({ games, into: slug, ...props }: GenreMapProps) {
  const phone = usePhone()
  const ref = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState<Size | null>(null)
  useLayoutEffect(() => {
    const box = ref.current!
    const measure = () => {
      // Rounded down to a multiple of 8, so that the layout is not
      // recalculated for every pixel while the window is being resized.
      // Nor before the bar at the top of a phone has told its height.
      if (phone && box.clientHeight === 0) return
      const next = phone
        ? { width: box.clientWidth, height: box.clientHeight }
        : { width: Math.floor(box.clientWidth / 8) * 8, height: 0 }
      setRoom((current) => (current?.width === next.width && current.height === next.height ? current : next))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [phone])
  const map = useMemo(() => genreMapOf(games), [games])
  const found = map.genres.findIndex((entry) => entry.genre.slug === slug && entry.games.length > 0)
  const into = found >= 0 ? found : null
  useDragScroll(ref, phone && into === null)

  return (
    <div
      ref={ref}
      // Over the page rather than in it: `main` keeps room at its sides for a
      // scrollbar, which would cut the map off before the edge of the screen.
      className={
        phone
          ? `absolute inset-x-0 top-(--top-bar) bottom-0 touch-pinch-zoom [scrollbar-width:none] overscroll-contain [&::-webkit-scrollbar]:hidden ${into === null ? 'overflow-auto' : 'overflow-hidden'}`
          : ''
      }
    >
      {map.genres.length === 0 ? (
        <Empty centred={phone}>Played games appear here once they have a genre.</Empty>
      ) : (
        room && <Stage {...props} map={map} room={room} phone={phone} scrollerRef={ref} into={into} />
      )}
    </div>
  )
}

interface StageProps extends Pick<GenreMapProps, 'onOpenGame' | 'onEnter' | 'onLeave'> {
  map: GenreMapData
  room: Size
  phone: boolean
  scrollerRef: RefObject<HTMLDivElement | null>
  /** The index of the genre whose island is open. */
  into: number | null
}

function Stage({ map, room, phone, scrollerRef, onOpenGame, into, onEnter, onLeave }: StageProps) {
  const islands = useVariant('islands')
  const plain = phone || islands !== 'covers'
  const grey = useVariant('colour') === 'grey'
  const allNames = useVariant('names') === 'all'
  const stageRef = useRef<HTMLDivElement>(null)
  const { genres } = map

  // It stays as it is when only the height changes: the bar at the top of a
  // phone grows with a notice in it.
  const [shape, setShape] = useState(room)
  if (shape.width !== room.width) setShape(room)
  const { circles, width, height } = useMemo(() => layOut(map, shape, { phone, plain }), [map, shape, phone, plain])

  // A phone starts in the middle of the map, or at the island that is open.
  const middle = into === null ? { x: width / 2, y: height / 2 } : circles[into]
  const middleRef = useRef(middle)
  useLayoutEffect(() => {
    middleRef.current = middle
  })
  useLayoutEffect(() => {
    const scroller = scrollerRef.current!
    const { x, y } = middleRef.current
    if (phone) scroller.scrollTo(x - scroller.clientWidth / 2, y - scroller.clientHeight / 2)
  }, [phone, scrollerRef, width, height])

  // The last island that was open keeps its covers while it shrinks back to its
  // size on the map.
  const [visited, setVisited] = useState(into)
  if (into !== null && into !== visited) setVisited(into)

  // The part of the map that is on screen. An open island is enlarged to fit in
  // it.
  const [seen, setSeen] = useState({ x: 0, y: 0, width, height })
  useLayoutEffect(() => {
    if (into === null) return
    const scroller = scrollerRef.current!
    setSeen(phone ? { x: scroller.scrollLeft, y: scroller.scrollTop, ...room } : { x: 0, width, ...bringIntoView(stageRef.current!) })
  }, [into, phone, scrollerRef, room, width, height])
  // Its name goes above it, or in the bar at the top of a phone.
  const zoom = zoomTo(into === null ? undefined : circles[into], seen, phone ? { side: 16, top: 0 } : { side: 28, top: LABEL_HEIGHT })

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

  // By id: the genres of another period are others.
  const [pointed, setPointed] = useState<number | null>(null)
  const [pinned, setPinned] = useState<number | null>(null)
  const picked = into === null ? genres.findIndex(({ genre }) => genre.id === (pointed ?? pinned)) : -1
  const near = new Set(map.ties.flatMap(({ a, b }) => (a === picked ? [b] : b === picked ? [a] : [])))
  const pointing = (id: number) => {
    const release = () => setPointed((current) => (current === id ? null : current))
    return {
      onPointerEnter: (event: PointerEvent) => {
        if (event.pointerType === 'mouse') setPointed(id)
      },
      onPointerLeave: release,
      onFocus: (event: FocusEvent<HTMLElement>) => {
        if (event.target.matches(':focus-visible')) setPointed(id)
      },
      onBlur: release,
    }
  }

  return (
    <div
      className="relative"
      onClick={() => {
        setPinned(null)
        leave()
      }}
    >
      <div ref={stageRef} className="mx-auto overflow-clip" style={{ width, height }}>
        <ul
          aria-label="Genres"
          className={`relative isolate size-full origin-top-left transition-transform ${MOVE}`}
          style={{ transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`, '--ring': `${2 / zoom.scale}px` } as CSSProperties}
        >
          {genres.map(({ genre, count, games }, index) => {
            const circle = circles[index]
            const inside = into === index
            const gone = into !== null && !inside
            const isPicked = index === picked
            const dimmed = picked >= 0 && !isPicked && !near.has(index) && !grey
            const peeking = islands === 'point' && isPicked && !phone && games.length > 0
            const showsCovers = !plain || inside || peeking
            return (
              <li key={genre.id} {...pointing(genre.id)} className={`transition-opacity duration-200 motion-reduce:transition-none ${gone ? 'opacity-0' : dimmed ? 'opacity-35' : ''}`}>
                <button
                  type="button"
                  data-island={index}
                  aria-label={`${genre.name}: ${count === 1 ? '1 game' : `${count} games`}`}
                  aria-expanded={games.length > 0 ? inside : undefined}
                  aria-pressed={games.length === 0 ? pinned === genre.id : undefined}
                  data-tooltip={games.length === 0 ? 'Not the main genre of any game' : undefined}
                  tabIndex={gone ? -1 : 0}
                  onClick={(event) => {
                    if (gone) return
                    event.stopPropagation()
                    if (games.length > 0) onEnter(genre.slug)
                    else setPinned((current) => (current === genre.id ? null : genre.id))
                  }}
                  className={islandClass({ empty: games.length === 0, grey, tone: isPicked ? 2 : inside || near.has(index) ? 1 : 0 })}
                  style={{ ...tintOf(genre), left: circle.x - circle.r, top: circle.y - circle.r, width: circle.r * 2, height: circle.r * 2 }}
                >
                  {plain && genre.icon && (
                    <span
                      aria-hidden="true"
                      className={`relative flex transition-opacity duration-150 ${showsCovers ? 'opacity-0' : ''}`}
                      style={{ fontSize: Math.min(8 + circle.r * 0.32, 26) }}
                    >
                      <LookupIcon value={genre.icon} color={genreColor(genre)} />
                    </span>
                  )}
                </button>
                {(showsCovers || visited === index) && (
                  <ul
                    aria-label={genre.name}
                    inert={gone}
                    className={`absolute z-2 size-0 ${plain ? `transition-opacity duration-200 motion-reduce:transition-none ${showsCovers ? 'animate-appear' : 'opacity-0'}` : ''}`}
                    style={{ left: circle.x, top: circle.y, transform: `scale(${circle.r / radiusFor(games.length) / DRAWN})` }}
                  >
                    {games.map((placed, spot) => (
                      <Mark
                        key={placed.game.id}
                        placed={placed}
                        genres={genres}
                        {...packCovers(games.length).places[spot]}
                        dimmed={picked >= 0 && !placed.genres.includes(picked)}
                        large={inside}
                        // Too small to press on a plain island, whose own press
                        // opens it, and for a finger on any.
                        press={inside ? 'any' : plain ? 'none' : 'mouse'}
                        onOpenGame={onOpenGame}
                      />
                    ))}
                  </ul>
                )}
                <Name
                  genre={genre}
                  icon={!plain}
                  circle={circle}
                  scale={zoom.scale}
                  strong={isPicked || inside}
                  hidden={(phone && into !== null) || !(allNames || inside || isPicked || near.has(index) || count * 4 >= genres[0].count)}
                />
              </li>
            )
          })}
        </ul>
      </div>
      {into !== null && !phone && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            leave()
          }}
          className="absolute -left-1.5 flex h-7 animate-appear items-center gap-1 rounded-control px-1.5 text-xs text-ink-faint transition-colors duration-75 hover:bg-hover hover:text-ink"
          style={{ top: seen.y }}
        >
          <ChevronLeftIcon className="size-3.5" />
          All genres
        </button>
      )}
    </div>
  )
}

/** The places of the islands on a map of that size. */
function layOut({ genres, ties }: GenreMapData, room: Size, { phone, plain }: { phone: boolean; plain: boolean }) {
  const islands = genres.map(({ genre, count, games }) => ({
    r: plain ? (14 + Math.sqrt(count) * 5) * (phone ? 1.25 : 1.3) : radiusFor(games.length) * COVER,
    label: labelWidth(genre, !plain),
  }))
  const margin = phone ? MARGIN_ON_PHONE : MARGIN
  const inner = { width: room.width - margin * 2, height: room.height - margin * 2 }
  const across = phone ? widthLike(islands, GAP, inner) : inner.width
  const laid = placeIslands(islands, ties, across, GAP)
  const width = across + margin * 2
  const height = Math.max(laid.height + margin * 2, room.height)
  const down = (height - laid.height) / 2
  // In whole pixels. The browser would round them by itself, and what it
  // rounds off would show once an island is enlarged.
  const circles = laid.circles.map(({ x, y, r }) => ({ x: Math.round(x + margin), y: Math.round(y + down), r: Math.round(r) }))
  return { circles, width, height }
}

const context = document.createElement('canvas').getContext('2d')!

/** The width of a genre's label: its name, plus its icon if it is shown next
 * to it. */
function labelWidth(genre: Lookup, withIcon: boolean): number {
  context.font = '500 12px Figtree, sans-serif'
  return context.measureText(genre.name).width + (withIcon && genre.icon ? 18 : 2)
}

/** The minimum height of the part of the map that is on screen while an
 * island is open. If less than this is visible, the page scrolls. */
const MIN_SEEN = 280

/** The part of the map that is on screen, measured from the top of the map.
 * If only a little of it is visible, the page scrolls to show more. */
function bringIntoView(stage: HTMLElement): { y: number; height: number } {
  const scroller = stage.closest('main')!
  const page = scroller.getBoundingClientRect()
  const { top, height } = stage.getBoundingClientRect()
  const from = page.top - top
  const to = page.bottom - top
  const seen = { top: Math.max(from, 0), bottom: Math.min(to, height) }
  const least = Math.min(MIN_SEEN, height)
  if (seen.bottom - seen.top >= least) return { y: seen.top, height: seen.bottom - seen.top }

  const start = Math.min(Math.max(from, 0), height - least)
  const by = start < from ? start - from : start + least - to
  scroller.scrollBy({ top: by, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  return { y: start, height: least }
}

/** The scale and translation that make an island as large as possible, up to
 * MAX_SCALE, within the part of the map that is on screen, with a margin at
 * its sides and room above it. */
function zoomTo(island: Circle | undefined, seen: Point & Size, { side, top }: { side: number; top: number }) {
  if (!island) return { scale: 1, x: 0, y: 0 }
  const room = Math.min(seen.width - side * 2, seen.height - side * 2 - top)
  const scale = Math.max(1, Math.min(MAX_SCALE, room / (island.r * 2)))
  return { scale, x: seen.x + seen.width / 2 - island.x * scale, y: seen.y + (seen.height + top) / 2 - island.y * scale }
}

const tintOf = (genre: Lookup) => ({ '--tint': genreColor(genre) ?? 'var(--gl-ink-faint)' }) as CSSProperties

/** `tone` is how much of its colour it has: 0 at rest, 1 for one that shares
 * games with the one pointed at, and 2 for that one. */
function islandClass({ empty, grey, tone }: { empty: boolean; grey: boolean; tone: 0 | 1 | 2 }): string {
  return [
    'tint-exact absolute flex items-center justify-center rounded-full',
    'before:absolute before:inset-0 before:rounded-full before:bg-current before:transition-opacity before:duration-200 motion-reduce:before:transition-none',
    'focus-visible:ring-(length:--ring) focus-visible:ring-accent/60 focus-visible:outline-none',
    empty ? `border border-dashed ${grey && tone === 0 ? 'border-line-strong' : 'border-current'}` : grey ? 'bg-sunken' : '',
    tone === 2 ? 'before:opacity-25' : tone === 1 || (!grey && !empty) ? 'before:opacity-15' : 'before:opacity-0',
  ].join(' ')
}

/** The size that covers are drawn at, in pixels and with the space around
 * them, before a transform scales them down to fit their island. If they
 * were drawn at the size they have on the map, the browser would round each
 * side to a whole pixel, and they would not look round when the island is
 * enlarged. */
const DRAWN = 100
const SIDE = DRAWN * 0.9

/** `x` and `y` are measured from the middle of the island. One unit is the
 * width of a cover with the space around it. */
interface MarkProps extends Point {
  placed: MapGame
  genres: GenreMapData['genres']
  dimmed: boolean
  large: boolean
  /** What can press it. */
  press: 'any' | 'mouse' | 'none'
  onOpenGame: (game: Game) => void
}

/** A game: its cover, which opens it. */
const Mark = memo(function Mark({ placed, genres, x, y, dimmed, large, press, onOpenGame }: MarkProps) {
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
            tabIndex={press === 'any' ? 0 : -1}
            onClick={(event: MouseEvent) => {
              event.stopPropagation()
              onOpenGame(game)
            }}
            className={[
              'absolute overflow-hidden rounded-full transition-[opacity,scale] duration-150 ease-out hover:z-1 motion-reduce:transition-none',
              'focus-visible:z-1 focus-visible:ring-4 focus-visible:ring-accent focus-visible:outline-none',
              large ? 'pointer-fine:hover:scale-[1.06]' : 'pointer-fine:hover:scale-[1.2]',
              press === 'none' ? 'pointer-events-none' : press === 'mouse' ? 'pointer-coarse:pointer-events-none' : '',
              dimmed ? 'opacity-15' : '',
            ].join(' ')}
            style={{ left: x * DRAWN - SIDE / 2, top: y * DRAWN - SIDE / 2, width: SIDE, height: SIDE }}
          >
            <Face game={game} large={large} />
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

interface NameProps {
  genre: Lookup
  icon: boolean
  circle: Circle
  scale: number
  /** Pointed at, or open. */
  strong: boolean
  hidden: boolean
}

/** A genre's name above its island, at the same size however large the island
 * is. */
function Name({ genre, icon, circle, scale, strong, hidden }: NameProps) {
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute z-3 flex w-max origin-bottom items-center gap-1 text-xs leading-none font-medium transition-[opacity,transform,color] ${MOVE} ${strong ? 'text-ink' : 'text-ink-muted'} ${hidden ? 'opacity-0' : ''}`}
      style={{
        left: circle.x,
        top: circle.y - circle.r - LABEL_GAP - LABEL_HEIGHT,
        height: LABEL_HEIGHT,
        transform: `translateX(-50%) scale(${1 / scale})`,
      }}
    >
      {icon && genre.icon && <LookupIcon value={genre.icon} color={genreColor(genre)} />}
      <Emoji value={genre.name} />
    </span>
  )
}
