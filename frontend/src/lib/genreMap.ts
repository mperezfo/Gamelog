/** What the genre map in Stats is drawn from: which island each game is on,
 * and which genres share games. */

import type { Game } from '../types/game'
import type { Lookup } from '../types/lookup'
import { compareNames } from './gameSort'
import { byLoggedDate } from './stats'

/** A genre and its games. */
export interface MapGenre {
  genre: Lookup
  /** Those that have it, in the order they were played. */
  games: MapGame[]
  /** Those of them that are on its island: it is their main genre. */
  main: MapGame[]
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

/** All that the places of the islands and of their games depend on. */
export const placesKey = ({ genres }: GenreMapData): string =>
  JSON.stringify(genres.map(({ genre, main }) => [genre.id, genre.name, main.map(({ game, genres }) => [game.id, ...genres])]))

export function genreMapOf(games: Game[]): GenreMapData {
  const counts = new Map<number, { genre: Lookup; count: number }>()
  for (const { genres = [] } of games) {
    for (const genre of genres) counts.set(genre.id, { genre, count: (counts.get(genre.id)?.count ?? 0) + 1 })
  }
  const genres = [...counts.values()]
    .sort((a, b) => b.count - a.count || compareNames(a.genre.name, b.genre.name))
    .map(({ genre }): MapGenre => ({ genre, games: [], main: [] }))
  const indexes = new Map(genres.map(({ genre }, index) => [genre.id, index]))

  const ties = new Map<string, GenreTie>()
  // In the order they were played, as in the other lists of games in Stats.
  for (const game of games.toSorted((a, b) => byLoggedDate(a, b) || a.id - b.id)) {
    const placed = { game, genres: (game.genres ?? []).map(({ id }) => indexes.get(id)!) }
    placed.genres.forEach((index, place) => {
      genres[index].games.push(placed)
      if (place === 0) genres[index].main.push(placed)
    })
    const sorted = placed.genres.toSorted((a, b) => a - b)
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
