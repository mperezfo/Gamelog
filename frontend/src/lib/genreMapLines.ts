/** The lines on the genre map that join games with their other genres. */

import type { GenreMapData, MapGame } from './genreMap'
import type { Circle, Point } from './genreMapLayout'

/** A line from one island to another. */
export interface Line {
  from: number
  to: number
  /** The game it is of, which it starts at. */
  placed: MapGame | null
  /** How many games it stands for. */
  count: number
}

/** A line from each game to each of its other genres. Games are on the island
 * of their main genre, unless `from` says where they are. */
export const linesOfGames = (games: MapGame[], from?: number): Line[] =>
  games.flatMap((placed) =>
    placed.genres.filter((to) => to !== (from ?? placed.genres[0])).map((to) => ({ from: from ?? placed.genres[0], to, placed, count: 1 })),
  )

/** A line from a genre to each of those it shares games with. */
export const linesOfGenre = ({ ties }: GenreMapData, from: number): Line[] =>
  ties.flatMap(({ a, b, count }) => (a === from ? [{ from, to: b, placed: null, count }] : b === from ? [{ from, to: a, placed: null, count }] : []))

/** How far lines go to the side to keep away from an island in their way, as
 * a share of their length. */
const BENDS = [0, 0.22, -0.22, 0.45, -0.45]

export interface Path {
  key: string
  to: number
  d: string
  count: number
}

/** Lines between the same two islands go together, and fan out where they
 * arrive. */
export function pathsOf(
  lines: Line[],
  circles: Circle[],
  isBehind: (index: number) => boolean,
  coverAt: (placed: MapGame) => Point,
): Path[] {
  const bundles = new Map<string, Line[]>()
  for (const line of lines) {
    const key = `${line.from}:${line.to}`
    bundles.set(key, [...(bundles.get(key) ?? []), line])
  }
  return [...bundles.values()].flatMap((bundle) => {
    const { from, to } = bundle[0]
    const [source, target] = [circles[from], circles[to]]
    const way = Math.atan2(target.y - source.y, target.x - source.x)
    const edge = { x: source.x + Math.cos(way) * source.r, y: source.y + Math.sin(way) * source.r }
    const starts = bundle.map(({ placed, count }) => ({ id: placed?.game.id, count, at: placed ? coverAt(placed) : edge }))
    const middle = {
      x: starts.reduce((sum, { at }) => sum + at.x, 0) / starts.length,
      y: starts.reduce((sum, { at }) => sum + at.y, 0) / starts.length,
    }
    const facing = Math.atan2(middle.y - target.y, middle.x - target.x)
    // How far to the side of the way between both each one starts.
    const aside = ({ x, y }: Point) => (y - target.y) * Math.cos(facing) - (x - target.x) * Math.sin(facing)
    const ends = starts.toSorted((a, b) => aside(a.at) - aside(b.at))
    const fan = Math.min(0.24 * (ends.length - 1), 1.3)
    const endAt = (rank: number): Point & { angle: number } => {
      const angle = facing + (ends.length > 1 ? rank / (ends.length - 1) - 0.5 : 0) * fan
      return { angle, x: target.x + Math.cos(angle) * target.r, y: target.y + Math.sin(angle) * target.r }
    }
    const others = circles.filter((_, index) => index !== from && index !== to && !isBehind(index))
    const bend = BENDS.map((value) => ({ value, cost: inTheWay(curve(middle, endAt((ends.length - 1) / 2), value), others) + Math.abs(value) * 20 }))
      .reduce((best, next) => (next.cost < best.cost ? next : best)).value
    return ends.map(({ id, count, at }, rank) => {
      const [a, b, c, d] = curve(at, endAt(rank), bend)
      const point = ({ x, y }: Point) => `${x.toFixed(1)} ${y.toFixed(1)}`
      return { key: `${id ?? from}:${to}`, to, count, d: `M${point(a)}C${point(b)} ${point(c)} ${point(d)}` }
    })
  })
}

type Curve = [Point, Point, Point, Point]

/** A curve that arrives straight at the middle of the island it goes to. */
function curve(from: Point, to: Point & { angle: number }, bend: number): Curve {
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  const length = Math.hypot(dx, dy)
  return [
    from,
    { x: from.x + dx * 0.35 - dy * bend, y: from.y + dy * 0.35 + dx * bend },
    { x: to.x + Math.cos(to.angle) * length * 0.4 - dy * bend, y: to.y + Math.sin(to.angle) * length * 0.4 + dx * bend },
    to,
  ]
}

/** How much of a curve is over some islands. */
function inTheWay([a, b, c, d]: Curve, islands: Circle[]): number {
  let sum = 0
  for (let t = 0.1; t < 1; t += 0.1) {
    const u = 1 - t
    const along = (key: keyof Point) => u ** 3 * a[key] + 3 * u * u * t * b[key] + 3 * u * t * t * c[key] + t ** 3 * d[key]
    const [x, y] = [along('x'), along('y')]
    for (const island of islands) sum += Math.max(0, island.r + 5 - Math.hypot(island.x - x, island.y - y))
  }
  return sum
}
