import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject, type SyntheticEvent } from 'react'

import { TRAVEL_MS, useMapCamera, type Limits, type View } from '../hooks/useMapCamera'
import { usePhone } from '../hooks/usePhone'
import { gamesWith, genreMapOf, type GenreMapData, type MapGame } from '../lib/genreMap'
import type { Circle, Point } from '../lib/genreMapLayout'
import { linesOfGames, linesOfGenre } from '../lib/genreMapLines'
import { fitOf, layOut, MARGIN, openIsland, relatedTo, type Base, type OpenScene, type Size } from '../lib/genreMapScene'
import { isPageCovered, isTypingTarget } from '../lib/keyboard'
import { gamesHref } from '../lib/stats'
import { useVariant } from '../prototype/variants'
import type { Game } from '../types/game'
import { LOOKUP_FILTER_PARAM } from '../types/lookup'
import { Empty } from './Empty'
import { GAME_ROOM, GenreMapGame } from './GenreMapGame'
import { Island, IslandMenu, IslandName, type IslandMenuRequest } from './GenreMapIsland'
import { GenreMapLines } from './GenreMapLines'
import { ChevronLeftIcon } from './icons'

interface GenreMapProps {
  /** The played games, of all time or of a year. */
  games: Game[]
  year: string
  onOpenGame: (game: Game) => void
  /** The slug of the genre whose island is open, if any. */
  into: string | null
  onEnter: (slug: string) => void
  onLeave: () => void
}

/** The width of a cover, in pixels, from which the islands show theirs, and
 * the greatest on the map and on an open island. */
const COVERS_FROM = 26
const MOST = 130
const MOST_OPEN = 160
/** How much larger than at first the map is when the small islands show their
 * names. */
const NAMES_FROM = 1.25
/** The width from which covers have their titles, and the size of these. They
 * keep it while the map gets larger, in steps too small to be seen: setting it
 * in each frame would slow the map down. */
const TITLES_FROM = 80
const TITLE = 11
const TITLE_STEP = 1.05

const NO_GAMES: MapGame[] = []

/**
 * The played games as a map: an island for each genre, as large as the genre
 * has games. The islands of genres that have games in common are close to each
 * other. Pointing at one shows the games that have it, on their islands, and
 * a line from each to its other genres.
 *
 * The map can be dragged and made larger, and then shows the covers of the
 * games on all the islands, each on that of its main genre. Pointing at a
 * cover shows the genres of its game. On a touch screen a tap does that, and
 * another one opens the game.
 *
 * Pressing an island opens it: it shows its games, with the genres they share
 * around it and the rest of the map behind. Escape, Back, a press on the sea
 * or making it smaller closes it.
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

interface StageProps extends Pick<GenreMapProps, 'year' | 'onOpenGame' | 'onEnter' | 'onLeave'> {
  map: GenreMapData
  room: Size
  phone: boolean
  boxRef: RefObject<HTMLDivElement | null>
  /** The index of the genre whose island is open. */
  into: number | null
}

/** What is pointed at or pressed: an island, by its index, or a game, by its
 * id. */
type Target = { island: number } | { game: number }

function targetOf(event: SyntheticEvent): Target | null {
  const element = (event.target as Element).closest<HTMLElement>('[data-game], [data-island], [data-island-name]')
  const { game, island, islandName } = element?.dataset ?? {}
  if (game) return { game: Number(game) }
  return island || islandName ? { island: Number(island ?? islandName) } : null
}

const isSame = (a: Target | null, b: Target | null) =>
  a === b || (a !== null && b !== null && ('game' in a ? 'game' in b && a.game === b.game : 'island' in b && a.island === b.island))

