/** What the genre map shows, and where: all of it, or an open island with
 * the genres it shares games with around it. */

import type { Lookup } from '../types/lookup'
import type { GenreMapData, MapGame } from './genreMap'
import {
  areaOf,
  around,
  gatherIslands,
  placeIslands,
  settleCovers,
  widthLike,
  type Circle,
  type Island,
  type Point,
  type Scene,
} from './genreMapLayout'

export interface Size {
  width: number
  height: number
}

/** The space between islands, and around the map. */
const GAP = 9
export const MARGIN = 16

/** The least scale that layOut aims for on a computer: the names of the map,
 * which are all there, are 11 pixels high then. */
const LEAST_FIT = 11 / 12
/** The least scale at which the names can still be read. */
const LEAST_READ = 9 / 12
/** The least `size` that layOut gives the islands to keep the names
 * readable. */
const LEAST_SIZE = 0.5

/** The places of some games on an island, by their ids: from its middle, in
 * widths of a cover. */
export type Places = Map<number, Point>

/** The places of the islands on the map, and of the games on them. */
export interface Base extends Size {
  islands: Island[]
  circles: Circle[]
  places: Places[]
  /** The width of a cover with the space around it: the same on all the
   * islands. */
  cover: number
}

interface OpenScene extends Scene {
  /** The scale at which it fits the screen, and its middle. */
  scale: number
  middle: Point
  cover: number
  /** Of the games on the open island. */
  places: Places
}

/** The scale at which all of the map is in view. */
export const fitOf = ({ width, height }: Size, room: Size) => Math.min(room.width / width, room.height / height, 1.5)

/** The scale of the map at first: all of it on a computer, unless nobody could
 * read its names then. */
export function startOf(base: Base, room: Size, phone: boolean): number {
  const fit = fitOf(base, room)
  if (phone) return Math.max(1, fit)
  return fit < LEAST_READ ? LEAST_FIT : fit
}

export function layOut(map: GenreMapData, room: Size, phone: boolean): Base {
  if (phone) return withGames(map, groundAt(map, 1.25, room, phone), 1.25)
  // On a computer, the islands are as large as they can be for the map to fit.
  const inner = innerOf(room)
  let size = largest(0.6, 1.5, (size) => areaOf(islandsAt(map, size), GAP) < inner.width * inner.height)
  let ground = groundAt(map, size, room, phone)
  // That is an estimate, and its names may still be too small.
  for (let more = 3; more > 0 && size > LEAST_SIZE && fitOf(ground, room) < LEAST_FIT; more--) {
    size = Math.max(LEAST_SIZE, size * (fitOf(ground, room) / LEAST_FIT) ** 2)
    ground = groundAt(map, size, room, phone)
  }
  return withGames(map, ground, size)
}

const innerOf = (room: Size): Size => ({ width: room.width - MARGIN * 2, height: room.height - MARGIN * 2 })

/** The width of a cover, and the radius of the smallest island, on a map of
 * size 1. */
const COVER = 14
const SMALLEST = 18

/** Roughly the radius that some games take on an island, in widths of a
 * cover. */
const radiusOf = (games: number) => 0.64 * Math.sqrt(games) + 0.18

/** As large as their games need. */
const islandsAt = ({ genres }: GenreMapData, size: number): Island[] =>
  genres.map(({ genre, main }) => ({ r: Math.max(SMALLEST, radiusOf(main.length) * COVER) * size, label: labelWidth(genre) }))

/** The map without its games. */
type Ground = Omit<Base, 'places' | 'cover'>

function groundAt(map: GenreMapData, size: number, room: Size, phone: boolean): Ground {
  const inner = innerOf(room)
  const islands = islandsAt(map, size)
  const across = phone ? widthLike(islands, GAP, inner) : Math.sqrt((areaOf(islands, GAP) * inner.width) / inner.height)
  const placed = placeIslands(islands, map.ties, across, GAP)
  const { left, top, right, bottom } = around(placed, islands)
  const circles = placed.map(({ x, y, r }) => ({ x: x - left + MARGIN, y: y - top + MARGIN, r }))
  return { islands, circles, width: right - left + MARGIN * 2, height: bottom - top + MARGIN * 2 }
}

function withGames({ genres }: GenreMapData, ground: Ground, size: number): Base {
  const { circles } = ground
  const arranged = genres.map(({ main }, index) => arrange(main, index, circles))
  return {
    ...ground,
    places: arranged.map(({ places }) => places),
    cover: Math.min(COVER * size, ...arranged.map(({ r }, index) => circles[index].r / r)),
  }
}

/** Places games on an island, those with another genre on the side of its
 * island. `r` is the radius they take, in widths of a cover. */
function arrange(games: MapGame[], island: number, circles: Circle[], toEdge = false): { places: Places; r: number } {
  const { x, y } = circles[island]
  const { places, r } = settleCovers(
    games.map(({ game, genres }) => {
      const other = circles[genres.find((genre) => genre !== island) ?? -1]
      return { seed: game.id, toward: other ? Math.atan2(other.y - y, other.x - x) : null }
    }),
    toEdge,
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
export function relatedTo({ ties }: GenreMapData, index: number): Map<number, number> {
  return new Map(ties.flatMap(({ a, b, count }) => (a === index ? [[b, count]] : b === index ? [[a, count]] : [])))
}

/** An open island: larger, with those it shares games with around it, and the
 * rest of the map behind. On a phone its name is the title of the page. */
export function openIsland(map: GenreMapData, base: Base, into: number, room: Size, phone: boolean): OpenScene {
  const small = phone || room.width < 480 || room.height < 400
  const related = relatedTo(map, into)
  const inner = innerOf(room)
  const { games } = map.genres[into]
  // Room between them for the lines of the games they share.
  const gap = small ? 18 : 34
  // The covers are as large as they can be for the islands to fit.
  const r = radiusOf(games.length)
  const islandsWith = (cover: number) =>
    base.islands.map(({ label }, index) =>
      index === into
        ? { label: phone ? 0 : label, r: Math.max(r * cover, small ? 40 : 52) }
        : { label, r: (small ? 16 : 20) + Math.sqrt(related.get(index) ?? 0) * 5 },
    )
  const shown = (islands: Island[]) => islands.filter((_, index) => index === into || related.has(index))
  const most = largest(14, small ? 60 : 76, (size) => areaOf(shown(islandsWith(size)), gap) < inner.width * inner.height)
  const scene = gatherIslands(islandsWith(most), base.circles, into, related, inner, room, gap)
  const inside = arrange(games, into, scene.circles, true)
  return {
    ...scene,
    cover: Math.min(most, scene.circles[into].r / inside.r),
    places: inside.places,
    scale: Math.max(LEAST_READ, Math.min(1, inner.width / (scene.right - scene.left), inner.height / (scene.bottom - scene.top))),
    middle: { x: (scene.left + scene.right) / 2, y: (scene.top + scene.bottom) / 2 },
  }
}

const context = document.createElement('canvas').getContext('2d')!

/** The greatest width of a name, in pixels: a longer one is cut short. */
export const NAME_MOST = 150

/** The width of a genre's name. */
function labelWidth(genre: Lookup): number {
  context.font = "500 12px 'Figtree Variable', sans-serif"
  return Math.min(context.measureText(genre.name).width + 2, NAME_MOST)
}
