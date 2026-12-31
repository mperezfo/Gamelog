import type { Lookup } from './lookup'

/** The longest title the API takes, in characters. */
export const MAX_TITLE = 255

/** The longest notes the API takes. */
export const MAX_NOTES = 10_000

/** Lifecycle stage of a game, in the order the dashboard columns follow. */
export type GameStatus = 'wishlist' | 'pending' | 'playing' | 'played'

export const GAME_STATUSES: readonly GameStatus[] = ['wishlist', 'pending', 'playing', 'played']

export const STATUS_LABELS: Record<GameStatus, string> = {
  wishlist: 'Wishlist',
  pending: 'Pending',
  playing: 'Playing',
  played: 'Played',
}

/** What each status is for, shown in place of the games while a status has
 * none: an empty board column or Library tab explains itself, which is what
 * a new library mostly is. */
export const STATUS_PURPOSES: Record<GameStatus, string> = {
  wishlist: 'Games wanted, not owned yet.',
  pending: 'Games owned, not started yet.',
  playing: 'Games in progress.',
  played: 'Games finished or abandoned.',
}

/** A small dot of color per status: the dashboard board and the global
 * search results share this so a status reads the same wherever it's shown. */
export const STATUS_DOT: Record<GameStatus, string> = {
  wishlist: 'bg-ink-faint',
  pending: 'bg-accent',
  playing: 'bg-warn',
  played: 'bg-ok',
}

/** A game, as every endpoint that returns one describes it. */
export interface Game {
  id: number
  title: string
  /** Derived from the title and kept in sync with it: /games/{slug} uses
   * this, not the id. Renaming a game changes its URL. */
  slug: string
  status: GameStatus
  /** Manual order within its status column on the dashboard board, only a
   * tiebreaker among games sharing a logged_date (or with none). */
  position: number
  score: number | null
  notes: string | null
  cover_image_url: string | null
  /** Where a portrait crop of the cover should be centred, as a fraction of
   * its width/height (0-1). Null means centred, the default. See
   * GameCoverCard. */
  cover_focal_x: number | null
  cover_focal_y: number | null
  /** How far to zoom in on the portrait crop, anchored at the focal point.
   * Null or 1 means no zoom, the default. See GameCoverCard. */
  cover_zoom: number | null
  /** Date-only ISO string ("2024-05-17"), or null. */
  release_date: string | null
  /** The release has not been dated yet, as opposed to a date just not
   * entered: only ever true with no release_date. Missing in a copy on the
   * device from before it existed. */
  release_date_tbd?: boolean
  logged_date: string | null
  platform_id: number | null
  platform?: Lookup | null
  /** The IGDB game it was identified as, or null. */
  igdb_id: number | null
  /** What IGDB calls that game, from the server's copy: null (or missing,
   * in a copy on the device from before it existed) while there is none. */
  igdb_name?: string | null
  /** In the order they were picked in, as the developers and publishers are:
   * the first is the game's main genre. */
  genres?: Lookup[]
  developers?: Lookup[]
  publishers?: Lookup[]
  created_at: string
  updated_at: string
}

/** The writable half of a game: what create and update send. */
export interface GameInput {
  title: string
  status: GameStatus
  /** Required by the API: a PUT that leaves it out resets it to 0, since a
   * write replaces every field. Always echo back the current value unless
   * deliberately reordering. */
  position: number
  score?: number | null
  notes?: string | null
  cover_image_url?: string | null
  cover_focal_x?: number | null
  cover_focal_y?: number | null
  cover_zoom?: number | null
  release_date?: string | null
  release_date_tbd?: boolean
  logged_date?: string | null
  platform_id?: number | null
  /** Like every other field, left out unlinks it: always echo it back. */
  igdb_id?: number | null
  /** The three in order, the main genre first. */
  genre_ids?: number[]
  developer_ids?: number[]
  publisher_ids?: number[]
  /** Created along with the game, in the same transaction, so a form that is
   * abandoned or a save that fails leaves no unused record behind. A name the
   * library already has is attached rather than created again. Each goes at
   * its position among the game's, or after them without one. */
  new_genres?: Placed<{ name: string }>[]
  new_developers?: Placed<NewLookup>[]
  new_publishers?: Placed<NewLookup>[]
  /** Ties existing records to the IGDB company each stands for. */
  developer_links?: CompanyLink[]
  publisher_links?: CompanyLink[]
  /** The platform to play it on, by name: created if the library does not
   * have it yet, and attached in place of platform_id. */
  new_platform?: NewPlatform | null
  /** Ties an existing platform to an IGDB platform it stands for. */
  platform_link?: PlatformLink | null
}

type Placed<T> = T & { position?: number }

/** A platform to create when the game is saved. */
export interface NewPlatform {
  name: string
  /** The IGDB platform to link it to. */
  igdb_platform_id?: number | null
}

/** An existing platform and an IGDB platform it stands for. */
export interface PlatformLink {
  id: number
  igdb_platform_id: number
}

/** A genre picked for a game: one of the library's, or one to create when
 * the game is saved. In a list, the first is the game's main genre. */
export type GenreChoice = { id: number } | { name: string }

/** The same for a developer or publisher. A list of them has an order, and
 * its first is no more than the first. */
export type CompanyChoice = { id: number } | NewLookup

/** A developer or publisher to create when the game is saved. */
export interface NewLookup {
  name: string
  /** The IGDB company to link it to, when it came from Identify. */
  igdb_company_id?: number | null
  /** Where IGDB says that company is from, for the new record to take. */
  country?: string
}

/** An existing developer or publisher and the IGDB company it stands for. */
export interface CompanyLink {
  id: number
  igdb_company_id: number
  /** Where IGDB says the company is from, for a record that has no country
   * yet to take: one it has is never replaced. */
  country?: string
}

