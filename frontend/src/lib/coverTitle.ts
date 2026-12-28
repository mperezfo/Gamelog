/**
 * How a title is set on a cover drawn by the app (see GeneratedCover): as
 * large as it fits without breaking a word, which CSS alone cannot tell.
 *
 * Every length is in hundredths of the cover's width, CSS's `cqw`, so that
 * one answer holds at any size the cover is shown at.
 */
import { graphemes } from './graphemes'

/** The room for a title, which goes with the padding and the gaps CoverTitle
 * has in GeneratedCover, and the smallest and largest its two parts go. */
interface Room {
  width: number
  height: number
  name: [number, number]
  rest: [number, number]
}

/** On an upright cover, above the picture. */
const UPRIGHT: Room = { width: 82, height: 74, name: [8, 21], rest: [7.4, 10.5] }
/** On one lying down, beside it. */
const WIDE: Room = { width: 60, height: 38, name: [5, 13], rest: [4.4, 6] }

/** The name's line height, in ems, as GeneratedCover sets it. The rest's is a
 * little more, which the room to spare below it allows for. */
const LEADING = 1.06

/** A text's size, and how many lines of it there is room for. */
export interface Fit {
  size: number
  lines: number
}

/** "Hollow Knight: Silksong" as its name and the rest, null without one. */
export function splitTitle(title: string): [string, string | null] {
  const at = title.indexOf(': ')
  return at > 0 ? [title.slice(0, at), title.slice(at + 2)] : [title, null]
}

/** The letter that stands for a title: its first, past an article. */
export function initialOf(title: string): string {
  const bare = title.replace(/^(the|an?)\s+/i, '')
  for (const { segment } of graphemes.segment(bare)) {
    if (/[\p{L}\p{N}]/u.test(segment)) return segment.toUpperCase()
  }
  return '?'
}

/** How both parts of a title are set, on each shape of cover. */
export function fitTitle(title: string) {
  return { upright: fitParts(title, UPRIGHT), wide: fitParts(title, WIDE) }
}

/** The name first, leaving the rest a third of the room, and the rest in
 * what is left, well under the name's size. */
function fitParts(title: string, room: Room): { name: Fit; rest: Fit | null } {
  const [name, rest] = splitTitle(title)
  const first = fit(name, room.width, rest ? room.height * 0.68 : room.height, ...room.name)
  if (!rest) return { name: first, rest: null }

  const gap = 3
  const left = room.height - first.height - gap
  const [smallest, largest] = room.rest
  return { name: first, rest: fit(rest, room.width, left, smallest, Math.min(largest, first.size * 0.62)) }
}

/** Scripts written without spaces, which can break between any two. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u

function fit(text: string, width: number, height: number, smallest: number, largest: number) {
  const unspaced = UNSPACED.test(text)
  const words = (unspaced ? Array.from(text) : text.split(/\s+/)).map(widthOf)
  const gap = unspaced ? 0 : widthOf(' ')
  // A little short of the whole width, for the browser's rounding.
  const usable = width * 0.98

  let size = smallest
  let best = 0
  for (let tried = Math.min(largest, usable / Math.max(...words)); tried > smallest; tried -= 0.25) {
    const lines = countLines(words, gap, usable / tried)
    // A line fewer is worth being a little smaller, which seldom leaves a
    // "4" on its own.
    const worth = tried / lines ** 0.45
    if (lines * tried * LEADING <= height && worth > best) {
      best = worth
      size = tried
    }
  }

  const lines = Math.max(1, Math.floor(height / (size * LEADING)))
  return { size, lines, height: Math.min(lines, countLines(words, gap, usable / size)) * size * LEADING }
}

/** How many lines words of these widths take, all in ems. */
function countLines(words: number[], gap: number, width: number): number {
  let lines = 1
  let filled = 0
  for (const word of words) {
    const next = filled ? filled + gap + word : word
    if (next > width) lines++
    filled = next > width ? word : next
  }
  return lines
}

const widths = new Map<string, number>()

// On the page rather than on a canvas, which cannot be told which of the
// font's figures to use.
const ruler = document.createElement('span')
ruler.ariaHidden = 'true'
ruler.className = 'cover-type pointer-events-none invisible fixed top-0 left-0 text-[100px] whitespace-pre contain-layout'
document.body.append(ruler)

/** A text's width in ems. */
function widthOf(text: string): number {
  let width = widths.get(text)
  if (width === undefined) {
    ruler.textContent = text
    width = ruler.getBoundingClientRect().width / 100
    widths.set(text, width)
  }
  return width
}

/** How many times fonts have loaded: each time, what was measured with
 * whatever stood in for them no longer holds. */
let fontLoads = 0
document.fonts.addEventListener('loadingdone', () => {
  widths.clear()
  fontLoads++
})

/** For useSyncExternalStore: what fitTitle answers changes with these. */
export const loadedFonts = {
  subscribe(listener: () => void) {
    document.fonts.addEventListener('loadingdone', listener)
    return () => document.fonts.removeEventListener('loadingdone', listener)
  },
  count: () => fontLoads,
}
