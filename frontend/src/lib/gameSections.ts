import { STATUS_LABELS, type Game } from '../types/game'
import { compareNames } from './gameSort'

export interface GameSection {
  label: string
  games: Game[]
}

/** What a game's section is called, and whether it goes after those the order
 * puts in place, as the ones with nothing to sort by do. */
interface Place {
  label: string
  after?: number
}

const LETTERS = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ')

export const NO_SCORE = 'No score'

/** The score from which there is a section for each point. */
const LOWEST_SCORE = 5

/** Splits games already in the order of `sortField` into the sections of that
 * order: one per letter, point, year, and so on. With the order reversed the
 * sections are too, all but those with nothing to sort by, which stay last. */
export function gameSections(sorted: Game[], sortField: string): GameSection[] {
  const sections = new Map<string, GameSection & { after: number }>()
  for (const game of sorted) {
    const { label, after = 0 } = placeOf(game, sortField)
    const section = sections.get(label)
    if (section) section.games.push(game)
    else sections.set(label, { label, after, games: [game] })
  }
  return Array.from(sections.values()).sort((a, b) => a.after - b.after)
}

function placeOf(game: Game, sortField: string): Place {
  switch (sortField) {
    case 'score':
      return game.score == null ? { label: NO_SCORE, after: 1 } : { label: scoresAround(game.score) }
    case 'release_date':
      if (game.release_date_tbd) return { label: 'TBD', after: 1 }
      return yearOf(game.release_date)
    case 'logged_date':
      return yearOf(game.logged_date)
    case 'status':
      return { label: STATUS_LABELS[game.status] }
    case 'platform':
      return game.platform ? { label: game.platform.name } : { label: 'No platform', after: 1 }
    case 'genres':
      return game.genres?.length ? { label: game.genres[0].name } : { label: 'No genres', after: 1 }
    case 'developers':
      return game.developers?.length ? letterOf(game.developers[0].name) : { label: 'No developers', after: 1 }
    case 'publishers':
      return game.publishers?.length ? letterOf(game.publishers[0].name) : { label: 'No publishers', after: 1 }
    default:
      return letterOf(game.title)
  }
}

/** The scores a score's section has: "8–8.9", or up to 10 for the last. */
function scoresAround(score: number): string {
  if (score < LOWEST_SCORE) return `Below ${LOWEST_SCORE}`
  const from = Math.min(9, Math.floor(score))
  return from === 9 ? '9–10' : `${from}–${from}.9`
}

function yearOf(date: string | null | undefined): Place {
  return date ? { label: date.slice(0, 4) } : { label: 'No date', after: 2 }
}

/** The letter a name is sorted under, whatever its accent, or `#` for those
 * that start with another script, a symbol or a number, all of which come
 * after the Z. */
function letterOf(name: string): Place {
  const [first = ''] = name
  const letter = /\p{Script=Latin}/u.test(first) && LETTERS.findLast((l) => compareNames(l, first) <= 0)
  return { label: letter || '#' }
}
