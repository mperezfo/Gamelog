import { useState } from 'react'
import { useLocation } from 'react-router-dom'

import type { GameStatus } from '../types/game'

/** The order the Dashboard looks for a tab to open on, the first one with
 * games: what is being played now, which is what a phone is most often
 * opened for, then what to play next, and what was played last of all. */
const TAB_PRIORITY: readonly GameStatus[] = ['playing', 'pending', 'wishlist', 'played']

/** The tab picked on each visit to the Dashboard, by its history entry. In
 * memory, not in storage, so that a reload or a fresh start forgets them. */
const picked = new Map<string, GameStatus>()

// Where the tab used to be kept, across reloads. Cleared once, so that it
// does not linger in the browser.
try {
  localStorage.removeItem('gamelog.libraryTab')
} catch {
  // Storage can be blocked entirely; then there is nothing there either.
}

/**
 * The status the Dashboard's Library shows below `lg`, where its four
 * columns become tabs (see LibraryTabs).
 *
 * Entering the Dashboard (from the sidebar, a link, a reload) opens it on
 * the first tab of TAB_PRIORITY with games in it. Coming back to it with
 * Back, from a game's full page or another section, finds the tab that was
 * picked there, as the page was left. The game panel opens over the
 * Dashboard without leaving it, so the tab stays as it is under it anyway,
 * even once it has no games left: a tab never changes on its own while it
 * is being looked at.
 */
export function useLibraryTab(counts: Record<GameStatus, number>): [GameStatus, (status: GameStatus) => void] {
  const { key } = useLocation()
  const [tab, setTab] = useState(
    () => picked.get(key) ?? TAB_PRIORITY.find((status) => counts[status] > 0) ?? TAB_PRIORITY[0],
  )

  function pick(status: GameStatus) {
    picked.set(key, status)
    setTab(status)
  }

  return [tab, pick]
}
