/** Moves the islands of the genre map, with their names, as one opens or
 * closes.
 *
 * By hand in each frame: with transitions the browser draws each part of each
 * island on its own, and a phone cannot keep up with it. The elements that
 * these functions expect are those of GenreMapIsland. */

import type { Circle } from './genreMapLayout'

/** Where an island is drawn, and the width of a cover on it. */
export interface Drawn extends Circle {
  cover: number
}

/** The size that covers are drawn at, in pixels and with the space around
 * them, before they are scaled down to fit their island. If they were drawn
 * at the size they have on the map, the browser would round each side to a
 * whole pixel, and they would not look round once the map is larger. */
export const DRAWN = 100

/** The greatest size of an icon on screen, in pixels: beyond that, making the
 * map larger does not make it larger. */
const MOST_ICON = 36
export const iconSize = (r: number) => Math.min(8 + r * 0.32, 26)

/** Draws an island on its way from one place to another. `home` is
 * its place on the map. `moves` is whether its covers go along: those that do
 * not show have no need to. `scale` is that of the map. */
export function drawIsland(island: HTMLElement, home: Drawn, { x, y, r, cover }: Drawn, moves: boolean, scale: number) {
  const [disc, covers] = island.children as unknown as HTMLElement[]
  disc.style.translate = `${x}px ${y}px`
  disc.style.scale = `${r / home.r}`
  drawIcon(island, home.r, r, scale)
  if (!covers) return
  covers.style.translate = moves ? `${x}px ${y}px` : `${home.x}px ${home.y}px`
  covers.style.scale = `${(moves ? cover : home.cover) / DRAWN}`
}

/** Keeps the icon of an island from getting larger than MOST_ICON. */
export function drawIcon(island: HTMLElement, home: number, r: number, scale: number) {
  const icon = island.querySelector<HTMLElement>('[data-icon]')
  if (icon) icon.style.scale = `${(Math.min(iconSize(r), MOST_ICON / scale) / iconSize(home)) * (home / r)}`
}

/** Moves the name of an island along with it, just above its edge. */
export function drawName(name: HTMLElement, { x, y, r }: Circle) {
  name.style.translate = `${x}px ${y - r}px`
}
