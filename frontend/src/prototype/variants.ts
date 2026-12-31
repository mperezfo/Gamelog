import { useSyncExternalStore } from 'react'

/** What the panel can switch between. TEMPORARY: it goes once they are chosen. */
export const VARIANTS = {
  place: {
    label: 'The place',
    where: 'Stats',
    options: { chart: 'First chart', page: 'Whole page' },
    start: 'chart',
  },
  phone: {
    label: 'On a phone',
    where: 'narrow screen',
    options: { plain: 'Plain islands', covers: 'All the covers' },
    start: 'plain',
  },
  empty: {
    label: 'Empty islands',
    where: 'never the main genre',
    options: { map: 'On the map', below: 'In a line below' },
    start: 'map',
  },
  labels: {
    label: 'Without pointing',
    where: 'what it says',
    options: { count: 'Name and number', name: 'Name', sentence: 'And a sentence' },
    start: 'count',
  },
} as const

export type VariantGroup = keyof typeof VARIANTS
export type Variant<G extends VariantGroup> = keyof (typeof VARIANTS)[G]['options']
type Choices = { [G in VariantGroup]: Variant<G> }

const KEY = 'gamelog.prototype.genre-map'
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
