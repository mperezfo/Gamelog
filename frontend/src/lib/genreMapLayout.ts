/** Where everything goes on the genre map: the islands, as near as possible
 * to those they share games with, and the games on each one. */

import type { GenreTie, MapGame } from './genreMap'

export interface Point {
  x: number
  y: number
}

export interface Circle extends Point {
  r: number
}

/** An island to find a place for: its radius, and the width of its name. The
 * name goes above the island. */
export interface Island {
  r: number
  label: number
}

/** The height of a name, and the gap between it and the island below it. */
export const LABEL_HEIGHT = 15
export const LABEL_GAP = 3

/** The angle between one seed of a sunflower and the next, which spreads
 * points evenly over a circle. */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))

/** The number of attempts, each from a different starting layout. The best
 * one is kept. */
const STARTS = 3
const STEPS = 460
/** The last steps only push apart what is still too close. */
const SETTLING_STEPS = 140

interface Pull {
  a: number
  b: number
  /** From 0 to 1. */
  strength: number
}

/**
 * Places the islands on a map `width` pixels wide, with no island or name over
 * another. The same islands always end up in the same places.
 *
 * The islands start spread over the map, trade places until those that share
 * games are close, and then pull each other closer and push each other apart
 * in small steps, like springs.
 */
export function placeIslands(islands: Island[], ties: GenreTie[], width: number, gap: number): { circles: Circle[]; height: number } {
  const pulls = ties.map(({ a, b, count }) => ({ a, b, strength: Math.min(1, 0.4 + count * 0.12) }))
  let best: ReturnType<typeof attempt> | null = null
  for (let start = 0; start < STARTS; start++) {
    const next = attempt(islands, pulls, width, gap, start)
    if (!best || next.cost < best.cost) best = next
  }
  return { circles: best!.circles, height: best!.height }
}

