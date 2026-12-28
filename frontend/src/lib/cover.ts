import type { Game } from '../types/game'

/** Inline style for a cover shown in a shape close to the portrait crop's
 * (portrait or square): all of the crop, zoom included, in place of the
 * middle of the image that `object-cover` shows on its own. A wide shape
 * only centres on the crop instead (see coverFitStyle). */
export function coverFocalStyle(game: Pick<Game, 'cover_focal_x' | 'cover_focal_y' | 'cover_zoom'>) {
  const x = (game.cover_focal_x ?? 0.5) * 100
  const y = (game.cover_focal_y ?? 0.5) * 100
  return {
    objectPosition: `${x}% ${y}%`,
    transform: `scale(${game.cover_zoom ?? 1})`,
    transformOrigin: `${x}% ${y}%`,
  }
}

/** Portrait cards crop with this aspect ratio: see GameCoverCard. */
export const PORTRAIT_ASPECT = 3 / 4

/** The crop window, in image pixels: the largest box of this shape (width /
 * height, the portrait crop's by default) that fits inside the image, since
 * that's what `object-fit: cover` crops down to. */
export function cropSize(natural: { w: number; h: number }, aspect = PORTRAIT_ASPECT) {
  if (natural.w / natural.h > aspect) {
    const height = natural.h
    return { width: height * aspect, height }
  }
  const width = natural.w
  return { width, height: width / aspect }
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Where a cover sits in a wide box, or one of any shape (the game panel's
 * banner, the board's large cards): the image fills the box unzoomed, as
 * `object-fit: cover` would, but slid across whichever axis overflows to
 * centre on the saved portrait crop rather than on the image's own centre.
 *
 * The crop's zoom only says where that centre is. Zooming a box this large
 * would stretch the image past its resolution, which a small card hides and
 * a banner does not.
 *
 * `imageAspect` and `boxAspect` are width / height. The result is a share of
 * how far the image can travel on each axis, as `object-position` takes it,
 * or nothing for a cover without a saved crop, so that the caller keeps its
 * own default. */
export function coverFit(
  game: Pick<Game, 'cover_focal_x' | 'cover_focal_y' | 'cover_zoom'>,
  imageAspect: number,
  boxAspect: number,
): { x: number; y: number } | undefined {
  if (game.cover_focal_x == null && game.cover_focal_y == null && game.cover_zoom == null) return undefined

  // In units of the image's height, so the image is imageAspect × 1.
  const image = { w: imageAspect, h: 1 }
  const base = cropSize(image)
  const zoom = game.cover_zoom ?? 1
  const crop = { w: base.width / zoom, h: base.height / zoom }
  const cropCentre = {
    x: (image.w - crop.w) * (game.cover_focal_x ?? 0.5) + crop.w / 2,
    y: (image.h - crop.h) * (game.cover_focal_y ?? 0.5) + crop.h / 2,
  }

  // What `object-fit: cover` shows of the image, centred on the crop as far
  // as the image's edges allow, then as the fraction of how far it can
  // travel across the image that object-position takes.
  const window = imageAspect > boxAspect ? { w: boxAspect, h: 1 } : { w: imageAspect, h: imageAspect / boxAspect }
  const left = clamp(cropCentre.x - window.w / 2, 0, image.w - window.w)
  const top = clamp(cropCentre.y - window.h / 2, 0, image.h - window.h)
  return {
    x: image.w - window.w > 1e-6 ? left / (image.w - window.w) : 0.5,
    y: image.h - window.h > 1e-6 ? top / (image.h - window.h) : 0.5,
  }
}

/** The same, as an inline style. */
export function coverFitStyle(...cover: Parameters<typeof coverFit>) {
  const at = coverFit(...cover)
  return at && { objectPosition: `${at.x * 100}% ${at.y * 100}%` }
}

/** The thumbnail sizes `GET /api/images/{name}?size=` serves, by the
 * length of their shorter side: `sm` (160 px) for row icons, search results,
 * the calendar and avatars, `md` (640 px) for cover cards, `lg` (1200 px)
 * for the game panel's banner and the crop editor. */
export type ImageSize = 'sm' | 'md' | 'lg'

/** The URL of a stored image's thumbnail at `size`. Only images this
 * deployment stores have thumbnails; any other URL is returned unchanged. */
export function imageUrl(url: string, size: ImageSize): string {
  return url.startsWith('/api/images/') ? `${url}?size=${size}` : url
}

/** The size of a stored image's original, from the header its thumbnails
 * are served with: read off the `md` one, which the card that opened the
 * view has usually cached already, so that it costs no download of the
 * original. Null when it cannot be told, such as from a copy cached before
 * the header existed. */
export function originalSize(url: string): Promise<{ w: number; h: number } | null> {
  return fetch(imageUrl(url, 'md'))
    .then((response) => {
      const match = response.headers.get('X-Image-Size')?.match(/^(\d+)x(\d+)$/)
      return match ? { w: Number(match[1]), h: Number(match[2]) } : null
    })
    .catch(() => null)
}

const preloaded = new Set<string>()

/** Starts downloading a cover into the browser cache, once per cover, so
 * that it is already there by the time the game's panel shows it: at the
 * banner's size, fetched as soon as the pointer reaches what opens it. */
export function preloadImage(url: string | null | undefined) {
  if (!url || preloaded.has(url)) return
  preloaded.add(url)
  new Image().src = imageUrl(url, 'lg')
}
