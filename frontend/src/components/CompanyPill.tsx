import type { Lookup } from '../types/lookup'
import { FilterLink } from './FilterLinks'
import { MoreNames } from './MoreNames'
import { Pill } from './Pill'

/** A game's developers or publishers in a table, always in one line: the
 * first one, and how many more there are. */
export function CompanyPill({ kind, items = [] }: { kind: 'developers' | 'publishers'; items?: Lookup[] }) {
  const [first, ...others] = items
  if (!first) return null
  return (
    <span className="flex items-center gap-1.5">
      <span className="flex min-w-0">
        <FilterLink kind={kind} item={first}>
          <Pill country={first.country}>{first.name}</Pill>
        </FilterLink>
      </span>
      <MoreNames items={others} />
    </span>
  )
}
