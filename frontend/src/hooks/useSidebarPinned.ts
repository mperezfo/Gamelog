import { useStoredState } from './useStoredState'

/** Whether the sidebar stays fully open, or collapses to an icon rail that
 * expands on hover: see Sidebar.tsx. A per-browser preference like the
 * theme's own localStorage cache (see theme.ts), not an account setting:
 * it's about this screen's layout, not something worth following a person
 * to another device. */
const STORAGE_KEY = 'gamelog.sidebarPinned'

/** Whether the sidebar is pinned open from `sm` up. Pinned by default: the
 * narrow rail is something to choose. */
export function useSidebarPinned(): [boolean, (pinned: boolean) => void] {
  const [stored, setStored] = useStoredState(STORAGE_KEY, ['true', 'false'], 'true')
  return [stored === 'true', (pinned) => setStored(pinned ? 'true' : 'false')]
}
