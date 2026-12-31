import type { Lookup } from '../types/lookup'
import { Emoji } from './Emoji'
import { FilterLink } from './FilterLinks'
import { LookupIcon } from './LookupIcon'

/** The most that fit in one line of the table's column. */
export const GENRES_IN_LINE = 3

/**
 * A game's genres in a table, as icons, for a game with several to take one
 * line as the rest do. The name is in the tooltip, and in place of the icon
 * for a genre without one.
 */
export function GenreIcons({ genres }: { genres: Lookup[] }) {
  return (
    // The room around each icon, which is what a pointer can press, starts
    // before the column does, for the icon itself to be on its edge.
    <span className="-ml-1.5 flex flex-wrap items-center">
      {genres.map((genre) => (
        <FilterLink key={genre.id} kind="genres" item={genre} tooltip={genre.name}>
          <span className="flex h-7 min-w-7 items-center justify-center rounded-control px-1.5 text-[15px] text-ink-muted group-hover/name:bg-ink/10">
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
      ))}
    </span>
  )
}
