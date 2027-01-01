/** Where everything goes on the genre map: the islands, as near as possible
 * to those they share games with, and the games on each one. */

import type { GenreTie } from './genreMap'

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
export const LABEL_HEIGHT = 16
const LABEL_GAP = 3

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

const strengthOf = (sharedGames: number) => Math.min(1, 0.4 + sharedGames * 0.12)

/**
 * Places the islands on a map `width` pixels wide, with no island or name over
 * another. The same islands always end up in the same places.
 *
 * The islands start spread over the map, trade places until those that share
 * games are close, and then pull each other closer and push each other apart
 * in small steps, like springs.
 */
export function placeIslands(islands: Island[], ties: GenreTie[], width: number, gap: number): Circle[] {
  const pulls = ties.map(({ a, b, count }) => ({ a, b, strength: strengthOf(count) }))
  const tall = areaOf(islands, gap) / width
  let best: ReturnType<typeof attempt> | null = null
  for (let start = 0; start < STARTS; start++) {
    const next = attempt(islands, pulls, width, tall, gap, spread(islands, pulls, width, tall, start))
    if (!best || next.cost < best.cost) best = next
  }
  return best!.circles
}

/** Roughly the area of a map. Circles and names leave gaps between them. */
export function areaOf(islands: Island[], gap: number): number {
  return islands.reduce((sum, { r, label }) => sum + Math.PI * (r + gap / 2) ** 2 + label * LABEL_HEIGHT, 0) * 1.6
}

/** The width that gives a map the proportions of a screen. A map that would be
 * hardly wider than the screen gets the width of the screen, so as not to
 * scroll sideways for a few pixels. */
export function widthLike(islands: Island[], gap: number, screen: { width: number; height: number }): number {
  const width = Math.sqrt((areaOf(islands, gap) * screen.width) / screen.height)
  return width > screen.width * 1.2 ? width : screen.width
}

/** The functions that push the islands in `p` apart where they, or their names,
 * are too close. The first `held` islands stay where they are. */
