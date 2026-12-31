/** The longest password the API takes: bcrypt reads no further than 72
 * bytes, so a longer one is refused rather than cut short. */
export const MAX_PASSWORD = 72

/** The shortest password any deployment takes. Its own minimum can be
 * longer: see `password_min_length` in SetupStatus. */
export const MIN_PASSWORD = 8

/** The longest account name, and the longest name shown in the application,
 * the API takes. */
export const MAX_USERNAME = 64
export const MAX_NAME = 100

/** Which theme the application renders in. */
export type Theme = 'light' | 'dark' | 'system'

/** How a date is written out throughout the application. 'long' is
 * "Dec 31, 2023"; the other three are all-numeric, in year/month/day,
 * day/month/year and month/day/year order respectively. */
export type DateFormat = 'long' | 'ymd' | 'dmy' | 'mdy'

/** Which layout the Games page opens in when its URL carries no `view` of
 * its own. */
export type GamesView = 'table' | 'grid' | 'sections'

/** The same on a phone held upright, which has no room for the table. */
export type PhoneGamesView = Exclude<GamesView, 'table'>

/** A field the Games page sorts by: the id of its table column. */
export type GamesSort =
  | 'title'
  | 'status'
  | 'score'
  | 'platform'
  | 'genres'
  | 'developers'
  | 'publishers'
  | 'release_date'
  | 'logged_date'

/** Every field the Games page sorts by, named as its table header names it.
 * The score is the one that starts highest first. */
export const GAMES_SORT_FIELDS: { value: GamesSort; label: string; descFirst?: boolean }[] = [
  { value: 'title', label: 'Title' },
  { value: 'status', label: 'Status' },
  { value: 'score', label: 'Score', descFirst: true },
  { value: 'platform', label: 'Platform' },
  { value: 'genres', label: 'Genres' },
  { value: 'developers', label: 'Developers' },
  { value: 'publishers', label: 'Publishers' },
  { value: 'release_date', label: 'Release date' },
  { value: 'logged_date', label: 'Logged date' },
]

/** Which way an order runs. */
export type SortDir = 'asc' | 'desc'

/** Which dates the dashboard calendar opens on: when each game came out, or
 * when it was logged. */
export type CalendarView = 'release' | 'logged'

/** What the global search looks through: the games, and the records of the
 * four lists. */
export type SearchKind = 'games' | 'developers' | 'publishers' | 'platforms' | 'genres'

/** Every kind the global search looks through, in the order it lists them. */
export const SEARCH_KINDS: { value: SearchKind; label: string }[] = [
  { value: 'games', label: 'Games' },
  { value: 'developers', label: 'Developers' },
  { value: 'publishers', label: 'Publishers' },
  { value: 'platforms', label: 'Platforms' },
  { value: 'genres', label: 'Genres' },
]

/** Display preferences. They travel with the account rather than the
 * browser, so they follow it across devices and are part of the backup. */
export interface Preferences {
  theme: Theme
  date_format: DateFormat
  games_view: GamesView
  games_view_phone: PhoneGamesView
  /** The order the Games page opens in when its URL carries no `sort`. */
  games_sort: GamesSort
  games_sort_dir: SortDir
  calendar_view: CalendarView
  /** The kinds the global search leaves out: never all of them. Stored as
   * those left out, so that a kind it learns later is searched for all. */
  search_hidden: SearchKind[]
  /** Whether the single-key shortcuts (N, F, /...) work, and are shown. */
  keyboard_shortcuts: 'on' | 'off'
  /** Whether keys borrowed from Vim work next to the arrow keys (see
   * useVimKeys), while the single-key shortcuts do. */
  vim_keys: 'on' | 'off'
}

/** What an account starts with, and what is shown while it loads, the same
 * as the backend's (see models.Preferences). */
export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'system',
  date_format: 'long',
  games_view: 'table',
  games_view_phone: 'grid',
  games_sort: 'title',
  games_sort_dir: 'asc',
  calendar_view: 'release',
  search_hidden: [],
  keyboard_shortcuts: 'on',
  vim_keys: 'off',
}

/** An account, as every endpoint that returns one describes it. */
export interface User extends Preferences {
  id: number
  /** Signs the account in. Not shown anywhere in the application itself. */
  username: string
  /** Shown throughout the application instead of the username. */
  name: string
  avatar_url: string | null
  /** The whole permission system: an admin manages accounts and owns no games. */
  is_admin: boolean
  created_at: string
  updated_at: string
}

/** An account as the admin's list shows it. */
export interface Account extends User {
  /** Until when logins to it are refused, after too many failed attempts
   * from at least one address. Left out when they are not. */
  locked_until?: string
  /** For an account whose owner has not chosen a password yet: when its
   * invite link stops working, or stopped. */
  invite_expires_at?: string
}

/** An invite link, as the admin passes it on: shown once. */
export interface Invite {
  token: string
  expires_at: string
}

/** Response of `POST /api/users`. */
export interface CreatedAccount extends Account {
  /** Its invite link, when it was created without a password. */
  invite?: Invite
}

/** Response of `GET /api/setup`. */
export interface SetupStatus {
  /** Whether the deployment still has no accounts at all. */
  pending: boolean
  /** What the admin account will be called. */
  admin_username: string
  /** The shortest a new password can be on this deployment. Missing from a
   * copy saved by an older version. */
  password_min_length?: number
}
