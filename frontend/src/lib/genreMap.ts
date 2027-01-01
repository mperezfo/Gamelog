/** What the genre map in Stats is drawn from: which island each game is on,
 * and which genres share games. */

import type { Game } from '../types/game'
import type { Lookup } from '../types/lookup'
import { compareNames } from './gameSort'
import { byLoggedDate } from './stats'

/** A genre and its games. */
export interface MapGenre {
  genre: Lookup
  /** How many games have it. */
  count: number
  /** The games on its island: those it is the main genre of. */
  games: MapGame[]
}

/** A game, with its genres as indexes into the `genres` of the map, the main
 * one first. */
export interface MapGame {
  game: Game
  genres: number[]
}

/** Two genres that have games in common, as indexes into the `genres` of the
 * map. */
export interface GenreTie {
  a: number
  b: number
  count: number
}

export interface GenreMapData {
  /** The one with the most games first. */
  genres: MapGenre[]
  /** The pair that shares the most games first. */
  ties: GenreTie[]
}

export function genreMapOf(games: Game[]): GenreMapData {
  const byId = new Map<number, MapGenre>()
  for (const { genres = [] } of games) {
    for (const genre of genres) {
      const entry = byId.get(genre.id) ?? { genre, count: 0, games: [] }
      entry.count++
      byId.set(genre.id, entry)
    }
  }
  const genres = [...byId.values()].sort((a, b) => b.count - a.count || compareNames(a.genre.name, b.genre.name))
  const place = new Map(genres.map(({ genre }, index) => [genre.id, index]))

  const ties = new Map<string, GenreTie>()
  // In the order they were played, as in the other lists of games in Stats.
  for (const game of games.toSorted((a, b) => byLoggedDate(a, b) || a.id - b.id)) {
    const own = (game.genres ?? []).map(({ id }) => place.get(id)!)
    if (own.length === 0) continue
    genres[own[0]].games.push({ game, genres: own })
    const sorted = own.toSorted((a, b) => a - b)
    sorted.forEach((a, index) => {
      for (const b of sorted.slice(index + 1)) {
        const key = `${a}:${b}`
        const tie = ties.get(key) ?? { a, b, count: 0 }
        tie.count++
        ties.set(key, tie)
      }
    })
  }
  return { genres, ties: [...ties.values()].sort((x, y) => y.count - x.count) }
}

/** The games on the map that have all of some genres. */
export const gamesWith = ({ genres }: GenreMapData, ...wanted: number[]): MapGame[] =>
  genres.flatMap(({ games }) => games.filter((placed) => wanted.every((genre) => placed.genres.includes(genre))))
