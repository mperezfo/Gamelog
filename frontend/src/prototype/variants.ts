import { useSyncExternalStore } from 'react'

/** What the panel can switch between. TEMPORARY: it goes once they are chosen. */
export const VARIANTS = {
  switcher: {
    label: 'Changing the view',
    where: 'phone',
    options: { sheet: 'Title opens a list', toggle: 'Title swaps', names: 'Two titles', icon: 'Icon' },
    start: 'sheet',
  },
  islands: {
    label: 'Islands',
    where: 'computer',
    options: { plain: 'Plain', point: 'Covers on pointing', covers: 'All the covers' },
    start: 'plain',
  },
  colour: {
    label: 'Colour',
    where: 'both',
    options: { grey: 'Grey, coloured icon', tint: 'Each its own' },
    start: 'grey',
  },
  names: {
    label: 'Names',
    where: 'both',
    options: { all: 'All', large: 'Large islands only' },
    start: 'all',
  },
} as const

export type VariantGroup = keyof typeof VARIANTS
export type Variant<G extends VariantGroup> = keyof (typeof VARIANTS)[G]['options']
type Choices = { [G in VariantGroup]: Variant<G> }

const KEY = 'gamelog.prototype.genre-map-2'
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
