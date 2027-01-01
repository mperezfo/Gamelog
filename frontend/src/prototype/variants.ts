import { useSyncExternalStore } from 'react'

/** What the panel can switch between. TEMPORARY: it goes once they are chosen. */
export const VARIANTS = {
  games: {
    label: 'Games on the map',
    where: 'both',
    options: { all: 'On all their islands', once: 'Only on that of the main genre' },
    start: 'all',
  },
  mark: {
    label: 'Related covers',
    where: 'computer',
    options: { ring: 'A ring', larger: 'Larger', only: 'Only those' },
    start: 'ring',
  },
  rest: {
    label: 'The other islands, with one open',
    where: 'both',
    options: { pale: 'Pale', outline: 'Outlines', icons: 'Only icons', hidden: 'Hidden' },
    start: 'pale',
  },
} as const

export type VariantGroup = keyof typeof VARIANTS
export type Variant<G extends VariantGroup> = keyof (typeof VARIANTS)[G]['options']
type Choices = { [G in VariantGroup]: Variant<G> }

const KEY = 'gamelog.prototype.genre-map-6'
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
