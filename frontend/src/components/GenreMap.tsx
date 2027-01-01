import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject, type SyntheticEvent } from 'react'

import { isWhole, TRAVEL_MS, useMapCamera, type Limits, type View } from '../hooks/useMapCamera'
import { usePhone } from '../hooks/usePhone'
import { genreMapOf, placesKey, type GenreMapData, type MapGame } from '../lib/genreMap'
import { drawIcon, drawIsland, drawName, type Drawn } from '../lib/genreMapDraw'
import type { Circle, Point } from '../lib/genreMapLayout'
import { linesOfGames, linesOfGenre } from '../lib/genreMapLines'
import { fitOf, layOut, MARGIN, openIsland, relatedTo, startOf, type Base, type Size } from '../lib/genreMapScene'
import { isPageCovered, isTypingTarget } from '../lib/keyboard'
import { startMove } from '../lib/motion'
import { gamesHref } from '../lib/stats'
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

/** The width of a cover, in pixels, from which the islands show their covers,
 * and the greatest width of a cover on the map and on an open island. */
const COVERS_FROM = 26
const MOST = 130
const MOST_OPEN = 160
/** On a phone, how many times its initial size the map has to be for the small
 * islands to show their names. */
const NAMES_FROM = 1.25
/** The width from which covers show their titles, and the font size of the
 * titles. To keep that size as the map gets larger, they are corrected in
 * steps too small to be seen: correcting them in each frame would slow the map
 * down. */
const TITLES_FROM = 80
const TITLE = 11
const TITLE_STEP = 1.05
/** The least height for a map, in pixels, and how long the size of the page has
 * to stay the same, in milliseconds, before the map adapts to it. */
const LEAST_ROOM = 120
const RESIZED_MS = 120

/**
 * The played games as a map: an island for each genre, with the games whose
 * main genre it is, and as large as they need. The islands of genres that have
 * games in common are close to each other. Pointing at an island shows every
 * game of its genre, including those on other islands, and a line to each genre
 * it shares games with.
 *
 * The map can be dragged and zoomed, and shows the covers of the games on all
 * the islands once it is large enough. On an open island, pointing at a cover
 * shows the other genres of its game. On a touch screen a tap does that, and
 * another tap opens the game.
 *
 * Pressing an island opens it: it shows all the games of its genre, with the
 * genres it shares games with around it and the rest of the map behind. Escape,
 * Back, a press outside the islands or zooming out closes it.
 */
