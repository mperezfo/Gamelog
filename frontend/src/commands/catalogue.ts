/**
 * Every command of the app and every key that runs one, in one place.
 *
 * What is declared here is what the rest shows: the palette's rows (label,
 * icon, keys, in this order), the keys a tooltip names, `aria-keyshortcuts`,
 * the keys drawn in the guide and the Tips, and the guide's list of every
 * command. What a command does is bound where it is done, by its entry:
 * `useCommand(COMMANDS.newGame, { run: modal.openNew })` (see registry).
 * A command declared and never bound is nowhere; one bound is in the
 * palette and its keys work while whatever bound it is on screen.
 *
 * Keys are written as they are drawn (see keys.ts): `N`, `G S` one after
 * the other, `Ctrl+K` held together. When each kind works:
 *
 * - A single key, outside a text field, with the keyboard shortcuts on
 *   (see Preferences) and nothing open over the page: no menu, popover,
 *   dialog or game panel, whose keys are their own.
 * - A combination, always: in a text field and with the shortcuts off too
 *   (it is never pressed by accident), over the game panel, but not over a
 *   menu, a popover or another dialog.
 * - A sequence: its first key as a single key, which then waits for the
 *   next one and takes it, whatever it is. Every key that starts one is
 *   only that: the sidebar shows each section's key while `G` waits.
 *
 * Where one key runs two commands at once, the one of the narrower place
 * wins (the open game's, then the page's, then the sections', then the
 * rest), and the development build warns.
 */

import type { ReactElement } from 'react'

import {
  BookIcon,
  BriefcaseIcon,
  BuildingIcon,
  CalendarIcon,
  CheckIcon,
  ChartIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  DeviceIcon,
  DownloadIcon,
  ExpandIcon,
  ExternalLinkIcon,
  FilterIcon,
  GridIcon,
  GridLargeIcon,
  GridSmallIcon,
  HomeIcon,
  KeyIcon,
  LinkIcon,
  MatchCaseIcon,
  MonitorIcon,
  MoonIcon,
  PlusIcon,
  SearchIcon,
  SectionsIcon,
  SidebarIcon,
  SignOutIcon,
  SortIcon,
  SunIcon,
  TableIcon,
  TagIcon,
  TrashIcon,
  UserIcon,
  XIcon,
} from '../components/icons'
import type { Keys } from './keys'

/**
 * Where a command applies, in the order the guide lists them.
 *
 * `group` is where the palette lists it, its groups set apart by a line,
 * narrowest first (see GROUPS). `palette` is whether it shows before
 * anything is typed (`first`: what is done often, where one is) or only
 * once asked for by name (`typed`), unless the command says otherwise.
 */
export const PLACES = {
  everywhere: { title: 'Everywhere', group: 'app', palette: 'typed' },
  sections: { title: 'Sections', group: 'goto', palette: 'first' },
  game: { title: 'With a game open', group: 'game', palette: 'first' },
  dashboard: { title: 'Dashboard', group: 'page', palette: 'first' },
  stats: { title: 'Stats', group: 'page', palette: 'first' },
  games: { title: 'Games', group: 'page', palette: 'first' },
  lists: { title: 'Genres, developers, publishers and platforms', group: 'page', palette: 'first' },
} as const satisfies Record<string, PlaceDefinition>

/** The palette's groups, in the order it lists them. */
export const GROUPS = ['game', 'page', 'goto', 'app'] as const