function pusher(islands: Island[], p: Circle[], gap: number, held = 0) {
  const half = islands.map(({ r, label }) => Math.max(r, label / 2) + 1)
  // Moves two islands apart by (dx, dy) in total. The smaller one moves
  // further.
  const push = (i: number, j: number, dx: number, dy: number) => {
    if (i < held && j < held) return
    const share = i < held ? 0 : j < held ? 1 : (p[j].r + 8) / (p[i].r + p[j].r + 16)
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
  const pushAllApart = () => {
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
  }
  return { push, pushAllApart }
}

/** Starting places for the islands, all over the map. The ones with the most
 * ties start in the middle. */
function spread(islands: Island[], pulls: Pull[], width: number, tall: number, start: number): Circle[] {
  const ties = islands.map((_, index) => pulls.filter(({ a, b }) => a === index || b === index).length)
  const order = islands.map((_, index) => index).sort((a, b) => ties[b] - ties[a] || a - b)
  const p: Circle[] = new Array(islands.length)
  order.forEach((index, rank) => {
    const distance = Math.sqrt((rank + 0.5) / islands.length) / 2
    const angle = rank * GOLDEN_ANGLE + start * 1.1
    p[index] = { x: width / 2 + Math.cos(angle) * distance * width, y: Math.sin(angle) * distance * tall, r: islands[index].r }
  })
  tradePlaces(p, pulls)
  return p
}

/** Gives the map these proportions, width to height, without changing how
 * much room it takes. */
function stretch(p: Circle[], half: number[], proportions: number) {
  const left = Math.min(...p.map(({ x }, index) => x - half[index]))
  const right = Math.max(...p.map(({ x }, index) => x + half[index]))
  const top = Math.min(...p.map(({ y, r }) => y - r - LABEL_HEIGHT))
  const bottom = Math.max(...p.map(({ y, r }) => y + r))
  const by = Math.max(0.6, Math.min(1.6, Math.sqrt((proportions * (bottom - top)) / (right - left))))
  for (const point of p) {
    point.x = (left + right) / 2 + (point.x - (left + right) / 2) * by
    point.y = (top + bottom) / 2 + (point.y - (top + bottom) / 2) / by
  }
}

/** Moves the islands from where they start to where they fit, on a map
 * `width` pixels wide and about `tall` pixels high, or no higher if it is
 * `boxed`. */
function attempt(islands: Island[], pulls: Pull[], width: number, tall: number, gap: number, p: Circle[], boxed = false) {
  const half = islands.map(({ r, label }) => Math.max(r, label / 2) + 1)
  const { push, pushAllApart } = pusher(islands, p, gap)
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
    // Springs leave a round map. It is stretched to the proportions wanted
    // before the last steps, which only push the islands apart.
    if (step === STEPS - SETTLING_STEPS) stretch(p, half, width / tall)
    pushAllApart()
    p.forEach((point, index) => {
      point.x = Math.max(half[index], Math.min(width - half[index], point.x))
      if (!boxed) return
      const top = point.r + LABEL_GAP + LABEL_HEIGHT - tall / 2
      point.y = Math.max(top, Math.min(tall / 2 - point.r, point.y))
    })
  }
  separate(p, islands, gap / 2)

  const top = Math.min(...p.map(({ y, r }) => y - r - LABEL_GAP - LABEL_HEIGHT))
  const bottom = Math.max(...p.map(({ y, r }) => y + r))
  // The lower the cost, the better. A short map with short ties has a low cost.
  let cost = (bottom - top) * 1.5
  for (const { a, b, strength } of pulls) {
    cost += Math.max(0, Math.hypot(p[a].x - p[b].x, p[a].y - p[b].y) - p[a].r - p[b].r) * strength * 0.6
  }
  return { circles: p, cost }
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
  const nameOver = (i: number, j: number) => isOnName({ ...p[j], r: p[j].r + 1 }, p[i], islands[i].label)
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

/** The places of the islands while one of them is open. */
export interface Scene {
  circles: Circle[]
  /** What the open island and those around it take up, with their names. */
  left: number
  top: number
  right: number
  bottom: number
}

/** The part of the map that some islands take up. */
export function around(circles: Circle[], islands: Island[]): Omit<Scene, 'circles'> {
  const edges = circles.map(({ x, y, r }, index) => {
    const half = Math.max(r, islands[index].label / 2)
    return { left: x - half, top: y - r - LABEL_GAP - LABEL_HEIGHT, right: x + half, bottom: y + r }
  })
  return {
    left: Math.min(...edges.map(({ left }) => left)),
    top: Math.min(...edges.map(({ top }) => top)),
    right: Math.max(...edges.map(({ right }) => right)),
    bottom: Math.max(...edges.map(({ bottom }) => bottom)),
  }
}

/**
 * Brings the islands that share games with one of them around it: the more
 * games they share, the closer. Each goes on the side where it is on the map,
 * as far as the others leave room there.
 *
 * `islands` has the size of each while they are together, and `circles` where
 * it is on the map. `room` gives the proportions of the result. The island in
 * the middle stays where it is on the map. The others go behind, in a part of
 * the map as large as `view`.
 */
export function gatherIslands(
  islands: Island[],
  circles: Circle[],
  middle: number,
  related: Map<number, number>,
  room: { width: number; height: number },
  view: { width: number; height: number },
  gap: number,
): Scene {
  const from = circles[middle]
  const angleOf = (index: number) => Math.atan2(circles[index].y - from.y, circles[index].x - from.x)
  const order = [...related.keys()].sort((a, b) => angleOf(a) - angleOf(b))
  const shown = [middle, ...order]
  const own = shown.map((index) => islands[index])
  const width = Math.sqrt((areaOf(own, gap) * room.width) / room.height)
  const tall = (width * room.height) / room.width

  // All around it, in the same order as on the map, and turned as a whole to
  // be as near as possible to the side that each is on.
  const taken = order.map((index) => islands[index].r + gap)
  const all = taken.reduce((sum, part) => sum + part, 0)
  let before = 0
  const spots = taken.map((part) => {
    const spot = ((before + part / 2) / all) * Math.PI * 2
    before += part
    return spot
  })
  const turn = Math.atan2(
    order.reduce((sum, index, rank) => sum + Math.sin(angleOf(index) - spots[rank]), 0),
    order.reduce((sum, index, rank) => sum + Math.cos(angleOf(index) - spots[rank]), 0),
  )
  const most = Math.max(1, ...related.values())
  const p = shown.map((index, rank): Circle => {
    if (rank === 0) return { x: width / 2, y: 0, r: islands[index].r }
    const far = 1 - 0.4 * (related.get(index)! / most)
    return {
      x: width / 2 + (Math.cos(spots[rank - 1] + turn) * far * width) / 2,
      y: (Math.sin(spots[rank - 1] + turn) * far * tall) / 2,
      r: islands[index].r,
    }
  })
  const pulls = order.map((index, rank) => ({ a: 0, b: rank + 1, strength: strengthOf(related.get(index)!) }))
  const laid = attempt(own, pulls, width, tall, gap, p, true).circles

  const next = circles.map((circle) => ({ ...circle }))
  shown.forEach((index, rank) => {
    next[index] = { x: from.x + laid[rank].x - laid[0].x, y: from.y + laid[rank].y - laid[0].y, r: islands[index].r }
  })
  const front = shown.map((index) => next[index])
  const others = circles.map((_, index) => index).filter((index) => index !== middle && !related.has(index))
  const behind = placeBehind(own, front, others.map((index) => circles[index]), from, view, gap)
  others.forEach((index, rank) => {
    next[index] = behind[rank]
  })
  return { circles: next, ...around(front, own) }
}

/** How large the islands behind are at most and at least, relative to their
 * size on the map. */
const BEHIND = { most: 0.8, least: 0.35 }

/** Places the other islands around those in front, each on the side of the map
 * it comes from, in a part of the map as large as `room`. None is over
 * another: those that do not fit are cut off by its edges, or out of it. */
function placeBehind(front: Island[], placed: Circle[], others: Circle[], from: Circle, room: { width: number; height: number }, gap: number): Circle[] {
  const { left, top, right, bottom } = around(placed, front)
  const [x, y] = [(left + right) / 2, (top + bottom) / 2]
  const far = Math.max(1, ...others.map((circle) => Math.hypot(circle.x - from.x, circle.y - from.y)))
  const free = room.width * room.height - areaOf(front, gap / 2) / 1.3
  const size = Math.sqrt(Math.max(0, free) / areaOf(others.map(({ r }) => ({ r, label: 0 })), gap))
  const shrunk = Math.max(BEHIND.least, Math.min(BEHIND.most, size))
  const behind = others.map((circle): Circle => {
    const [dx, dy] = [circle.x - from.x, circle.y - from.y]
    const distance = Math.hypot(dx, dy) || 1
    const out = (0.55 + (0.45 * distance) / far) / distance
    return { x: x + dx * out * room.width * 0.5, y: y + dy * out * room.height * 0.5, r: circle.r * shrunk }
  })
  const p = [...placed, ...behind]
  const { pushAllApart } = pusher([...front, ...behind.map(({ r }) => ({ r, label: 0 }))], p, gap / 2, front.length)
  for (let step = 0; step < 90; step++) {
    pushAllApart()
    for (const circle of behind) {
      circle.x = Math.max(x - room.width / 2, Math.min(x + room.width / 2, circle.x))
      circle.y = Math.max(y - room.height / 2, Math.min(y + room.height / 2, circle.y))
    }
  }
  // Some are still caught between others: they go straight out to where there
  // is room.
  const settled = [...placed]
  const isOver = (circle: Circle) =>
    settled.some((other, index) => {
      return Math.hypot(circle.x - other.x, circle.y - other.y) < circle.r + other.r + 3 || (index < front.length && isOnName(circle, other, front[index].label))
    })
  for (const circle of behind.toSorted((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))) {
    const way = Math.atan2(circle.y - y, circle.x - x)
    while (isOver(circle)) {
      circle.x += Math.cos(way) * 4
      circle.y += Math.sin(way) * 4
    }
    settled.push(circle)
  }
  return behind
}

/** Whether a circle is on the name of an island. */
function isOnName(circle: Circle, island: Circle, label: number): boolean {
  const bottom = island.y - island.r - LABEL_GAP
  const dx = Math.max(Math.abs(circle.x - island.x) - label / 2, 0)
  const dy = Math.max(bottom - LABEL_HEIGHT - circle.y, circle.y - bottom, 0)
  return Math.hypot(dx, dy) < circle.r
}

/** A cover to place on an island: a number of its own, and the direction of the
 * island of the first other genre of the game, as an angle, if it has one. */
export interface Cover {
  seed: number
  toward: number | null
}

/** The largest gap that two covers side by side are made to keep, in widths of
 * a cover. */
const LOOSE = 0.14
/** How much of a circle the covers fill at best. */
const DENSEST = 0.82
/** For how many steps they are pulled to their sides, and how far in each. The
 * circle grows if they do not fit after that many. */
const PULL_STEPS = 60
const PULL = 0.05

/**
 * The places of some covers on an island, in units from its middle, where each
 * cover is one unit wide, and the radius of the circle they take.
 *
 * They settle like marbles in a bowl, which is as small as it can be. The ones
 * with another genre start, and so end, on the side of that genre's island.
 * With `toEdge` they also go as near to it as they can, and leave the middle to
 * the others. The same covers always settle in the same way.
 */
export function settleCovers(covers: Cover[], toEdge = false): { places: Point[]; r: number } {
  if (covers.length < 2) return { places: covers.map(() => ({ x: 0, y: 0 })), r: 0.5 }
  const wide = covers.map(({ seed }) => 1 + part(seed, 3) * LOOSE)
  let r = Math.max(1.02, Math.sqrt(wide.reduce((sum, width) => sum + width ** 2, 0) / DENSEST) / 2)
  const places = covers.map(({ seed, toward }) => {
    const angle = toward === null ? part(seed, 1) * Math.PI * 2 : toward + (part(seed, 1) - 0.5) * 1.2
    const distance = (r - 0.5) * (toward === null ? Math.sqrt(part(seed, 2)) * 0.7 : 0.75 + part(seed, 2) * 0.25)
    return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance }
  })
  const near = nearPairs(places)
  for (let step = 0; ; step++) {
    const pulling = toEdge && step < PULL_STEPS
    if (pulling) pullToSides(places, covers)
    const over = pushApart(places, wide, r, near())
    if (over < 0.03 && !pulling) return centred(places)
    if (step > PULL_STEPS) r *= 1.001
  }
}