export function GenreMap({ games, into: slug, ...props }: GenreMapProps) {
  const phone = usePhone()
  const ref = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState<Size | null>(null)
  useLayoutEffect(() => {
    const box = ref.current!
    const measure = () => {
      // Do nothing until the height of the top bar on a phone is known, or in a
      // window where no map fits.
      if (box.clientHeight < LEAST_ROOM) return
      const next = { width: box.clientWidth, height: box.clientHeight }
      setRoom((current) => (current?.width === next.width && current.height === next.height ? current : next))
    }
    measure()
    // Wait until the window stops changing size: it may take the islands a
    // while to find their places.
    let wait = 0
    const observer = new ResizeObserver(() => {
      clearTimeout(wait)
      wait = window.setTimeout(measure, RESIZED_MS)
    })
    observer.observe(box)
    return () => {
      clearTimeout(wait)
      observer.disconnect()
    }
  }, [phone])
  const map = useMemo(() => genreMapOf(games), [games])
  const found = map.genres.findIndex((entry) => entry.genre.slug === slug)

  return (
    <div
      ref={ref}
      // Over the page rather than in it on a phone: `main` keeps room at its
      // sides for a scrollbar, which would cut the map off before the edge of
      // the screen.
      className={`genre-map absolute inset-x-0 bottom-0 touch-none overflow-clip select-none data-dragged:cursor-grabbing ${phone ? 'top-(--top-bar)' : 'top-0'}`}
    >
      {map.genres.length === 0 ? (
        <Empty centred>Played games appear here once they have a genre.</Empty>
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
  const sceneRef = useRef<HTMLDivElement>(null)
  const namesRef = useRef<HTMLDivElement>(null)
  const { genres } = map
  const mostGames = Math.max(...genres.map(({ main }) => main.length))
  const byId = useMemo(() => new Map(map.genres.flatMap(({ games }) => games.map((placed) => [placed.game.id, placed] as const))), [map])
  const intoId = into === null ? null : genres[into].genre.id
  // The places of everything stay the same when a game is saved, unless its
  // genres change.
  const key = useMemo(() => placesKey(map), [map])
  const [kept, setKept] = useState({ key, map })
  if (kept.key !== key) setKept({ key, map })
  const plan = kept.key === key ? kept.map : map

  // The shape of the map stays the same when the height changes only a little,
  // as when the page makes room for a notice.
  const [shape, setShape] = useState(room)
  if (shape.width !== room.width || Math.abs(shape.height - room.height) > 80) setShape(room)
  const base = useMemo(() => layOut(plan, shape, phone), [plan, shape, phone])
  const fit = fitOf(base, room)
  const start = startOf(base, room, phone)

  // The map, or the island that is open among the others.
  const scene = useMemo(() => (into === null ? null : openIsland(plan, base, into, shape, phone)), [plan, base, into, shape, phone])
  const circles = scene?.circles ?? base.circles
  const cover = scene?.cover ?? base.cover
  const homes = useMemo(() => base.circles.map((circle): Drawn => ({ ...circle, cover: base.cover })), [base])
  // The islands grow as the map opens, but not when the year or the size of the
  // window changes.
  const [first] = useState(into === null ? base : null)
  const entersAt = (index: number) => {
    const { x, y } = base.circles[index]
    return Math.hypot(x / base.width - 0.5, y / base.height - 0.5) / Math.SQRT1_2
  }

  // The view of the last render, and the island that was open then. It is
  // updated when the camera stops, when the islands start or stop showing
  // something, and when the view gets half a screen away with covers in sight.
  const [seen, setSeen] = useState({ x: 0, y: 0, scale: start, into })
  const detailOf = (scale: number) =>
    scale * base.cover >= COVERS_FROM ? 3 : scale >= start * NAMES_FROM ? 2 : scale > start * 0.85 ? 1 : 0
  const detail = detailOf(seen.scale)
  // Where the islands are at the moment.
  const drawnRef = useRef<Drawn[]>([])
  // Names stay the same size on the screen while the map gets larger.
  const nameScaleAt = (scale: number) => Math.min(phone ? 1.25 : 1, 1 / scale)
  const islandsRef = useRef<HTMLUListElement>(null)
  const camera = useMapCamera(boxRef, {
    onDraw: (view) => {
      // Set on each name in view, rather than as a variable on all of them,
      // which would make the browser style their contents again too.
      for (const name of namesRef.current!.querySelectorAll<HTMLElement>('[data-island-name]')) {
        if (isInSight(circles[Number(name.dataset.islandName)], view, room, 100)) name.style.scale = `${nameScaleAt(view.scale)}`
      }
      drawnRef.current.forEach(({ r }, index) => drawIcon(islandsRef.current!.children[index] as HTMLElement, homes[index].r, r, view.scale))
      const width = cover * view.scale
      const titles = Math.round(Math.log(width) / Math.log(TITLE_STEP))
      // Only on the islands in view: updating the titles on all of them takes
      // too long.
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
      const isFar = Math.abs(view.x - seen.x) > room.width / 2 || Math.abs(view.y - seen.y) > room.height / 2
      const detail = detailOf(view.scale)
      if (detail !== detailOf(seen.scale) || (isFar && detail === 3)) setSeen({ ...view, into: seen.into })
    },
    onRest: (view) => setSeen({ ...view, into }),
    onOut: into === null ? undefined : leave,
  })
  // While the camera goes to an open island, the view where it will stop, not
  // the one it is passing through.
  const at: View = scene && seen.into !== into ? centredOn(scene.middle, scene.scale, room) : seen

  // The game chosen with a finger, until a tap elsewhere or until the open
  // island changes or closes.
  const [chosen, setChosen] = useState<{ game: number; intoId: number | null } | null>(null)
  if (chosen && (chosen.intoId !== intoId || !byId.has(chosen.game))) setChosen(null)
  const selected = chosen && byId.has(chosen.game) ? chosen.game : null

  const coverAt = useMemo(
    () =>
      ({ game }: MapGame): Point => {
        const { x, y } = scene!.places.get(game.id)!
        return { x: circles[into!].x + x * cover, y: circles[into!].y + y * cover }
      },
    [circles, scene, cover, into],
  )

  const limits = useMemo((): Limits => {
    // Makes room to bring into view what the card of the chosen game hides at
    // the bottom.
    const more = selected === null ? 0 : GAME_ROOM
    if (!scene) return { left: 0, top: 0, right: base.width, bottom: base.height + more / start, least: fit, most: MOST / cover }
    const { scale, middle } = scene
    const view = centredOn(middle, scale, room)
    // The open island and those around it, and whatever else is on screen when
    // the camera is centred on them.
    return {
      left: Math.min(scene.left - MARGIN, -view.x / scale),
      top: Math.min(scene.top - MARGIN, -view.y / scale),
      right: Math.max(scene.right + MARGIN, (room.width - view.x) / scale),
      bottom: Math.max(scene.bottom + MARGIN, (room.height - view.y) / scale) + more / scale,
      least: scale,
      most: MOST_OPEN / cover,
    }
  }, [scene, base, cover, room, fit, start, selected])

  // The last two islands that were open: the covers of one still fade out as
  // another opens.
  const [opened, setOpened] = useState<number[]>([])
  if (into !== null && into !== opened[0]) setOpened([into, ...opened.slice(0, 1)])

  // The islands move from where they are, unless they are those of another map.
  const lastBase = useRef<Base | null>(null)
  useLayoutEffect(() => {
    const to = circles.map(({ x, y, r }, index): Drawn => ({ x, y, r, cover: index === into ? cover : (base.cover * r) / homes[index].r }))
    const from = lastBase.current === base ? drawnRef.current : to
    lastBase.current = base
    const related = into === null ? null : relatedTo(plan, into)
    const shareOf = startMove(TRAVEL_MS)
    let frame = 0
    const draw = () => {
      const share = from === to ? 1 : shareOf()
      const along = (index: number, key: keyof Drawn) => from[index][key] + (to[index][key] - from[index][key]) * share
      drawnRef.current = to.map((_, index) => ({ x: along(index, 'x'), y: along(index, 'y'), r: along(index, 'r'), cover: along(index, 'cover') }))
      const { scale } = camera.current!.view()
      drawnRef.current.forEach((drawn, index) => {
        drawIsland(islandsRef.current!.children[index] as HTMLElement, homes[index], drawn, opened.includes(index), scale)
        // The names of the islands behind are hidden, so they stay where they
        // are.
        if (!related || index === into || related.has(index)) drawName(namesRef.current!.children[index] as HTMLElement, drawn)
      })
      if (share < 1) frame = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [plan, base, homes, circles, cover, into, opened, camera])

  // Where the camera goes as an island opens or closes.
  const last = useRef<{ year: string; shape: Size; phone: boolean; base: Base; island: Point | null; intoId: number | null; selected: number | null } | null>(null)
  // The view to go back to, and whether all of the map was in it.
  const before = useRef<(View & { whole: boolean }) | null>(null)
  useLayoutEffect(() => {
    const was = last.current
    const island = into === null ? null : circles[into]
    last.current = { year, shape, phone, base, island, intoId, selected }
    const { go, stay, view } = camera.current!
    const opened = scene && centredOn(scene.middle, scene.scale, room)
    if (was?.year !== year || was.shape !== shape || was.phone !== phone) {
      // Another map: its islands appear in their places, without moving there.
      before.current = null
      const list = sceneRef.current!
      list.toggleAttribute('data-still', true)
      void list.offsetWidth
      list.toggleAttribute('data-still', false)
      go(opened ?? centredOn({ x: base.width / 2, y: base.height / 2 }, start, room), limits)
    } else if (was.intoId !== intoId) {
      if (opened) {
        if (was.intoId === null) before.current = { ...view(), whole: isWhole(view().scale, fit) }
        go(opened, limits, TRAVEL_MS)
      } else {
        const left = base.circles[genres.findIndex(({ genre }) => genre.id === was.intoId)] ?? { x: base.width / 2, y: base.height / 2, r: 0 }
        const back = before.current ?? centredOn(left, start, room)
        // The window may have changed a little since then.
        go(showing(before.current?.whole ? { ...back, scale: fit } : back, left, room), limits, TRAVEL_MS)
      }
    } else if (was.base !== base) {
      // The genres of a game changed. The open island stays in the same place
      // on the screen.
      const { x, y, scale } = view()
      const [from, to] = island && was.island ? [was.island, island] : [{ x: 0, y: 0 }, { x: 0, y: 0 }]
      go({ x: x + (from.x - to.x) * scale, y: y + (from.y - to.y) * scale, scale }, limits)
    } else if (was.selected !== selected) {
      const placed = selected === null ? null : byId.get(selected)!
      const visible = { width: room.width, height: room.height - GAME_ROOM }
      go(placed ? showing(view(), { ...coverAt(placed), r: 0 }, visible, 44) : view(), limits, TRAVEL_MS)
    } else stay(limits)
  }, [camera, year, shape, phone, genres, base, scene, circles, into, intoId, limits, fit, start, room, selected, byId, coverAt])

  function leave() {
    if (into === null) return
    const box = boxRef.current!
    if (box.contains(document.activeElement)) {
      box.querySelector<HTMLElement>(`[data-island="${into}"]`)?.focus({ preventScroll: true })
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

  // What the map draws attention to: a game of the open island, or an island
  // that shares games with it. With none open, any island.
  const target = pointed?.map === map ? pointed.target : selected === null ? null : { game: selected }
  const game = target && 'game' in target ? target.game : null
  const isThere = game !== null && into !== null && byId.get(game)!.genres.includes(into)
  const gameId = isThere ? game : null
  const one = gameId === null ? undefined : byId.get(gameId)
  const aimed = target && 'island' in target && target.island !== into ? target.island : null
  const isBehind = useMemo(() => {
    const related = into === null ? null : relatedTo(map, into)
    return (index: number) => related !== null && index !== into && !related.has(index)
  }, [map, into])
  const picked = aimed === null || isBehind(aimed) ? null : aimed
  const around = useMemo(() => {
    const middle = into ?? picked
    return middle === null ? null : relatedTo(map, middle)
  }, [map, into, picked])

  // The island last pointed at on the map. It is kept after the pointer leaves,
  // so that only the covers that were showing fade out.
  const [lit, setLit] = useState<number | null>(null)
  if (into === null && picked !== null && picked !== lit) setLit(picked)

  const toneOf = (index: number) => {
    if (one) return one.genres.includes(index) ? 2 : 0
    return index === picked || index === into ? 2 : around?.has(index) ? 1 : 0
  }

  const quiet = useMemo(() => (into === null ? [] : linesOfGames(map.genres[into].games, into)), [map, into])
  const strong = useMemo(() => {
    if (into === null) return picked === null ? [] : linesOfGenre(map, picked)
    return quiet.filter(({ placed, to }) => (gameId === null ? to === picked : placed!.game.id === gameId))
  }, [map, quiet, gameId, picked, into])

  // Kept while the menu closes.
  const [menu, setMenu] = useState<IslandMenuRequest | null>(null)
  const held = menu && genres[menu.index]

  // The covers wait until after the first render: there are hundreds of them,
  // still hidden, and they have to be ready when an island shows them.
  const withCovers = useDeferredValue(true, into !== null)
  const allCovers = into === null && detail === 3
  const large = cover * at.scale >= (phone ? 20 : 24)

  return (
    <>
      <div
        className="absolute inset-0"
        onPointerDownCapture={(event) => {
          touched.current = event.pointerType !== 'mouse'
        }}
        // Not as the pointer enters: an island may have moved under a pointer
        // that is still.
        onPointerMove={(event) => {
          if (event.pointerType === 'mouse' && event.buttons === 0) point(targetOf(event))
        }}
        onPointerLeave={() => point(null)}
        onFocus={(event) => {
          const target = targetOf(event)
          if (!target || !event.target.matches(':focus-visible')) return
          point(target)
          // The focus may have moved to something that is off the screen.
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
            // Not for the Enter key, which opens the game at once.
            if (touched.current && event.detail > 0 && target.game !== selected) setChosen({ game: target.game, intoId })
            else onOpenGame(byId.get(target.game)!.game)
          } else if (target && target.island !== into) onEnter(genres[target.island].genre.slug)
          else if (selected !== null) setChosen(null)
          else if (!target) leave()
        }}
      >
        <div className={`absolute inset-0 ${phone ? '' : 'genre-map-edges'}`}>
          <div ref={sceneRef} data-entering={base === first || undefined} className="absolute top-0 left-0 isolate size-0 origin-top-left">
            <ul ref={islandsRef} aria-label="Genres">
              {genres.map((entry, index) => {
                const games = index === into ? entry.games : entry.main
                const isLit = lit !== null && games.some(({ genres }) => genres.includes(lit))
                const isNear = isInSight(circles[index], at, room, Math.max(room.width, room.height) / 2)
                const shows = withCovers && (into === null ? (allCovers && isNear) || (picked !== null && isLit) : index === into)
                // On the islands of other genres, the games that have the genre
                // pointed at stand out.
                const marks = picked !== null && picked !== index && games.some(({ genres }) => genres.includes(picked))
                return (
                  <Island
                    key={entry.genre.id}
                    entry={entry}
                    genres={genres}
                    index={index}
                    onMenu={setMenu}
                    r={circles[index].r}
                    home={homes[index]}
                    places={index === into ? scene!.places : base.places[index]}
                    cover={cover}
                    scale={at.scale}
                    enterAt={entersAt(index)}
                    open={index === into}
                    empty={into === null && entry.main.length === 0}
                    tone={toneOf(index)}
                    behind={isBehind(index)}
                    aimed={aimed === index}
                    overLines={into === null && toneOf(index) === 0}
                    moves={opened.includes(index)}
                    covers={!shows ? 'none' : index === into && large ? 'pressable' : 'seen'}
                    withCovers={withCovers}
                    only={allCovers || index === into || !isLit ? null : lit}
                    dimmed={into === null && picked !== null && picked !== index && !marks}
                    genreMarked={marks ? picked : null}
                    gameMarked={index === into ? gameId : null}
                    sharp={cover * at.scale * window.devicePixelRatio > 200 && isInSight(circles[index], at, room)}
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
                const tone = toneOf(index)
                const shown = scene
                  ? around!.has(index) || (index === into && !phone)
                  : !phone ||
                    tone > 0 ||
                    detail > 1 ||
                    // Nothing else would tell it from the others.
                    (detail === 1 && !entry.genre.icon) ||
                    Math.max(1, entry.main.length) * (detail === 1 ? 4 : 2.5) >= mostGames
                return (
                  <IslandName
                    key={entry.genre.id}
                    entry={entry}
                    index={index}
                    onMenu={setMenu}
                    shown={shown}
                    goes={scene !== null && !shown}
                    strong={tone === 2}
                    scale={nameScaleAt(at.scale)}
                    enterAt={entersAt(index)}
                  />
                )
              })}
              {aimed !== null && isBehind(aimed) && (
                <IslandName key={`behind-${aimed}`} entry={genres[aimed]} index={aimed} onMenu={setMenu} at={circles[aimed]} scale={nameScaleAt(at.scale)} shown strong />
              )}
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

/** Whether a circle is on screen, or less than `margin` pixels away. */
function isInSight({ x, y, r }: Circle, view: View, room: Size, margin = 0): boolean {
  const [left, top, size] = [view.x + x * view.scale, view.y + y * view.scale, r * view.scale + margin]
  return left > -size && left < room.width + size && top > -size && top < room.height + size
}
