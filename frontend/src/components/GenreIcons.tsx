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
    // before the column does, for the icon itself to be on its edge. A finger
    // held on any of them has all the names: they are small for it.
    <span
      className="-ml-1.5 flex w-fit max-w-full items-center"
      data-tooltip={genres.map(({ name }) => name).join(', ')}
      data-tooltip-hold=""
    >
      {shown.map((genre) => (
        <span key={genre.id} className={`flex ${genre.icon ? 'shrink-0' : 'min-w-0'}`}>
          <FilterLink kind="genres" item={genre} tooltip={genre.name}>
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
        </span>
      ))}
      <MoreNames items={genres.slice(shown.length)} className="px-1.5" />
    </span>
  )
}
