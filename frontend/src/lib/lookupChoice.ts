import type { CompanyChoice, GenreChoice } from '../types/game'
import type { Lookup } from '../types/lookup'
import { foldCase } from './fuzzy'

/** A genre, a developer or a publisher picked for a game. */
type Choice = GenreChoice | CompanyChoice

/** Whether two picks are the same record. Names are compared the way the
 * database does, ignoring case and accents. */
export function sameChoice(a: Choice, b: Choice): boolean {
  if ('id' in a) return 'id' in b && a.id === b.id
  return 'name' in b && foldCase(a.name) === foldCase(b.name)
}

/** The same picks in the same order. */
export function sameChoices(a: Choice[], b: Choice[]): boolean {
  return a.length === b.length && a.every((choice, index) => sameChoice(choice, b[index]))
}

/** Picks one, after those picked already, or drops it. */
export function toggleChoice<T extends Choice>(chosen: T[], choice: T): T[] {
  return chosen.some((other) => sameChoice(other, choice))
    ? chosen.filter((other) => !sameChoice(other, choice))
    : [...chosen, choice]
}

/** The names of what was picked, in order. */
export function namesOf(chosen: Choice[], records: Lookup[]): string[] {
  return chosen.flatMap((choice) =>
    'id' in choice ? records.filter(({ id }) => id === choice.id).map(({ name }) => name) : [choice.name],
  )
}

/** The picks the library has, as a save sends them. */
export function idsOf(chosen: Choice[]): number[] {
  return chosen.flatMap((choice) => ('id' in choice ? [choice.id] : []))
}

/** The ones to create, each with its place among all of them. */
export function newOf<T extends { name: string }>(chosen: ({ id: number } | T)[]): (T & { position: number })[] {
  return chosen.flatMap((choice, position) => ('id' in choice ? [] : [{ ...choice, position }]))
}