/** The same places around the middle of the smallest circle that holds them,
 * and its radius. It is found by stepping towards the furthest one, less each
 * time. */
function centred(places: Point[]): { places: Point[]; r: number } {
  const middle = { x: 0, y: 0 }
  const from = ({ x, y }: Point) => Math.hypot(x - middle.x, y - middle.y)
  for (let step = 2; step < 120; step++) {
    const { x, y } = places.reduce((a, b) => (from(b) > from(a) ? b : a))
    middle.x += (x - middle.x) / step
    middle.y += (y - middle.y) / step
  }
  return { places: places.map(({ x, y }) => ({ x: x - middle.x, y: y - middle.y })), r: Math.max(...places.map(from)) + 0.5 }
}

/** One step of the covers towards the side they belong on, and of the others
 * to the middle. */
function pullToSides(places: Point[], covers: Cover[]) {
  covers.forEach(({ toward }, index) => {
    const point = places[index]
    point.x += toward === null ? -point.x * PULL : Math.cos(toward) * PULL
    point.y += toward === null ? -point.y * PULL : Math.sin(toward) * PULL
  })
}

/** How far apart two covers can be to count as near, in widths of a cover. */
const NEAR = 1.9

/** The pairs of covers that may come to touch, by their indexes: one after
 * another, as `[a, b, a, b]`. They are far fewer than all the possible pairs,
 * and are only looked for again once some cover has moved far enough for
 * another one to be near it. */
