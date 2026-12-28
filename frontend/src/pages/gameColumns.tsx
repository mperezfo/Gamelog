import type { ColumnDef, SortingFn } from '@tanstack/react-table'

import { CoverImage } from '../components/CoverImage'
import { Emoji } from '../components/Emoji'
import { FilterLink } from '../components/FilterLinks'
import { GenreTag } from '../components/GenreTag'
import { IgdbLink } from '../components/IgdbLink'
import { Pill } from '../components/Pill'
import { PlatformBadge } from '../components/PlatformBadge'
import { WishlistCoverMark } from '../components/WishlistMark'
import { coverFocalStyle } from '../lib/cover'
import { formatDate, formatScore } from '../lib/format'
import { compareNames } from '../lib/gameSort'
import { UNRELEASED_IMAGE, UNRELEASED_RING, isUnreleased } from '../lib/upcoming'
import type { DateFormat } from '../types/auth'
import { GAME_STATUSES, STATUS_LABELS, type Game } from '../types/game'
import type { Lookup } from '../types/lookup'

const byName: SortingFn<Game> = (a, b, column) => compareNames(a.getValue(column), b.getValue(column))

/** The order of the board's columns. */
const byStatus: SortingFn<Game> = (a, b) =>
  GAME_STATUSES.indexOf(a.original.status) - GAME_STATUSES.indexOf(b.original.status)

/** TBD goes after every date whichever way they are sorted, as the games with
 * no date do after it (see sortUndefined in GamesPage). */
const byReleaseDate =
  (descending: boolean): SortingFn<Game> =>
  (a, b) => {
    const [x, y] = [a, b].map((row) => row.original.release_date || (descending ? '0000' : '9999'))
    return x < y ? -1 : x > y ? 1 : 0
  }

/** What a column of several names sorts by: the first, then the second, and
 * so on. A tab goes before anything else, so "Action, Puzzle" comes before
 * "Action RPG". */
function namesOf(items: Lookup[] | undefined): string | undefined {
  return items?.map((item) => item.name).join('\t') || undefined
}

/** The Games page's table columns, which its grid sorts by too. */
export function gameColumns(dateFormat: DateFormat, descending: boolean): ColumnDef<Game, unknown>[] {
  return [
  {
    accessorKey: 'title',
    header: 'Title',
    size: 260,
    sortingFn: byName,
    cell: (info) => {
      const game = info.row.original
      const unreleased = isUnreleased(game)
      return (
        <span className="flex min-w-0 items-center gap-2.5">
          <CoverImage
            url={game.cover_image_url}
            game={game}
            size="sm"
            className={`h-9 w-7 rounded-[3px] bg-sunken ${unreleased ? UNRELEASED_RING : ''}`}
            style={coverFocalStyle(game)}
            imageClassName={unreleased ? UNRELEASED_IMAGE : ''}
            iconClassName="size-3.5"
          >
            <WishlistCoverMark game={game} slot="thumb" />
          </CoverImage>
          {/* The IGDB mark right after the name, the way an external
              link is usually marked, and only on a game linked to it,
              so that the unlinked ones stand out by its absence. */}
          <span className="flex min-w-0 items-center gap-1">
            <span className="truncate font-medium"><Emoji value={game.title} /></span>
            {game.igdb_id != null && (
              <IgdbLink
                kind="games"
                id={game.igdb_id}
                name={game.igdb_name}
                aria-label={`View ${game.title} on IGDB`}
                className="-m-1.5 shrink-0 p-1.5 text-ink-faint"
              />
            )}
          </span>
        </span>
      )
    },
  },
  {
    accessorKey: 'status',
    header: 'Status',
    size: 110,
    sortingFn: byStatus,
    cell: (info) => STATUS_LABELS[info.getValue() as Game['status']],
  },
  {
    id: 'score',
    header: 'Score',
    size: 80,
    accessorFn: (game) => game.score ?? undefined,
    sortDescFirst: true,
    cell: (info) => formatScore(info.row.original.score),
  },
  {
    id: 'platform',
    header: 'Platform',
    size: 130,
    accessorFn: (game) => game.platform?.name || undefined,
    sortingFn: byName,
    cell: (info) => {
      const { platform } = info.row.original
      if (!platform) return null
      return (
        <FilterLink kind="platforms" item={platform}>
          <PlatformBadge platform={platform} />
        </FilterLink>
      )
    },
  },
  {
    id: 'genres',
    header: 'Genres',
    size: 220,
    accessorFn: (game) => namesOf(game.genres),
    sortingFn: byName,
    cell: (info) => {
      const genres = info.row.original.genres ?? []
      if (genres.length === 0) return null
      return (
        <span className="flex flex-wrap gap-x-2 gap-y-0.5">
          {genres.map((genre) => (
            <FilterLink key={genre.id} kind="genres" item={genre}>
              <GenreTag genre={genre} />
            </FilterLink>
          ))}
        </span>
      )
    },
  },
  {
    id: 'developers',
    header: 'Developers',
    size: 200,
    accessorFn: (game) => namesOf(game.developers),
    sortingFn: byName,
    cell: (info) => {
      const developers = info.row.original.developers ?? []
      if (developers.length === 0) return null
      return (
        <span className="flex flex-wrap gap-1">
          {developers.map((d) => (
            <FilterLink key={d.id} kind="developers" item={d}>
              <Pill country={d.country}>{d.name}</Pill>
            </FilterLink>
          ))}
        </span>
      )
    },
  },
  {
    id: 'publishers',
    header: 'Publishers',
    size: 200,
    accessorFn: (game) => namesOf(game.publishers),
    sortingFn: byName,
    cell: (info) => {
      const publishers = info.row.original.publishers ?? []
      if (publishers.length === 0) return null
      return (
        <span className="flex flex-wrap gap-1">
          {publishers.map((p) => (
            <FilterLink key={p.id} kind="publishers" item={p}>
              <Pill country={p.country}>{p.name}</Pill>
            </FilterLink>
          ))}
        </span>
      )
    },
  },
  {
    id: 'release_date',
    header: 'Release date',
    size: 130,
    accessorFn: (game) => game.release_date || (game.release_date_tbd ? 'TBD' : undefined),
    sortingFn: byReleaseDate(descending),
    cell: (info) =>
      info.row.original.release_date_tbd ? (
        <span className="text-ink-faint">TBD</span>
      ) : (
        formatDate(info.row.original.release_date, dateFormat)
      ),
  },
  {
    id: 'logged_date',
    header: 'Logged date',
    size: 130,
    accessorFn: (game) => game.logged_date || undefined,
    cell: (info) => formatDate(info.row.original.logged_date, dateFormat),
  },
  ]
}
