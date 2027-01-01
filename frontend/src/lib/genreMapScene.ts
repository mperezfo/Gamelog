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

/** The least scale of the map on a computer: its names, which are all there,
 * are 11 pixels high then. */
const LEAST_FIT = 11 / 12
/** The islands get no smaller than this for it. */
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

export interface OpenScene extends Scene {
  /** The scale at which it fits the screen, and its middle. */
  scale: number
  middle: Point
  cover: number
  /** Of the islands whose games are not where they are on the map. */
  places: Map<number, Places>
  /** The games of other islands that are on the open one. */
  guests: MapGame[]
}

/** The scale at which all of the map is in view. */
export const fitOf = (base: Base, room: Size) => Math.min(room.width / base.width, room.height / base.height, 1.5)

export function layOut(map: GenreMapData, room: Size, phone: boolean): Base {
  if (phone) return layOutAt(map, 1.25, room, phone)
  // On a computer, as large as they can be for the map to fit.
  const inner = innerOf(room)
  let size = largest(0.6, 1.5, (size) => areaOf(islandsAt(map, size), GAP) < inner.width * inner.height)
  let base = layOutAt(map, size, room, phone)
  // That is an estimate, and its names may still be too small.
  for (let more = 3; more > 0 && size > LEAST_SIZE && fitOf(base, room) < LEAST_FIT; more--) {
    size = Math.max(LEAST_SIZE, size * (fitOf(base, room) / LEAST_FIT) ** 2)
    base = layOutAt(map, size, room, phone)
  }
  return base
}

const innerOf = (room: Size): Size => ({ width: room.width - MARGIN * 2, height: room.height - MARGIN * 2 })

/** The width of a cover, and the radius of the smallest island, on a map of
 * size 1. */
const COVER = 14
const SMALLEST = 18

/** As large as the games of each genre would need, on it or on others. */
const islandsAt = ({ genres }: GenreMapData, size: number): Island[] =>
  genres.map(({ genre, count }) => ({
    r: Math.max(SMALLEST, (0.64 * Math.sqrt(count) + 0.18) * COVER) * size,
    label: labelWidth(genre),
  }))

function layOutAt(map: GenreMapData, size: number, room: Size, phone: boolean): Base {
  const inner = innerOf(room)
  const islands = islandsAt(map, size)
  const across = phone ? widthLike(islands, GAP, inner) : Math.sqrt((areaOf(islands, GAP) * inner.width) / inner.height)
  const laid = placeIslands(islands, map.ties, across, GAP)
  const { left, top, right, bottom } = around(laid.circles, islands)
  const circles = laid.circles.map(({ x, y, r }) => ({ x: x - left + MARGIN, y: y - top + MARGIN, r }))
  const arranged = map.genres.map(({ games }, index) => arrange(games, index, circles))
  return {
    islands,
    circles,
    width: right - left + MARGIN * 2,
    height: bottom - top + MARGIN * 2,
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
 * rest of the map in the background. With `all`, it has all the games of its
 * genre, and there are none on the others. Otherwise each game stays on the
 * island of its main genre. */
export function openIsland(map: GenreMapData, base: Base, into: number, room: Size, phone: boolean, all: boolean): OpenScene {
  const related = relatedTo(map, into)
  const inner = innerOf(room)
  // Room between them for the lines of the games they share.
  const gap = phone ? 18 : 34
  const own = map.genres[into].games
  const guests = all ? map.genres.flatMap(({ games }, index) => (index === into ? [] : games.filter(({ genres }) => genres.includes(into)))) : []
  const shared = new Map(
    all
      ? []
      : [...related.keys()].map((index) => {
          const games = map.genres[index].games.filter(({ genres }) => genres.includes(into))
          return [index, arrange(games, index, base.circles)] as const
        }),
  )
  // The covers are as large as they can be for the islands to fit.
  const { r } = arrange([...own, ...guests], into, base.circles)
  const islandsWith = (cover: number) =>
    base.islands.map(({ label }, index) => {
      if (index === into) return { label: phone ? 0 : label, r: Math.max(r * cover, phone ? 40 : 52) }
      const games = shared.get(index)
      return { label, r: Math.max((phone ? 16 : 20) + Math.sqrt(related.get(index) ?? 0) * 5, games?.places.size ? games.r * cover : 0) }
    })
  const shown = (islands: Island[]) => islands.filter((_, index) => index === into || related.has(index))
  const most = largest(14, phone ? 60 : 76, (size) => areaOf(shown(islandsWith(size)), gap) < inner.width * inner.height)
  const scene = gatherIslands(islandsWith(most), base.circles, into, related, inner, room, gap)
  const inside = arrange([...own, ...guests], into, scene.circles, true)
  return {
    ...scene,
    cover: Math.min(most, scene.circles[into].r / inside.r),
    guests,
    places: new Map([
      // The games that are not shown there keep a place, to fade out in.
      ...[...shared].map(([index, { places }]) => [index, new Map([...base.places[index], ...places])] as const),
      [into, inside.places],
    ]),
    scale: Math.min(1, inner.width / (scene.right - scene.left), inner.height / (scene.bottom - scene.top)),
    middle: { x: (scene.left + scene.right) / 2, y: (scene.top + scene.bottom) / 2 },
  }
}

const context = document.createElement('canvas').getContext('2d')!

/** The width of a genre's name. */
function labelWidth(genre: Lookup): number {
  context.font = '500 12px Figtree, sans-serif'
  return context.measureText(genre.name).width + 2
}
