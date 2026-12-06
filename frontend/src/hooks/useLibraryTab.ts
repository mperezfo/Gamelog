import { useEffect, useState } from 'react'

import { GAME_STATUSES, type GameStatus } from '../types/game'

/** The status the Dashboard's Library shows below `lg`, where its four
 * columns become tabs (see LibraryTabs). Kept per browser, like the sidebar's
 * pin (see useSidebarPinned): it is about this screen, not the account. */
const STORAGE_KEY = 'gamelog.libraryTab'

/** What is being played now is what a phone is most often opened for. */
const DEFAULT_TAB: GameStatus = 'playing'

function readStored(): GameStatus {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    const status = GAME_STATUSES.find((s) => s === stored)
    if (status) return status
  } catch {
    // Storage can be blocked entirely; the default is still fine.
  }
  return DEFAULT_TAB
}

export function useLibraryTab(): [GameStatus, (status: GameStatus) => void] {
  const [tab, setTab] = useState(readStored)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, tab)
    } catch {
      // The choice then lasts for this page only, which is better than failing.
    }
  }, [tab])

  return [tab, setTab]
}
