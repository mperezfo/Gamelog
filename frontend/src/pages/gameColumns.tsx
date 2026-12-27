import type { ColumnDef, SortingFn } from '@tanstack/react-table'

import { CoverImage } from '../components/CoverImage'
import { Emoji } from '../components/Emoji'
import { GenreTag } from '../components/GenreTag'
import { IgdbLink } from '../components/IgdbLink'
import { Pill } from '../components/Pill'
import { PlatformBadge } from '../components/PlatformBadge'
import { WishlistCoverMark } from '../components/WishlistMark'
import { coverFocalStyle } from '../lib/cover'
import { formatDate, formatScore } from '../lib/format'
import { UNRELEASED_IMAGE, UNRELEASED_RING, isUnreleased } from '../lib/upcoming'
import type { DateFormat } from '../types/auth'
import { STATUS_LABELS, type Game } from '../types/game'

/** Shared by every row: making one for each comparison is slow. */
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

/** The order of a column of text: accents and capitals make no difference,
 * and "Final Fantasy 2" comes before "Final Fantasy 10". */
const byText: SortingFn<Game> = (a, b, column) => collator.compare(a.getValue(column), b.getValue(column))

/** The Games page's table columns, which its grid sorts by too. */
export function gameColumns(dateFormat: DateFormat): ColumnDef<Game, unknown>[] {
  return [
  {
    accessorKey: 'title',
    header: 'Title',
    size: 260,
    sortingFn: byText,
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
    sortingFn: byText,
    cell: (info) => <PlatformBadge platform={info.row.original.platform} />,
  },
  {
    id: 'genres',
    header: 'Genres',
    size: 220,
    accessorFn: (game) => (game.genres ?? []).map((g) => g.name).join(', ') || undefined,
    sortingFn: byText,
    cell: (info) => {
      const genres = info.row.original.genres ?? []
      if (genres.length === 0) return null
      return (
        <span className="flex flex-wrap gap-x-2 gap-y-0.5">
          {genres.map((genre) => (
            <GenreTag key={genre.id} genre={genre} />
          ))}
        </span>
      )
    },
  },
  {
    id: 'developers',
    header: 'Developers',
    size: 200,
    accessorFn: (game) => (game.developers ?? []).map((d) => d.name).join(', ') || undefined,
    sortingFn: byText,
    cell: (info) => {
      const developers = info.row.original.developers ?? []
      if (developers.length === 0) return null
      return (
        <span className="flex flex-wrap gap-1">
          {developers.map((d) => (
            <Pill key={d.id} country={d.country}>
              {d.name}
            </Pill>
          ))}
        </span>
      )
    },
  },
  {
    id: 'publishers',
    header: 'Publisher',
    size: 200,
    accessorFn: (game) => (game.publishers ?? []).map((p) => p.name).join(', ') || undefined,
    sortingFn: byText,
    cell: (info) => {
      const publishers = info.row.original.publishers ?? []
      if (publishers.length === 0) return null
      return (
        <span className="flex flex-wrap gap-1">
          {publishers.map((p) => (
            <Pill key={p.id} country={p.country}>
              {p.name}
            </Pill>
          ))}
        </span>
      )
    },
  },
  {
    id: 'release_date',
    header: 'Release date',
    size: 130,
    // TBD sorts after every date, as the furthest away, and
    // before the games with none entered.
    accessorFn: (game) => game.release_date || (game.release_date_tbd ? '9999' : undefined),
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
