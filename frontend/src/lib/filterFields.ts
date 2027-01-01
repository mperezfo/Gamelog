import type { ReactNode } from 'react'

import type { NotLoaded } from './notLoaded'
import type { Bound } from './range'

export interface FilterOption {
  value: string
  label: string
  /** Shown after the label, in the list and on the pill (see OptionRow). */
  marker?: ReactNode
}

export interface FilterField {
  key: string
  label: string
  /** `single` replaces the current value and closes the popover; `multi`
   * toggles membership in a comma-joined list and stays open, so several
   * values can be picked in one go. `range` takes a lower bound, an upper
   * one or both, each an amount in one of `options` as units (see
   * lib/range for how it is written). */
  kind: 'single' | 'multi' | 'range'
  options: FilterOption[]
  /** Why the options are not there yet, if so. */
  notLoaded?: NotLoaded
  /** For a `multi`, the key of whether a game needs every value picked
   * (`all`) or any of them (empty). Without one, any of them does. */
  matchKey?: string
  /** How the value reads on the pill, in place of its option labels. */
  summary?: (value: string) => string
  /** For a range, which of two bounds is the larger (negative when `a` is
   * smaller), since only the field knows how its units relate. */
  compare?: (a: Bound, b: Bound) => number
}

/** How a field's current value(s) read on its pill: up to two option
 * labels, then a "+N" for the rest, rather than every one spelled out.
 * "A + B" is for the games with all of them. */
export function valueSummary(field: FilterField, values: Record<string, string>): string {
  const raw = values[field.key]
  if (field.summary) return field.summary(raw)
  const picked = raw ? raw.split(',') : []
  const labels = picked.map((v) => field.options.find((o) => o.value === v)?.label ?? v)
  const all = field.matchKey !== undefined && values[field.matchKey] === 'all'
  const shown = labels.slice(0, 2).join(all ? ' + ' : ', ')
  const more = labels.length - 2
  if (more <= 0) return shown
  return all ? `${shown} + ${more} more` : `${shown} +${more}`
}
