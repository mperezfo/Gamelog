import type { CSSProperties } from 'react'

import type { Lookup } from '../types/lookup'
import { Emoji } from './Emoji'
import { FilterLink } from './FilterLinks'
import { LookupIcon } from './LookupIcon'
import { MoreNames } from './MoreNames'

/** How many fit in the table's column. */
const ROOM = 4

/**
 * A game's genres in a table, as icons, always in one line: the last ones of
 * a game with more than fit are a number. The name is in the tooltip, and in
 * place of the icon for a genre without one.
 */
export function GenreIcons({ genres }: { genres: Lookup[] }) {
  const shown = genres.length > ROOM ? genres.slice(0, ROOM - 1) : genres
  return (
    // The room around each icon, which is what a pointer can press, starts
    // before the column does, for the icon itself to be on its edge.
    <span className="-ml-1.5 flex items-center">
      {shown.map((genre) => (
        <span key={genre.id} className={`flex ${genre.icon ? 'shrink-0' : 'min-w-0'}`}>
          <FilterLink kind="genres" item={genre} iconOnly>
            <span
              className={[
                'flex h-7 min-w-7 items-center justify-center rounded-control px-1.5 text-[15px] text-ink-muted',
                genre.icon && genre.color ? 'group-hover/name:tint-glaze' : 'group-hover/name:bg-ink/10',
              ].join(' ')}
              style={{ '--tint': genre.color } as CSSProperties}
            >
              {genre.icon ? (
                <>
                  <LookupIcon value={genre.icon} color={genre.color} />
                  <span className="sr-only">{genre.name}</span>
                </>
              ) : (
                <span className="truncate text-[13px]">
                  <Emoji value={genre.name} />
                </span>
              )}
            </span>
          </FilterLink>
        </span>
      ))}
      <MoreNames items={genres.slice(shown.length)} className="px-1.5" />
    </span>
  )
}