function Stage({ map, year, room, phone, boxRef, onOpenGame, into, onEnter, onLeave }: StageProps) {
  const allInside = useVariant('inside') === 'all'
  const pressesGames = useVariant('press') === 'game'
  const pointing = useVariant('pointing')
  const sceneRef = useRef<HTMLDivElement>(null)
  const namesRef = useRef<HTMLDivElement>(null)
  const { genres } = map
  const byId = useMemo(() => new Map(map.genres.flatMap(({ games }) => games.map((placed) => [placed.game.id, placed] as const))), [map])

  // It stays as it is when the height changes a little: the page makes room
  // for a notice.
  const [shape, setShape] = useState(room)
  if (shape.width !== room.width || Math.abs(shape.height - room.height) > 80) setShape(room)
  const base = useMemo(() => layOut(map, shape, phone), [map, shape, phone])
  const fit = fitOf(base, room)
  const start = phone ? Math.max(1, fit) : fit

  // The map, or the island that is open among the others.
  const scene = useMemo(() => (into === null ? null : openIsland(map, base, into, shape, phone, allInside)), [map, base, into, shape, phone, allInside])
  const circles = scene?.circles ?? base.circles
  const cover = scene?.cover ?? base.cover
  // The last one that was open, whose guests fade out once it closes.
  const [lastOpen, setLastOpen] = useState<{ map: GenreMapData; into: number; scene: OpenScene } | null>(null)
  if (scene && lastOpen?.scene !== scene) setLastOpen({ map, into: into!, scene })
  const opened = lastOpen?.map === map ? lastOpen : null

  // The view that was last drawn through a render, and the island that was
  // open then: at rest, or as the islands start or stop showing something.
  const [seen, setSeen] = useState({ x: 0, y: 0, scale: start, into })
  const detailOf = (scale: number) =>
    scale * base.cover >= COVERS_FROM ? 3 : scale >= start * NAMES_FROM ? 2 : scale > start * 0.85 ? 1 : 0
  const detail = detailOf(seen.scale)
  const islandsRef = useRef<HTMLUListElement>(null)
  const camera = useMapCamera(boxRef, {
    onDraw: (view) => {
      const width = cover * view.scale
      const titles = Math.round(Math.log(width) / Math.log(TITLE_STEP))
      // Only where they can be seen: on all of them it takes too long.
      circles.forEach((circle, index) => {
        const island = islandsRef.current!.children[index] as HTMLElement
        const titled = width >= TITLES_FROM && isInSight(circle, view, room) ? String(titles) : undefined
        if (island.dataset.titled === titled) return
        if (titled === undefined) delete island.dataset.titled
        else {
          island.dataset.titled = titled
          island.style.setProperty('--title', `${(TITLE * 100) / TITLE_STEP ** titles}px`)
        }
      })
      sceneRef.current!.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`
      namesRef.current!.style.setProperty('--name-scale', `${Math.min(phone ? 1.25 : 1, 1 / view.scale)}`)
      if (detailOf(view.scale) !== detailOf(seen.scale)) setSeen({ ...view, into: seen.into })
    },
    onRest: (view) => setSeen({ ...view, into }),
    onOut: into === null ? undefined : leave,
  })
  // Not that of the way there.
  const at: View = scene && seen.into !== into ? centredOn(scene.middle, scene.scale, room) : seen

  // The game chosen with a finger, until something else opens.
  const [chosen, setChosen] = useState<{ game: number; into: number | null; map: GenreMapData } | null>(null)
  const selected = chosen?.into === into && chosen.map === map ? chosen.game : null

  const coverAt = useMemo(
    () =>
      ({ game, genres }: MapGame): Point => {
        const home = into !== null && allInside ? into : genres[0]
        const place = (scene?.places.get(home) ?? base.places[home]).get(game.id)!
        return { x: circles[home].x + place.x * cover, y: circles[home].y + place.y * cover }
      },
    [circles, scene, base, cover, into, allInside],
  )

  const limits = useMemo((): Limits => {
    // What the chosen game covers at the bottom can be brought into view.
    const more = selected === null ? 0 : GAME_ROOM
    if (!scene) return { left: 0, top: 0, right: base.width, bottom: base.height + more / start, least: fit, most: MOST / cover }
    const { scale, middle } = scene
    const view = centredOn(middle, scale, room)
    // And what the view has around them.
    return {
      left: Math.min(scene.left - MARGIN, -view.x / scale),
      top: Math.min(scene.top - MARGIN, -view.y / scale),
      right: Math.max(scene.right + MARGIN, (room.width - view.x) / scale),
      bottom: Math.max(scene.bottom + MARGIN, (room.height - view.y) / scale) + more / scale,
      least: scale,
      most: MOST_OPEN / cover,
    }
  }, [scene, base, cover, room, fit, start, selected])

  // Where the camera goes as an island opens or closes.
  const last = useRef<{ base: Base; into: number | null; selected: number | null } | null>(null)
  const before = useRef<View | null>(null)
  useLayoutEffect(() => {
    const was = last.current
    last.current = { base, into, selected }
    const { go, view } = camera.current!
    const opened = scene && centredOn(scene.middle, scene.scale, room)
    if (was?.base !== base) {
      // Another map, whose islands do not come from anywhere.
      before.current = null
      const list = sceneRef.current!
      list.toggleAttribute('data-still', true)
      void list.offsetWidth
      list.toggleAttribute('data-still', false)
      go(opened ?? centredOn({ x: base.width / 2, y: base.height / 2 }, start, room), limits)
    } else if (was.into !== into) {
      if (opened) {
        if (was.into === null) before.current = view()
        go(opened, limits, TRAVEL_MS)
      } else {
        const island = base.circles[was.into!]
        go(showing(before.current ?? centredOn(island, start, room), island, room), limits, TRAVEL_MS)
      }
    } else if (was.selected !== selected) {
      const placed = selected === null ? null : byId.get(selected)!
      const visible = { width: room.width, height: room.height - GAME_ROOM }
      go(placed ? showing(view(), { ...coverAt(placed), r: 0 }, visible, 44) : view(), limits, TRAVEL_MS)
    } else go(view(), limits)
  }, [camera, base, scene, into, limits, start, room, selected, byId, coverAt])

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

  // What is pointed at, with the mouse or the keyboard.
  const [pointed, setPointed] = useState<{ target: Target; map: GenreMapData } | null>(null)
  const point = (target: Target | null) =>
    setPointed((current) => (isSame(current?.target ?? null, target) && (!current || current.map === map) ? current : target && { target, map }))
  const touched = useRef(false)

  // What the map draws attention to: an island other than the open one, or a
  // game.
  const target = pointed?.map === map ? pointed.target : selected === null ? null : { game: selected }
  const aimed = target && 'game' in target ? target.game : null
  const isThere = aimed !== null && (into === null || byId.get(aimed)?.genres.includes(into))
  const gameId = isThere ? aimed : null
  const one = gameId === null ? undefined : byId.get(gameId)
  const picked = target && 'island' in target && target.island !== into ? target.island : null
  const around = useMemo(() => {
    const middle = into ?? picked
    return middle === null ? null : relatedTo(map, middle)
  }, [map, into, picked])

  // The genre whose games are shown. It stays once nothing is pointed at or
  // open, so that the same covers fade out, and no other ones with them.
  const [lit, setLit] = useState(into)
  const litNow = into ?? picked ?? (one ? (lit !== null && one.genres.includes(lit) ? lit : one.genres[0]) : null)
  if (litNow !== null && litNow !== lit) setLit(litNow)

  const toneOf = (index: number) => {
    if (one) return one.genres.includes(index) ? 2 : 0
    return index === picked || index === into ? 2 : around?.has(index) ? 1 : 0
  }
  const keeps = ({ game, genres }: MapGame) => {
    if (gameId !== null) return game.id === gameId
    return picked === null || (into === null && pointing === 'genres') || genres.includes(picked)
  }

  const quiet = useMemo(() => {
    if (into === null) return []
    if (allInside) return linesOfGames(gamesWith(map, into), into)
    return linesOfGames(gamesWith(map, into)).filter(({ from, to }) => from === into || to === into)
  }, [map, into, allInside])
  const strong = useMemo(() => {
    const from = into !== null && allInside ? into : undefined
    if (gameId !== null) return linesOfGames(gamesWith(map).filter(({ game }) => game.id === gameId), from)
    if (picked === null) return []
    if (into === null && pointing !== 'games') return linesOfGenre(map, picked)
    if (into === null) return linesOfGames(gamesWith(map, picked)).filter(({ from, to }) => from === picked || to === picked)
    return linesOfGames(gamesWith(map, into, picked), from).filter(({ to }) => to === picked || to === into)
  }, [map, gameId, picked, into, allInside, pointing])

  // Kept while the menu closes.
  const [menu, setMenu] = useState<IslandMenuRequest | null>(null)
  const held = menu && genres[menu.index]

  // After the first render: there are hundreds of covers, which nothing shows
  // yet, and which are then there as soon as something does.
  const withCovers = useDeferredValue(true, into !== null)
  const allCovers = into === null && detail === 3
  const large = cover * at.scale >= (phone ? (into === null ? 40 : 20) : 24)
  const isBehind = useMemo(() => (index: number) => scene !== null && index !== into && !relatedTo(map, into!).has(index), [map, scene, into])

  return (
    <>
      <div
        className="absolute inset-0"
        onPointerDownCapture={(event) => {
          touched.current = event.pointerType !== 'mouse'
        }}
        // Not as the pointer enters: an island may come under one that is still.
        onPointerMove={(event) => {
          if (event.pointerType === 'mouse' && event.buttons === 0) point(targetOf(event))
        }}
        onPointerLeave={() => point(null)}
        onFocus={(event) => {
          const target = targetOf(event)
          if (!target || !event.target.matches(':focus-visible')) return
          point(target)
          // The keyboard may have gone to one that is off the screen.
          const { left, top, width } = event.target.getBoundingClientRect()
          const box = boxRef.current!.getBoundingClientRect()
          const { view, go } = camera.current!
          const { x, y, scale } = view()
          const r = width / 2
          go(showing(view(), { x: (left + r - box.left - x) / scale, y: (top + r - box.top - y) / scale, r: r / scale }, room), limits, TRAVEL_MS)
        }}
        onBlur={() => point(null)}
        onClick={(event) => {
          const target = targetOf(event)
          if (target && 'game' in target) {
            // Not for the Enter key, which has no finger.
            if (touched.current && event.detail > 0 && target.game !== selected) setChosen({ game: target.game, into, map })
            else onOpenGame(byId.get(target.game)!.game)
          } else if (target && target.island !== into) onEnter(genres[target.island].genre.slug)
          else if (selected !== null) setChosen(null)
          else if (!target) leave()
        }}
      >
        <div className={`absolute inset-0 ${phone ? '' : 'genre-map-edges'}`}>
          <div ref={sceneRef} className="absolute top-0 left-0 isolate size-0 origin-top-left">
            <ul ref={islandsRef} aria-label="Genres">
              {genres.map((entry, index) => {
                const circle = circles[index]
                const guests = opened?.into === index ? opened.scene.guests : NO_GAMES
                const games = index === into ? [...entry.games, ...guests] : entry.games
                const lights =
                  (into !== null && allInside) || (into === null && pointing === 'genres' && !one)
                    ? index === lit && games.length > 0
                    : lit !== null && games.some(({ genres }) => genres.includes(lit))
                const shows = withCovers && (allCovers ? games.length > 0 : litNow !== null && lights)
                const presses = into === null ? pressesGames : index === into || (pressesGames && !allInside)
                const kept = games.filter(keeps).length
                const some = kept > 0 && kept < games.length
                return (
                  <Island
                    key={entry.genre.id}
                    entry={entry}
                    genres={genres}
                    index={index}
                    onMenu={setMenu}
                    circle={circle}
                    size={base.circles[index].r}
                    places={scene?.places.get(index) ?? base.places[index]}
                    guests={guests}
                    guestPlaces={guests.length > 0 ? opened!.scene.places.get(index)! : null}
                    cover={cover}
                    scale={at.scale}
                    open={index === into}
                    tone={toneOf(index)}
                    behind={scene && isBehind(index) ? softness(circle, scene.middle, room) : null}
                    overLines={into === null && toneOf(index) === 0}
                    covers={!shows ? 'none' : large && presses ? 'pressable' : 'seen'}
                    withCovers={withCovers}
                    only={allCovers || !lights ? null : lit}
                    dimmed={kept === 0}
                    genreKept={some ? picked : null}
                    gameKept={some ? gameId : null}
                    sharp={cover * at.scale * window.devicePixelRatio > 200 && isInSight(circle, at, room)}
                  />
                )
              })}
            </ul>
            <GenreMapLines
              genres={genres}
              circles={circles}
              isBehind={isBehind}
              coverAt={coverAt}
              quiet={quiet}
              strong={strong}
              one={gameId !== null}
              scale={at.scale}
              late={into !== null}
            />
            <div ref={namesRef} aria-hidden="true" className="pointer-events-none absolute z-4">
              {genres.map((entry, index) => {
                const { x, y, r } = circles[index]
                const tone = toneOf(index)
                const shown = scene
                  ? around!.has(index) || (index === into && !phone)
                  : !phone || tone > 0 || detail > 1 || entry.count * (detail === 1 ? 4 : 2.5) >= genres[0].count
                return (
                  <IslandName
                    key={entry.genre.id}
                    entry={entry}
                    index={index}
                    onMenu={setMenu}
                    x={x}
                    y={y - r}
                    shown={shown}
                    strong={tone === 2}
                    wide={allCovers && pressesGames}
                  />
                )
              })}
            </div>
          </div>
        </div>
      </div>
      {into !== null && !phone && (
        <div className="pointer-events-none absolute inset-x-0 top-0 mx-auto max-w-5xl px-(--page-pad)">
          <button
            type="button"
            onClick={leave}
            className="pointer-events-auto -ml-1.5 flex h-7 animate-appear items-center gap-1 rounded-control bg-canvas/80 px-1.5 text-xs text-ink-faint transition-colors duration-75 hover:bg-hover hover:text-ink"
          >
            <ChevronLeftIcon className="size-3.5" />
            All genres
          </button>
        </div>
      )}
      {menu && held && (
        <IslandMenu
          entry={held}
          to={gamesHref(year, { [LOOKUP_FILTER_PARAM.genres]: held.genre.slug })}
          request={menu}
          onClose={() => setMenu({ ...menu, open: false })}
        />
      )}
      <GenreMapGame placed={selected === null ? undefined : byId.get(selected)} genres={genres} onOpen={({ game }) => onOpenGame(game)} />
    </>
  )
}

const centredOn = ({ x, y }: Point, scale: number, room: Size): View => ({
  x: room.width / 2 - x * scale,
  y: room.height / 2 - y * scale,
  scale,
})

/** The nearest view that has all of a circle on screen, with some space
 * around it. */
function showing(view: View, { x, y, r }: Circle, room: Size, space = 24): View {
  const edge = r * view.scale + space
  const hold = (at: number, size: number) => (size < edge * 2 ? size / 2 : Math.min(size - edge, Math.max(edge, at)))
  const [left, top] = [view.x + x * view.scale, view.y + y * view.scale]
  return { ...view, x: view.x + hold(left, room.width) - left, y: view.y + hold(top, room.height) - top }
}

function isInSight({ x, y, r }: Circle, view: View, room: Size): boolean {
  const [left, top, size] = [view.x + x * view.scale, view.y + y * view.scale, r * view.scale]
  return left > -size && left < room.width + size && top > -size && top < room.height + size
}

/** How blurred an island in the background is: the further from the middle,
 * the more. */
function softness({ x, y }: Point, middle: Point, room: Size): number {
  const far = Math.hypot((x - middle.x) / room.width, (y - middle.y) / room.height) / Math.SQRT1_2
  return Math.min(0.8, Math.max(0.03, (far - 0.45) * 1.5))
}
