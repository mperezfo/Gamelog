import type { ReactNode } from 'react'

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
  /** How the value reads on the pill, in place of its option labels. */
  summary?: (value: string) => string
  /** For a range, which of two bounds is the larger (negative when `a` is
   * smaller), since only the field knows how its units relate. */
  compare?: (a: Bound, b: Bound) => number
}

/** How a field's current value(s) read on its pill: up to two option
 * labels, then a "+N" for the rest, rather than every one spelled out. */
export function valueSummary(field: FilterField, raw: string): string {
  if (field.summary) return field.summary(raw)
  const values = raw ? raw.split(',') : []
  const labels = values.map((v) => field.options.find((o) => o.value === v)?.label ?? v)
  if (labels.length <= 2) return labels.join(', ')
  return `${labels.slice(0, 2).join(', ')} +${labels.length - 2}`
}
