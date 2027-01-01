import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import type { GenreTie } from './genreMap'
import {
  around,
  gatherIslands,
  LABEL_HEIGHT,
  placeIslands,
  settleCovers,
  type Circle,
  type Cover,
  type Island,
} from './genreMapLayout.ts'

/** A generator of pseudo-random numbers from 0 to 1. The same seed always gives
 * the same numbers. */
function randomFrom(seed: number): () => number {
  let state = seed
  return () => (state = (state * 16807) % 2147483647) / 2147483647
}

/** A made-up library: a few large genres, many small ones, and some pairs
 * that share games. */
function libraryOf(genres: number, seed: number): { islands: Island[]; ties: GenreTie[] } {
  const random = randomFrom(seed)
  const islands = Array.from({ length: genres }, () => ({ r: 18 + random() ** 3 * 60, label: 25 + random() * 110 }))
  const ties = islands.flatMap((_, a) =>
    islands.flatMap((_, b) => (a < b && random() < 0.15 ? [{ a, b, count: 1 + Math.floor(random() * 12) }] : [])),
  )
  return { islands, ties }
}

/** The overlaps between two islands, between an island and the name of another,
 * and between two names. An island whose label is 0 wide has no name. */
function overlaps(circles: Circle[], islands: Island[]): string[] {
  const names = circles.map((circle, index) => {
    const { top } = around([circle], [islands[index]])
    const half = islands[index].label / 2
    return { left: circle.x - half, right: circle.x + half, top, bottom: top + LABEL_HEIGHT, isShown: half > 0 }
  })
  type Name = (typeof names)[number]
  const isOnName = ({ x, y, r }: Circle, { left, right, top, bottom, isShown }: Name) =>
    isShown && Math.hypot(Math.max(left - x, x - right, 0), Math.max(top - y, y - bottom, 0)) < r
  const areOver = (a: Name, b: Name) =>
    a.isShown && b.isShown && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
  const found: string[] = []
  for (let i = 0; i < circles.length; i++) {
    for (let j = i + 1; j < circles.length; j++) {
      const [a, b] = [circles[i], circles[j]]
      if (Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r) found.push(`islands ${i} and ${j}`)
      if (isOnName(a, names[j]) || isOnName(b, names[i])) found.push(`an island and a name, ${i} and ${j}`)
      if (areOver(names[i], names[j])) found.push(`names ${i} and ${j}`)
    }
  }
  return found
}

const WIDTHS = [360, 1200]
const GAP = 9

describe('the islands on the map', () => {
  for (const genres of [1, 2, 12, 47]) {
    test(`${genres} ${genres === 1 ? 'island' : 'islands'}: none is over another island, nor over another island's name`, () => {
      for (const width of WIDTHS) {
        for (let seed = 1; seed <= 5; seed++) {
          const { islands, ties } = libraryOf(genres, seed)
          assert.deepEqual(overlaps(placeIslands(islands, ties, width, GAP), islands), [], `width ${width}, library ${seed}`)
        }
      }
    })
  }

  test('the same library always gives the same map', () => {
    const { islands, ties } = libraryOf(30, 1)
    assert.deepEqual(placeIslands(islands, ties, 1200, GAP), placeIslands(islands, ties, 1200, GAP))
  })
})

describe('the islands around an open one', () => {
  const screens = [
    { width: 360, height: 640 },
    { width: 1200, height: 800 },
  ]
  for (const screen of screens) {
    test(`on a screen ${screen.width} px wide: none is over another island, nor over the visible name of another island`, () => {
      for (let seed = 1; seed <= 10; seed++) {
        const { islands, ties } = libraryOf(47, seed)
        const onMap = placeIslands(islands, ties, screen.width, GAP)
        const related = new Map(ties.flatMap(({ a, b, count }) => (a === 0 ? [[b, count]] : [])))
        const sizes = islands.map(({ label }, index) => ({ label, r: index === 0 ? screen.width / 4 : 20 }))
        const { circles } = gatherIslands(sizes, onMap, 0, related, screen, screen, 18)
        assert.ok(Math.hypot(circles[0].x - onMap[0].x, circles[0].y - onMap[0].y) < 0.001, 'the open island moved')
        // The islands that share no games with the open one are behind the
        // others and show no name.
        const shown = sizes.map((island, index) => (index === 0 || related.has(index) ? island : { ...island, label: 0 }))
        assert.deepEqual(overlaps(circles, shown), [], `library ${seed}`)
      }
    })
  }
})

describe('the covers on an island', () => {
  const coversOf = (count: number): Cover[] => {
    const random = randomFrom(count)
    return Array.from({ length: count }, (_, seed) => ({ seed, toward: random() < 0.5 ? null : random() * Math.PI * 2 }))
  }

  for (const count of [1, 2, 3, 40, 400]) {
    for (const toEdge of [false, true]) {
      test(`${count} ${count === 1 ? 'cover' : 'covers'}${toEdge ? ', with the games that also have another genre at the edge' : ''}: all inside, and none over another`, () => {
        const { places, r } = settleCovers(coversOf(count), toEdge)
        assert.equal(places.length, count)
        places.forEach((a, index) => {
          assert.ok(Math.hypot(a.x, a.y) + 0.5 <= r + 1e-9, `cover ${index} is outside the island`)
          for (const b of places.slice(index + 1)) {
            // Two places may overlap slightly, because each cover is drawn a
            // little smaller than its place.
            assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 0.95, `cover ${index} is over another`)
          }
        })
      })
    }
  }

  test('the same covers always settle in the same places', () => {
    assert.deepEqual(settleCovers(coversOf(40), true), settleCovers(coversOf(40), true))
  })
})
