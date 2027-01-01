/** The icon and the colours of a cover drawn by the app (see GeneratedCover):
 * the icon and the colour of the game's first genre that has an icon, and the
 * colour of the next genre that has one. */
import type { Game } from '../types/game'
import { emojiSrc } from './emoji'
import { iconFile } from './genreIcons'
import { hexToOklch } from './oklch'

interface GenreArt {
  src: string
  /** Drawn in colours of its own, which an icon is not. */
  emoji: boolean
  color: string | null
}

/** The art of the first two of a game's genres with an icon. */
export function genreArt(genres: Game['genres']): GenreArt[] {
  const found: GenreArt[] = []
  for (const { icon, color } of genres ?? []) {
    if (!icon) continue
    const file = iconFile(icon)
    const src = file ?? emojiSrc(icon, true)
    if (src) found.push({ src, emoji: !file, color: (file && color) || null })
    if (found.length === 2) break
  }
  return found
}

/** Whether a game's cover is a picture or a strong colour, which a mark over
 * it reads on in white. One drawn for a game with no genre is a pale grey. */
export function isPictured(game: Pick<Game, 'cover_image_url' | 'genres'>): boolean {
  return Boolean(game.cover_image_url) || genreArt(game.genres).length > 0
}

/** A grey with a little blue, for a genre whose colour is a grey: a plain
 * one is how a game not out yet looks. Not as a hex code, since Chrome drops
 * the hue of one this close to grey, which came out pink. */
const SLATE = 'oklch(0.5 0.013 255)'

/** A colour as the `cover-tint` utility takes it. */
export function coverTint(color: string | null | undefined): string {
  const vivid = (color && hexToOklch(color)?.c) || 0
  return color && vivid >= 0.03 ? color : SLATE
}

/** An icon as an image with a line half as heavy: drawn for the size of a
 * letter, it is too thick for the size of a cover. */
export async function fineIcon(file: string): Promise<string> {
  const response = await fetch(file)
  // What it answers is kept for good, so an error page must not be, nor the
  // app's own page, which is what production answers for a missing file.
  if (!response.ok || !response.headers.get('Content-Type')?.startsWith('image/')) {
    throw new Error(`${file}: not an image (${response.status})`)
  }
  const svg = await response.text()
  return `data:image/svg+xml,${encodeURIComponent(svg.replace(/stroke-width="[\d.]+"/, 'stroke-width="1"'))}`
}

/** An emoji as a cover shows it: the drawing of it, since its image is too
 * small, and the colour it is mostly drawn in, its pixels' average with each
 * counting for as much as it is colourful. The few with no drawing, flags,
 * keep the image. */
export async function emojiArt(src: string): Promise<{ src: string; color: string }> {
  const image = await loadImage(src.replace(/png$/, 'svg')).catch(() => loadImage(src))

  const size = 16
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size })
  const context = canvas.getContext('2d')!
  context.drawImage(image, 0, 0, size, size)
  const { data } = context.getImageData(0, 0, size, size)

  const sum = [0, 0, 0]
  let total = 0
  for (let i = 0; i < data.length; i += 4) {
    const pixel = [data[i], data[i + 1], data[i + 2]]
    const weight = (Math.max(...pixel) - Math.min(...pixel)) * data[i + 3]
    pixel.forEach((value, channel) => (sum[channel] += value * weight))
    total += weight
  }
  const color = '#' + sum.map((value) => Math.round(value / (total || 1)).toString(16).padStart(2, '0')).join('')
  return { src: image.getAttribute('src')!, color }
}

async function loadImage(src: string): Promise<HTMLImageElement> {
  const image = new Image()
  image.src = src
  await image.decode()
  return image
}
