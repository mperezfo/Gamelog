import type { IgdbNamed } from './metadata'

/** The shape shared by genres, developers, publishers and platforms. A few
 * fields only ever come with some of them. */
export interface Lookup {
  id: number
  name: string
  /** Derived from the name and kept in sync with it. The id is purely
   * internal: this is what belongs in a URL. */
  slug: string
  /** An emoji shown beside the name. Genres only. */
  icon?: string | null
  /** Where a developer or publisher is from, as an ISO 3166-1 two-letter
   * code ("JP"), drawn as its flag. Developers and publishers only. */
  country?: string | null
  /** Hex color: a platform's, or a genre's icon's (see genreColor). Genres
   * and platforms only. */
  color?: string | null
  /** The IGDB companies a developer or publisher has been linked to through
   * Identify. Left out when there are none, and always for the other two. */
  igdb_company_ids?: number[]
  /** The same for a platform and the IGDB platforms it stands for. */
  igdb_platform_ids?: number[]
  /** The names IGDB gives those companies or platforms, as the server last
   * saw them: the ones it has seen, which may be none of them. */
  igdb_names?: IgdbNamed[]
}

/** What creating or editing one of them sends. */
export interface LookupInput {
  name: string
  icon?: string | null
  color?: string | null
  country?: string | null
}

/** The longest name the API takes for a genre, developer, publisher or
 * platform, in characters. A longer one fails the request, and inside a game
 * write (a new developer, say) the whole save with it. */
export const MAX_LOOKUP_NAME = 100

/** The four simple entities, plural as their endpoint segment. */
export const LOOKUP_KINDS = ['genres', 'developers', 'publishers', 'platforms'] as const
export type LookupKind = (typeof LOOKUP_KINDS)[number]

/** The Games page's filter param for each kind, singular unlike the kind
 * itself: `/games?developer=<slug>` lists that developer's games. */
export const LOOKUP_FILTER_PARAM: Record<LookupKind, string> = {
  genres: 'genre',
  developers: 'developer',
  publishers: 'publisher',
  platforms: 'platform',
}

/** The kinds that are companies, which have a country. */
export type CompanyKind = 'developers' | 'publishers'

export function isCompanyKind(kind: LookupKind): kind is CompanyKind {
  return kind === 'developers' || kind === 'publishers'
}

/** The Games page's filter param for the country of each. */
export const COUNTRY_FILTER_PARAM: Record<CompanyKind, string> = {
  developers: 'developerCountry',
  publishers: 'publisherCountry',
}

/** The Games page with only a record's games. */
export function lookupGamesPath(kind: LookupKind, item: Pick<Lookup, 'slug'>): string {
  return `/games?${LOOKUP_FILTER_PARAM[kind]}=${encodeURIComponent(item.slug)}`
}

/** What a link to a record's games says it leads to, in its tooltip: beside
 * a name alone, it could be a page about the record itself. */
export function seeGamesOf(kind: LookupKind, name: string): string {
  switch (kind) {
    case 'genres':
      return `See ${name} games`
    case 'developers':
      return `See games developed by ${name}`
    case 'publishers':
      return `See games published by ${name}`
    case 'platforms':
      return `See games on ${name}`
  }
}

/** One record of a kind, for the copy around it. */
export const KIND_NOUN: Record<LookupKind, string> = {
  genres: 'genre',
  developers: 'developer',
  publishers: 'publisher',
  platforms: 'platform',
}
