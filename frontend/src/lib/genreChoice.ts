import type { GenreChoice } from '../types/game'
import { foldCase } from './fuzzy'

/** Whether two picks are the same genre. Names are compared the way the
 * database does, ignoring case and accents. */
export function sameGenre(a: GenreChoice, b: GenreChoice): boolean {
  if ('id' in a) return 'id' in b && a.id === b.id
  return 'name' in b && foldCase(a.name) === foldCase(b.name)
}

/** Picks a genre, after the ones picked already, or drops it. */
export function toggleGenre(chosen: GenreChoice[], choice: GenreChoice): GenreChoice[] {
  return chosen.some((other) => sameGenre(other, choice))
    ? chosen.filter((other) => !sameGenre(other, choice))
    : [...chosen, choice]
}