function nearPairs(p: Point[]): () => number[] {
  let pairs: number[] = []
  let from: Point[] = []
  const most = (NEAR - 1 - LOOSE) / 2
  return () => {
    if (from.length > 0 && p.every(({ x, y }, index) => Math.hypot(x - from[index].x, y - from[index].y) < most)) return pairs
    from = p.map(({ x, y }) => ({ x, y }))
    const cellOf = ({ x, y }: Point, dx = 0, dy = 0) => (Math.floor(x / NEAR) + dx) * 4096 + Math.floor(y / NEAR) + dy
    const cells = new Map<number, number[]>()
    p.forEach((point, index) => {
      const key = cellOf(point)
      const cell = cells.get(key)
      if (cell) cell.push(index)
      else cells.set(key, [index])
    })
    pairs = []
    p.forEach((point, a) => {
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (const b of cells.get(cellOf(point, dx, dy)) ?? []) {
            if (b > a && Math.hypot(p[b].x - point.x, p[b].y - point.y) < NEAR) pairs.push(a, b)
          }
        }
      }
    })
    return pairs
  }
}

/** One step of the covers away from those they overlap, inside a circle.
 * Returns the largest overlap that there still was. */
function pushApart(p: Point[], wide: number[], r: number, near: number[]): number {
  let most = 0
  for (let pair = 0; pair < near.length; pair += 2) {
    const [a, b] = [near[pair], near[pair + 1]]
    const [dx, dy] = [p[b].x - p[a].x || 0.01, p[b].y - p[a].y || 0.01]
    const distance = Math.hypot(dx, dy)
    const over = (wide[a] + wide[b]) / 2 - distance
    if (over <= 0) continue
    most = Math.max(most, over)
    const by = over / distance / 2
    p[a].x -= dx * by
    p[a].y -= dy * by
    p[b].x += dx * by
    p[b].y += dy * by
  }
  for (const point of p) {
    const over = Math.hypot(point.x, point.y) / (r - 0.5)
    if (over <= 1) continue
    point.x /= over
    point.y /= over
  }
  return most
}

/** A number from 0 to 1 that looks random and is always the same for `seed`
 * and `turn`. */
function part(seed: number, turn: number): number {
  const value = Math.sin(seed * 12.9898 + turn * 78.233) * 43758.5453
  return value - Math.floor(value)
}
