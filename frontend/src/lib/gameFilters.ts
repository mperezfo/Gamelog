/** The Games page's filters: their options, and the games they leave. */

import type { FilterOption } from './filterFields'
import type { Game } from '../types/game'
import type { Lookup } from '../types/lookup'
import { UNKNOWN_COUNTRY, countryName, countryOrUnknown } from './countries'
import { yearOf } from './format'
import { foldCase, fuzzyMatch } from './fuzzy'
import { compareNames } from './gameSort'
import { parseRange } from './range'
import { inAgeRange } from './releaseAge'

/** Every field a game can be missing, and how to tell it's missing: the
 * options behind the Games page's "Missing" filter, checked client-side
 * like every other filter there. */
export const MISSING_FIELDS: Record<string, { label: string; test: (game: Game) => boolean; playedOnly?: true }> = {
  cover: { label: 'No cover image', test: (g) => !g.cover_image_url },
  // Only games that have a cover count: without one there is nothing to crop,
  // and "No cover image" already covers them.
  portrait_crop: {
    label: 'No portrait crop',
    test: (g) =>
      !!g.cover_image_url && g.cover_focal_x == null && g.cover_focal_y == null && g.cover_zoom == null,
  },
  // A game whose date is TBD is not missing one: it has none to enter yet.
  release_date: { label: 'No release date', test: (g) => !g.release_date && !g.release_date_tbd },
  // Played games only: those are the ones Stats leaves out without one (see
  // playedGames in lib/stats), and the date is not missing from a game not
  // played yet. Marked as such wherever it is offered or applied.
  logged_date: {
    label: 'No logged date',
    test: (g) => g.status === 'played' && !g.logged_date,
    playedOnly: true,
  },
  score: { label: 'No score', test: (g) => g.score == null },
  notes: { label: 'No notes', test: (g) => !g.notes },
  platform: { label: 'No platform', test: (g) => !g.platform },
  genres: { label: 'No genres', test: (g) => !g.genres || g.genres.length === 0 },
  developers: { label: 'No developers', test: (g) => !g.developers || g.developers.length === 0 },
  publishers: { label: 'No publishers', test: (g) => !g.publishers || g.publishers.length === 0 },
  // Games never identified through the game form's Identify button.
  igdb: { label: 'No IGDB link', test: (g) => g.igdb_id == null },
}

/** Every country the companies of a kind are from, by name, for a country
 * filter's options; and "Unknown" last, when some of them have none set. */
export function countryOptions(companies: Lookup[]): FilterOption[] {
  const countries = new Set(companies.map(countryOrUnknown))
  const unknown = countries.delete(UNKNOWN_COUNTRY)
  const options = Array.from(countries, (code) => ({ value: code, label: countryName(code) })).sort((a, b) =>
    compareNames(a.label, b.label),
  )
  return unknown ? [...options, { value: UNKNOWN_COUNTRY, label: 'Unknown' }] : options
}

/** Every year present in `dates`, newest first, for a year filter's options. */
export function uniqueYears(dates: (string | null)[]): string[] {
  const years = new Set(dates.map(yearOf).filter(Boolean))
  return Array.from(years).sort((a, b) => Number(b) - Number(a))
}

/** The filters as the URL holds them, and the search. */
export interface GameFilters {
  search: string
  exactMatch: boolean
  status: string
  genre: string
  /** `all` for the games with every genre picked, rather than any of them. */
  genreMatch: string
  developer: string
  publisher: string
  developerCountry: string
  publisherCountry: string
  platform: string
  missing: string
  releaseYear: string
  playedYear: string
  playedAfter: string
}

/** The games that pass every filter set. */
export function filterGames(games: Game[], filters: GameFilters): Game[] {
  const { search, exactMatch, status, missing, releaseYear, playedYear } = filters
  // Genre, developer, publisher, platform and the countries hold a
  // comma-joined list rather than one value, and a game needs any of them,
  // or every genre if `genreMatch` says so.
  const list = (value: string) => (value ? value.split(',') : [])
  const genres = list(filters.genre)
  const developers = list(filters.developer)
  const publishers = list(filters.publisher)
  const platforms = list(filters.platform)
  const developerCountries = list(filters.developerCountry)
  const publisherCountries = list(filters.publisherCountry)
  const playedAfter = parseRange(filters.playedAfter)
  const needle = foldCase(search.trim())

  return games.filter((game) => {
    if (needle) {
      const matches = exactMatch ? foldCase(game.title).includes(needle) : fuzzyMatch(search, game.title) != null
      if (!matches) return false
    }
    if (status && game.status !== status) return false
    if (genres.length) {
      const has = (slug: string) => game.genres?.some((g) => g.slug === slug)
      if (!(filters.genreMatch === 'all' ? genres.every(has) : genres.some(has))) return false
    }
    if (developers.length && !game.developers?.some((d) => developers.includes(d.slug))) return false
    if (publishers.length && !game.publishers?.some((p) => publishers.includes(p.slug))) return false
    if (developerCountries.length && !game.developers?.some((d) => developerCountries.includes(countryOrUnknown(d))))
      return false
    if (publisherCountries.length && !game.publishers?.some((p) => publisherCountries.includes(countryOrUnknown(p))))
      return false
    if (platforms.length && !(game.platform && platforms.includes(game.platform.slug))) return false
    if (missing && !MISSING_FIELDS[missing]?.test(game)) return false
    if (releaseYear && yearOf(game.release_date) !== releaseYear) return false
    if (playedYear && yearOf(game.logged_date) !== playedYear) return false
    if (playedAfter && !inAgeRange(game, playedAfter)) return false
    return true
  })
}
