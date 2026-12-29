import { createContext, use } from 'react'

/** The bar at the top of the shell on a phone, which each page fills in. */
export interface TopBar {
  /** Where a page draws its title and what goes with it (see PageHeader). */
  slot: HTMLElement | null
  openSearch: () => void
  /** The list of the library's sections, opened from the title of one. */
  openSections: () => void
  sectionsOpen: boolean
}

export const TopBarContext = createContext<TopBar | null>(null)

/** Null where there is no such bar, and a page has a header of its own. */
export function useTopBar() {
  return use(TopBarContext)
}