export const COMMANDS = defineCommands({
  // Everywhere.
  palette: { where: 'everywhere', label: 'Show the commands', keys: ['Ctrl+K', 'Ctrl+P'], palette: 'never' },
  search: { where: 'everywhere', label: 'Search everything', icon: SearchIcon, keys: 'F' },
  guide: { where: 'everywhere', label: 'User guide', icon: BookIcon },
  collapseSidebar: { where: 'everywhere', label: 'Collapse the sidebar', icon: SidebarIcon },
  expandSidebar: { where: 'everywhere', label: 'Expand the sidebar', icon: SidebarIcon },
  lightTheme: { where: 'everywhere', label: 'Use the light theme', icon: SunIcon },
  darkTheme: { where: 'everywhere', label: 'Use the dark theme', icon: MoonIcon },
  systemTheme: { where: 'everywhere', label: 'Use the system theme', icon: MonitorIcon },
  shortcutsOff: { where: 'everywhere', label: 'Turn keyboard shortcuts off', icon: KeyIcon },
  shortcutsOn: { where: 'everywhere', label: 'Turn keyboard shortcuts on', icon: KeyIcon },
  signOut: { where: 'everywhere', label: 'Sign out', icon: SignOutIcon },
  // A notice's (see NoticeBar), one of the Vim-like keys (see useVimKeys).
  undo: { where: 'everywhere', label: 'Undo', keys: 'U', palette: 'never' },

  // The sections, by `G` and a key of their own that stays the same, so
  // that it can be pressed without looking once learnt. Where two start
  // alike, the one more often reached keeps the first letter; the Dashboard
  // takes H, for home, its icon.
  goDashboard: { where: 'sections', label: 'Dashboard', icon: HomeIcon, keys: 'G H' },
  goStats: { where: 'sections', label: 'Stats', icon: ChartIcon, keys: 'G S' },
  goGames: { where: 'sections', label: 'Games', icon: TableIcon, keys: 'G G' },
  goGenres: { where: 'sections', label: 'Genres', icon: TagIcon, keys: 'G E' },
  goDevelopers: { where: 'sections', label: 'Developers', icon: BuildingIcon, keys: 'G D' },
  goPublishers: { where: 'sections', label: 'Publishers', icon: BriefcaseIcon, keys: 'G U' },
  goPlatforms: { where: 'sections', label: 'Platforms', icon: DeviceIcon, keys: 'G P' },
  goAccount: { where: 'sections', label: 'Account', icon: UserIcon, keys: 'G A' },

  // With a game open: its menu's (see useGameActions), in its order.
  openFullPage: { where: 'game', label: 'Open full page', icon: ExpandIcon },
  openInNewTab: { where: 'game', label: 'Open in new tab', icon: ExternalLinkIcon },
  copyTitle: { where: 'game', label: 'Copy title', icon: CopyIcon },
  copyLink: { where: 'game', label: 'Copy link', icon: LinkIcon },
  saveCover: { where: 'game', label: 'Save cover', icon: DownloadIcon },
  deleteGame: { where: 'game', label: 'Delete', icon: TrashIcon, danger: true },
  // Its form's main button, from any field.
  saveGame: { where: 'game', label: 'Save the game', guideLabel: 'Save the game, or create it', icon: CheckIcon, keys: 'Ctrl+Enter' },

  // The Dashboard, which has no search of its own: `/` goes to the
  // sidebar's, as it goes to the page's elsewhere.
  newGame: { where: ['dashboard', 'games'], label: 'New game', icon: PlusIcon, keys: 'N' },
  searchFromDashboard: { where: 'dashboard', label: 'Search everything', keys: '/', palette: 'never' },
  // The calendar's controls, found by typing their name.
  calendarToday: { where: 'dashboard', label: 'Go to today', guideLabel: 'Back to this month', icon: CalendarIcon, palette: 'typed' },
  calendarNext: { where: 'dashboard', label: 'Next month', icon: ChevronRightIcon, palette: 'typed' },
  calendarPrevious: { where: 'dashboard', label: 'Previous month', icon: ChevronLeftIcon, palette: 'typed' },
  calendarRelease: { where: 'dashboard', label: 'Show release dates', icon: CalendarIcon, palette: 'typed' },
  calendarLogged: { where: 'dashboard', label: 'Show logged dates', icon: CalendarIcon, palette: 'typed' },

  // Stats.
  changePeriod: { where: 'stats', label: 'Change the period', icon: CalendarIcon },

  // Games.
  searchGames: { where: 'games', label: 'Search the games', icon: SearchIcon, keys: '/' },
  showAsGrid: { where: 'games', label: 'Show as grid', icon: GridIcon },
  showAsTable: { where: 'games', label: 'Show as table', icon: TableIcon },
  showAsSections: { where: 'games', label: 'Show in sections', icon: SectionsIcon },
  // The toolbar's other controls, found by typing their name.
  addFilter: { where: 'games', label: 'Add a filter', icon: FilterIcon, palette: 'typed' },
  clearFilters: { where: 'games', label: 'Clear the filters', icon: XIcon, palette: 'typed' },
  exactMatchOn: { where: 'games', label: 'Turn exact match on', icon: MatchCaseIcon, palette: 'typed' },
  exactMatchOff: { where: 'games', label: 'Turn exact match off', icon: MatchCaseIcon, palette: 'typed' },
  changeSort: { where: 'games', label: 'Change the sort order', icon: SortIcon, palette: 'typed' },
  reverseSort: { where: 'games', label: 'Reverse the sort order', icon: SortIcon, palette: 'typed' },
  defaultSort: { where: 'games', label: 'Default sort order', icon: XIcon, palette: 'typed' },
  biggerCovers: { where: 'games', label: 'Larger covers', icon: GridLargeIcon, palette: 'typed' },
  smallerCovers: { where: 'games', label: 'Smaller covers', icon: GridSmallIcon, palette: 'typed' },
  downloadCsv: { where: 'games', label: 'Download as CSV', icon: DownloadIcon, palette: 'typed' },

  // Genres, developers, publishers and platforms: one page for the four,
  // which names its own kind.
  newEntry: { where: 'lists', label: ({ one }) => `New ${one}`, guideLabel: 'New genre, developer, publisher or platform', icon: PlusIcon, keys: 'N' },
  searchList: { where: 'lists', label: ({ many }) => `Search the ${many}`, guideLabel: 'Search the list', icon: SearchIcon, keys: '/' },
  sortByName: { where: 'lists', label: 'Sort alphabetically', icon: SortIcon, palette: 'typed' },
  sortByCount: { where: 'lists', label: 'Sort by number of games', icon: SortIcon, palette: 'typed' },
})

