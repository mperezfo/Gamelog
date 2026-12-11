import { useSyncExternalStore } from 'react'

import type { Game } from '../types/game'

/** A game's menu, as asked for by the element standing for that game. */
export interface GameMenuRequest {
  game: Game
  source: 'touch' | 'mouse'
  point: { x: number; y: number }
  anchor: HTMLElement | null
  /** Which element asked, so that only it reads as having its menu open. */
  owner: string
  /** The panels of the popover the element sits in, if any, which the menu
   * counts itself part of (see useNestedPanel). */
  parent: Set<(node: Node) => boolean> | null
  /** Whether focus stays where it is, for a menu opened from a field that
   * should stay the one typed into (see GlobalSearch). */
  keepFocus: boolean
  /** Called as an entry leaves for the game somewhere else (its page, or a
   * new tab): for what the menu was opened from to close as well, as the
   * search results do. */
  onLeave?: () => void
}

interface GameMenuStore {
  /** Kept after closing, for the menu to play its way out. */
  request: GameMenuRequest | null
  open: boolean
}

let store: GameMenuStore = { request: null, open: false }
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function set(next: GameMenuStore) {
  store = next
  listeners.forEach((listener) => listener())
}

export function openGameMenu(request: GameMenuRequest) {
  set({ request, open: true })
}

export function closeGameMenu() {
  if (store.open) set({ ...store, open: false })
}

/** Whether a game menu is open now, for an event handler deciding whether
 * to close something the menu was opened from. */
export function isGameMenuOpen() {
  return store.open
}

/** Whether a game menu is open, for something that should stay open under
 * it (see useHoverPreview). */
export function useGameMenuIsOpen() {
  return useSyncExternalStore(subscribe, () => store.open)
}

/** The one game menu there is (see GameMenuHost). */
export function useGameMenuStore() {
  return useSyncExternalStore(subscribe, () => store)
}

/** Whether the menu is open for this element: only that element's answer
 * changes as menus open and close, so only it renders again. */
export function useGameMenuOpenFor(owner: string) {
  return useSyncExternalStore(subscribe, () => store.open && store.request?.owner === owner)
}

/** The address of a game's own page. */
export function gamePath(game: Game) {
  return `/games/${game.slug}`
}
