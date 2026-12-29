import { COMMANDS, type StaticCommand } from '../commands/catalogue'

/** A section of the app, wherever it is listed: the sidebar, or a phone's
 * bars. */
export interface Section {
  to: string
  /** Only this very address, and not those under it. */
  end?: boolean
  /** Its name, its icon, and the key that goes there once `G` waits for
   * one: the catalogue's. */
  command: StaticCommand
}

export const MAIN_SECTIONS: Section[] = [
  { to: '/', end: true, command: COMMANDS.goDashboard },
  { to: '/stats', command: COMMANDS.goStats },
]

export const LIBRARY_SECTIONS: Section[] = [
  { to: '/games', command: COMMANDS.goGames },
  { to: '/genres', command: COMMANDS.goGenres },
  { to: '/developers', command: COMMANDS.goDevelopers },
  { to: '/publishers', command: COMMANDS.goPublishers },
  { to: '/platforms', command: COMMANDS.goPlatforms },
]

/** The account's, drawn with its picture. */
export const ACCOUNT_SECTION: Section = { to: '/account', command: COMMANDS.goAccount }