// How the entries above are put together.

interface PlaceDefinition {
  /** What the guide heads its commands with. */
  title: string
  group: (typeof GROUPS)[number]
  palette: 'first' | 'typed'
}

export type Place = keyof typeof PLACES

export type CommandGroup = (typeof GROUPS)[number]

/** An icon of the app's (see icons), drawn at the size of a menu's. */
export type IconComponent = (props: { className?: string }) => ReactElement

/** The kind of record a page of genres, developers, publishers or
 * platforms is about, for the commands written for any of them. */
export interface Noun {
  one: string
  many: string
}

interface CommandBase {
  /** Where it applies: the first of several decides its group. */
  where: Place | readonly Place[]
  /** The ways to press it, if any (see keys.ts). */
  keys?: Keys
  /** Drawn in the colour of the app's delete buttons. */
  danger?: boolean
}

/** A row of the palette has an icon; keys that are not a row need none. */
type Listing =
  | { palette: 'never'; icon?: IconComponent }
  | { palette?: 'first' | 'typed'; icon: IconComponent }

/** What it is called: a label of its own, or, for the pages that serve
 * several kinds of record, one for each, with what the guide calls them
 * all. The guide uses `guideLabel` too where the label alone would not
 * say enough. */
type Labelling = { label: string; guideLabel?: string } | { label: (noun: Noun) => string; guideLabel: string }

export type CommandDefinition = CommandBase & Listing & Labelling

/** A command as declared, with its id (its key in COMMANDS) and its place
 * in the catalogue, which orders the palette and the guide. */
export type CommandSpec = CommandDefinition & { id: string; order: number }

/** A command with a label and an icon of its own, which can be drawn
 * anywhere: a link of the sidebar, an entry of a menu. */
export type StaticCommand = CommandSpec & { label: string; icon: IconComponent }

function defineCommands<T extends Record<string, CommandDefinition>>(definitions: T) {
  return Object.fromEntries(
    Object.entries(definitions).map(([id, definition], order) => [id, { ...definition, id, order }]),
  ) as unknown as { [K in keyof T & string]: T[K] & { id: K; order: number } }
}

/** Every place a command applies in. */
export function placesOf(command: CommandSpec): readonly Place[] {
  return typeof command.where === 'string' ? [command.where] : command.where
}

/** Where the palette lists a command. */
export function groupOf(command: CommandSpec): CommandGroup {
  return PLACES[placesOf(command)[0]].group
}

/** Whether the palette shows a command before anything is typed, only once
 * typed, or never. */
export function listingOf(command: CommandSpec): 'first' | 'typed' | 'never' {
  return command.palette ?? PLACES[placesOf(command)[0]].palette
}
