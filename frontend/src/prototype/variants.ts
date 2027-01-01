import { useSyncExternalStore } from 'react'

/** What the panel can switch between. TEMPORARY: it goes once they are chosen. */
export const VARIANTS = {
  inside: {
    label: 'An open island has',
    where: 'both',
    options: { all: 'All its games', split: 'Only those of its own' },
    start: 'all',
  },
  press: {
    label: 'Pressing a cover on the map',
    where: 'both',
    options: { island: 'Opens the island', game: 'Opens the game' },
    start: 'island',
  },
  pointing: {
    label: 'Pointing at an island',
    where: 'computer',
    options: { genres: 'A line per genre', covers: 'The same, with covers', games: 'A line per game, with covers' },
    start: 'genres',
  },
} as const

export type VariantGroup = keyof typeof VARIANTS
export type Variant<G extends VariantGroup> = keyof (typeof VARIANTS)[G]['options']
type Choices = { [G in VariantGroup]: Variant<G> }

const KEY = 'gamelog.prototype.genre-map-5'
const GROUPS = Object.keys(VARIANTS) as VariantGroup[]

function read(): Choices {
  let stored: Record<string, string> = {}
  try {
    stored = JSON.parse(localStorage.getItem(KEY) ?? '{}')
  } catch {
    // Nothing worth keeping.
  }
  return Object.fromEntries(
    GROUPS.map((group) => [group, stored[group] in VARIANTS[group].options ? stored[group] : VARIANTS[group].start]),
  ) as Choices
}

let choices = read()
const listeners = new Set<() => void>()

export function setVariant<G extends VariantGroup>(group: G, value: Variant<G>) {
  choices = { ...choices, [group]: value }
  localStorage.setItem(KEY, JSON.stringify(choices))
  for (const listener of listeners) listener()
}

export function useVariant<G extends VariantGroup>(group: G): Variant<G> {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => choices[group],
  )
}