function attempt(islands: Island[], pulls: Pull[], width: number, gap: number, start: number) {
  const area = islands.reduce((sum, { r, label }) => sum + Math.PI * (r + gap / 2) ** 2 + label * LABEL_HEIGHT, 0)
  // Circles and names leave gaps between them.
  const tall = (area * 1.6) / width

  // The ones with the most ties start in the middle.
  const ties = islands.map((_, index) => pulls.filter(({ a, b }) => a === index || b === index).length)
  const order = islands.map((_, index) => index).sort((a, b) => ties[b] - ties[a] || a - b)
  const p: Circle[] = new Array(islands.length)
  order.forEach((index, rank) => {
    const distance = Math.sqrt((rank + 0.5) / islands.length) / 2
    const angle = rank * GOLDEN_ANGLE + start * 1.1
    p[index] = { x: width / 2 + Math.cos(angle) * distance * width, y: Math.sin(angle) * distance * tall, r: islands[index].r }
  })
  tradePlaces(p, pulls)

  const half = islands.map(({ r, label }) => Math.max(r, label / 2) + 1)
  // Moves two islands apart by (dx, dy) in total. The smaller one moves
  // further.
  const push = (i: number, j: number, dx: number, dy: number) => {
    const share = (p[j].r + 8) / (p[i].r + p[j].r + 16)
    p[i].x -= dx * share
    p[i].y -= dy * share
    p[j].x += dx * (1 - share)
    p[j].y += dy * (1 - share)
  }
  // Pushes two islands apart if the name of `i` is too close to the circle of
  // `j`.
  const pushOffName = (i: number, j: number) => {
    const y = p[i].y - p[i].r - LABEL_GAP - LABEL_HEIGHT / 2
    const nearX = Math.max(p[i].x - islands[i].label / 2, Math.min(p[j].x, p[i].x + islands[i].label / 2))
    const nearY = Math.max(y - LABEL_HEIGHT / 2, Math.min(p[j].y, y + LABEL_HEIGHT / 2))
    const dx = p[j].x - nearX
    const dy = p[j].y - nearY || (p[j].y < p[i].y ? -0.01 : 0.01)
    const distance = Math.hypot(dx, dy)
    const over = p[j].r + 3 - distance
    if (over > 0) push(i, j, (dx / distance) * over * 0.6, (dy / distance) * over * 0.6)
  }

  for (let step = 0; step < STEPS; step++) {
    const heat = Math.max(1 - step / (STEPS - SETTLING_STEPS), 0)
    if (heat > 0) {
      for (const { a, b, strength } of pulls) {
        const [dx, dy] = [p[b].x - p[a].x, p[b].y - p[a].y]
        const distance = Math.hypot(dx, dy) || 1
        const apart = distance - (p[a].r + p[b].r + 8)
        if (apart <= 0) continue
        const by = (heat * 0.07 * strength * apart) / distance
        push(a, b, -dx * by, -dy * by)
      }
      for (const point of p) {
        point.x -= (point.x - width / 2) * 0.001 * heat
        point.y -= point.y * 0.003 * heat
      }
    }
    for (let i = 0; i < p.length; i++) {
      for (let j = i + 1; j < p.length; j++) {
        const [dx, dy] = [p[j].x - p[i].x || 0.01, p[j].y - p[i].y || 0.01]
        if (Math.abs(dy) > p[i].r + p[j].r + 40 || Math.abs(dx) > half[i] + half[j] + gap) continue
        const distance = Math.hypot(dx, dy)
        const over = p[i].r + p[j].r + gap - distance
        if (over > 0) push(i, j, (dx / distance) * over * 0.7, (dy / distance) * over * 0.7)
        pushOffName(i, j)
        pushOffName(j, i)
        const wide = (islands[i].label + islands[j].label) / 2 + 6 - Math.abs(p[j].x - p[i].x)
        const deep = LABEL_HEIGHT + 1 - Math.abs(p[j].y - p[j].r - p[i].y + p[i].r)
        if (wide > 0 && deep > 0) {
          if (deep < wide) push(i, j, 0, (p[j].y - p[j].r > p[i].y - p[i].r ? deep : -deep) * 0.6)
          else push(i, j, (p[j].x > p[i].x ? wide : -wide) * 0.6, 0)
        }
      }
    }
    p.forEach((point, index) => {
      point.x = Math.max(half[index], Math.min(width - half[index], point.x))
    })
  }
  separate(p, islands, gap / 2)

  const top = Math.min(...p.map(({ y, r }) => y - r - LABEL_GAP - LABEL_HEIGHT))
  const bottom = Math.max(...p.map(({ y, r }) => y + r))
  const height = Math.ceil(bottom - top + 6)
  // The lower the cost, the better. A short map with short ties has a low cost.
  let cost = height * 1.5
  for (const { a, b, strength } of pulls) {
    cost += Math.max(0, Math.hypot(p[a].x - p[b].x, p[a].y - p[b].y) - p[a].r - p[b].r) * strength * 0.6
  }
  return { circles: p.map(({ x, y, r }) => ({ x, y: y - top + 3, r })), height, cost }
}

/** Swaps pairs of islands for as long as that makes their ties shorter. */
function tradePlaces(p: Circle[], pulls: Pull[]) {
  const own = p.map((_, index) => pulls.filter(({ a, b }) => a === index || b === index))
  const length = (index: number) =>
    own[index].reduce((sum, { a, b, strength }) => sum + Math.hypot(p[a].x - p[b].x, p[a].y - p[b].y) * (0.6 + strength), 0)
  const swap = (i: number, j: number) => {
    ;[p[i].x, p[j].x, p[i].y, p[j].y] = [p[j].x, p[i].x, p[j].y, p[i].y]
  }
  for (let round = 0; round < 12; round++) {
    let better = false
    for (let i = 0; i < p.length; i++) {
      for (let j = i + 1; j < p.length; j++) {
        if (own[i].length === 0 && own[j].length === 0) continue
        const before = length(i) + length(j)
        swap(i, j)
        if (length(i) + length(j) < before - 0.01) better = true
        else swap(i, j)
      }
    }
    if (!better) break
  }
}

/** Moves any island that still overlaps another one, or its name, up or down,
 * away from the middle. Where there is little room, pushing the islands
 * apart leaves a few overlaps. */
