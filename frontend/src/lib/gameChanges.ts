import type { GameChanges, GameInput } from '../types/game'

/** A crop only makes sense on the image it was made for, so these four fields
 * are always saved together. */
const COVER_FIELDS = ['cover_image_url', 'cover_focal_x', 'cover_focal_y', 'cover_zoom'] as const

/** Whether two values of a field are the same, lists and objects included. */
export function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/** The fields of `after` that differ from `before`: what a save sends, so that
 * it leaves alone any other field, which may have changed elsewhere. */
export function changedFields<T extends Omit<GameInput, 'position'>>(before: T, after: T): GameChanges {
  const fields = Object.keys(after) as (keyof T)[]
  const changed = new Set<PropertyKey>(fields.filter((field) => !sameValue(before[field], after[field])))
  if (COVER_FIELDS.some((field) => changed.has(field))) COVER_FIELDS.forEach((field) => changed.add(field))
  return Object.fromEntries(Object.entries(after).filter(([field]) => changed.has(field)))
}
