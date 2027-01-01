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

/** The places of some covers on an island, by the id of their games, and the
 * radius of that island in widths of a cover. */
export interface Arrangement {
  places: Map<number, Point>
  r: number
}

/** The places of the islands on the map, and of the games on them. */
export interface Base extends Size {
  islands: Island[]
  circles: Circle[]
  arrangements: Arrangement[]
}

interface OpenScene extends Scene {
  /** The scale at which it fits the screen, and its middle. */
  scale: number
  middle: Point
  /** Of the islands whose games are not where they are on the map: the open
   * one, and those around it. */
  arrangements: Map<number, Arrangement>
}

/** The scale at which all of the map is in view. */
export const fitOf = (base: Base, room: Size) => Math.min(room.width / base.width, room.height / base.height, 1.5)

export function layOut(map: GenreMapData, room: Size, phone: boolean): Base {
  if (phone) return layOutAt(map, 1.25, room, phone)
  // On a computer, as large as they can be for the map to fit.
  const inner = innerOf(room)
  const size = largest(0.6, 1.5, (size) => areaOf(islandsAt(map, size), GAP) < inner.width * inner.height)
  const base = layOutAt(map, size, room, phone)
  const fit = fitOf(base, room)
  // That is an estimate, and its names may still be too small.
  return fit < LEAST_FIT ? layOutAt(map, Math.max(0.5, size * (fit / LEAST_FIT) ** 2), room, phone) : base
}

const innerOf = (room: Size): Size => ({ width: room.width - MARGIN * 2, height: room.height - MARGIN * 2 })

const islandsAt = ({ genres }: GenreMapData, size: number): Island[] =>
  genres.map(({ genre, count }) => ({ r: (14 + Math.sqrt(count) * 5) * size, label: labelWidth(genre) }))

function layOutAt(map: GenreMapData, size: number, room: Size, phone: boolean): Base {
  const inner = innerOf(room)
  const islands = islandsAt(map, size)
  const across = phone ? widthLike(islands, GAP, inner) : Math.sqrt((areaOf(islands, GAP) * inner.width) / inner.height)
  const laid = placeIslands(islands, map.ties, across, GAP)
  const { left, top, right, bottom } = around(laid.circles, islands)
  const circles = laid.circles.map(({ x, y, r }) => ({ x: x - left + MARGIN, y: y - top + MARGIN, r }))
  return {
    islands,
    circles,
    width: right - left + MARGIN * 2,
    height: bottom - top + MARGIN * 2,
    arrangements: map.genres.map(({ games }, index) => arrange(games, index, circles)),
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
export function relatedTo({ ties }: GenreMapData, index: number): Map<number, number> {
  return new Map(ties.flatMap(({ a, b, count }) => (a === index ? [[b, count]] : b === index ? [[a, count]] : [])))
}

/** An open island: larger, with those it shares games with around it, and
 * only those games on them. The other islands stay in the background. */
export function openIsland(map: GenreMapData, base: Base, into: number, room: Size, phone: boolean): OpenScene {
  const related = relatedTo(map, into)
  const inner = innerOf(room)
  // Room between them for the lines of the games they share.
  const gap = phone ? 18 : 34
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
  const cover = largest(14, phone ? 60 : 76, (size) => areaOf(shown(islandsWith(size)), gap) < inner.width * inner.height)
  const scene = gatherIslands(islandsWith(cover), base.circles, into, related, inner, room, gap)
  // The games that are not shown there keep a place, to fade out in.
  arrangements.forEach(({ places, r }, index) => {
    arrangements.set(index, { places: new Map([...base.arrangements[index].places, ...places]), r })
  })
  arrangements.set(into, arrange(map.genres[into].games, into, scene.circles))
  return {
    ...scene,
    arrangements,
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