function separate(p: Circle[], islands: Island[], gap: number) {
  const nameOver = (i: number, j: number) => {
    const bottom = p[i].y - p[i].r - LABEL_GAP
    const dx = Math.max(Math.abs(p[j].x - p[i].x) - islands[i].label / 2, 0)
    const dy = Math.max(bottom - LABEL_HEIGHT - p[j].y, p[j].y - bottom, 0)
    return Math.hypot(dx, dy) < p[j].r + 1
  }
  const over = (i: number, j: number) =>
    Math.hypot(p[i].x - p[j].x, p[i].y - p[j].y) < p[i].r + p[j].r + gap ||
    nameOver(i, j) ||
    nameOver(j, i) ||
    (Math.abs(p[i].x - p[j].x) < (islands[i].label + islands[j].label) / 2 + 3 &&
      Math.abs(p[i].y - p[i].r - p[j].y + p[j].r) < LABEL_HEIGHT)
  const middle = p.reduce((sum, { y }) => sum + y, 0) / p.length
  const order = p.map((_, index) => index).sort((a, b) => Math.abs(p[a].y - middle) - Math.abs(p[b].y - middle) || a - b)
  order.forEach((index, rank) => {
    const by = p[index].y < middle ? -1 : 1
    const placed = order.slice(0, rank)
    while (placed.some((other) => over(index, other))) p[index].y += by
  })
}

const ROW = 0.95
const packed = new Map<number, { places: Point[]; r: number }>()

/** Places for `count` circles one unit wide, in rows like bricks. It tries
 * several points as the middle, takes the places nearest to each one, and
 * keeps the result that fits in the smallest circle. */
function pack(count: number): { places: Point[]; r: number } {
  const known = packed.get(count)
  if (known) return known
  const reach = Math.ceil(Math.sqrt(count)) + 2
  let best: { places: Point[]; r: number } | null = null
  for (const [mx, my] of [[0, 0], [0.5, 0], [0.5, ROW * 0.35], [0, ROW * 0.5], [0.25, ROW * 0.5]]) {
    const places: Point[] = []
    for (let row = -reach; row <= reach; row++) {
      for (let column = -reach; column <= reach; column++) {
        places.push({ x: column + (row % 2 === 0 ? 0 : 0.5) - mx, y: row * ROW - my })
      }
    }
    places.sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y) || a.y - b.y || a.x - b.x)
    places.length = count
    const r = Math.max(...places.map(({ x, y }) => Math.hypot(x, y))) + 0.5
    if (!best || r < best.r - 0.001) best = { places, r }
  }
  packed.set(count, best!)
  return best!
}

/** The radius of an island with `count` games, where each game is one unit
 * wide. */
export function radiusFor(count: number): number {
  return count === 0 ? 0.6 : pack(count).r + 0.15
}

/** Where each game goes on its island, in units from the middle of the
 * island. A game with other genres goes on the side that faces the islands
 * of those genres. */
export function placeGames(games: MapGame[], island: number, circles: (Circle | undefined)[]): Point[] {
  const middle = circles[island]!
  const free = [...pack(games.length).places]
  const spots = new Array<Point>(games.length)
  const facing = games
    .map(({ genres }, index) => {
      const others = genres.flatMap((genre) => (genre === island ? [] : (circles[genre] ?? [])))
      const x = others.reduce((sum, other) => sum + other.x - middle.x, 0)
      const y = others.reduce((sum, other) => sum + other.y - middle.y, 0)
      return { index, angle: others.length > 0 ? Math.atan2(y, x) : null }
    })
    .sort((a, b) => Number(a.angle === null) - Number(b.angle === null))
  for (const { index, angle } of facing) {
    let best = 0
    if (angle !== null) {
      const along = ({ x, y }: Point) => x * Math.cos(angle) + y * Math.sin(angle)
      free.forEach((spot, place) => {
        if (along(spot) > along(free[best])) best = place
      })
    }
    spots[index] = free.splice(best, 1)[0]
  }
  return spots
}
