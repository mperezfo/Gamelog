import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react'

import { getCoreRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState } from '@tanstack/react-table'

import { errorMessage } from '../api/client'
import { Button } from '../components/Button'
import { CoverImage } from '../components/CoverImage'
import { WishlistCoverMark } from '../components/WishlistMark'
import { DataTable } from '../components/DataTable'
import { Field } from '../components/Field'
import { FilterBar, type FilterField, type FilterOption } from '../components/FilterBar'
import { GameMenuTrigger } from '../components/GameContextMenu'
import { GameCoverCard } from '../components/GameCoverCard'
import { CoverSizeButton } from '../components/CoverSizeButton'
import { GridSortControl } from '../components/GridSortControl'
import { GamesStats } from '../components/GamesStats'
import { GenreTag } from '../components/GenreTag'
import { IgdbLink } from '../components/IgdbLink'
import { DownloadIcon, GridIcon, PlusIcon, SearchIcon, TableIcon, XIcon } from '../components/icons'
import { Notice } from '../components/Notice'
import { Pill } from '../components/Pill'
import { PlatformBadge } from '../components/PlatformBadge'
import { SlidingThumb } from '../components/SlidingThumb'
import type { ContextMenuTriggerProps } from '../hooks/useContextMenu'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useGameModal } from '../hooks/useGameModal'
import { useCommand, useCommands } from '../hooks/useCommand'
import { useShortcutsOn } from '../hooks/useShortcut'
import { usePreference } from '../hooks/useSession'
import { useGames } from '../hooks/useGames'
import { COVER_MIN_WIDTH, useGridCoverSize } from '../hooks/useGridCoverSize'
import { useOffline } from '../hooks/useOffline'
import { useLookups } from '../hooks/useLookups'
import { useBackScroll } from '../hooks/useBackScroll'
import { useReloadScroll } from '../hooks/useReloadScroll'
import { useScrollToTop } from '../hooks/useScrollToTop'
import { STATUS_LABELS, type Game } from '../types/game'
import type { DateFormat } from '../types/auth'
import type { Lookup } from '../types/lookup'
import { dateRange, dateRangeSpan, formatDate, formatScore, yearOf } from '../lib/format'
import { preloadImage } from '../lib/cover'
import { parseRange } from '../lib/range'
import { AGE_UNITS, boundDays, describeAgeRange, inAgeRange } from '../lib/releaseAge'
import { UNKNOWN_COUNTRY, countryName, countryOrUnknown } from '../lib/countries'
import { foldCase, fuzzyMatch } from '../lib/fuzzy'
import { downloadGamesCsv } from '../lib/gamesCsv'
import { focusAtEnd } from '../lib/keyboard'
import { UNRELEASED_IMAGE, UNRELEASED_RING, isUnreleased } from '../lib/upcoming'
import { useFilterParams } from '../hooks/useFilterParams'
import { Emoji } from '../components/Emoji'


/** The line under a cover in the grid: what the grid is sorted by, so that
 * the order explains itself, or else the platform. The score is on the card
 * already, and the title is its name. */
function gridCaption(game: Game, sortField: string, dateFormat: DateFormat): string | undefined {
  const names = (items: { name: string }[] | null | undefined) => (items ?? []).map((item) => item.name).join(', ')
  switch (sortField) {
    case 'release_date':
      if (game.release_date_tbd) return 'TBD'
      return game.release_date ? formatDate(game.release_date, dateFormat) : undefined
    case 'logged_date':
      return game.logged_date ? formatDate(game.logged_date, dateFormat) : undefined
    case 'developers':
      return names(game.developers) || undefined
    case 'publishers':
      return names(game.publishers) || undefined
    case 'genres':
      return names(game.genres) || undefined
    default:
      return game.platform?.name
  }
}

/** A row's game menu in the table (see DataTable's `rowMenu`). A row is
 * wider than a phone's screen, and its tap highlight already marks it while
 * held: it does not sink in as well. */
function gameRowMenu(
  game: Game,
  renderRow: (triggerProps: ContextMenuTriggerProps<HTMLTableRowElement>) => ReactElement,
) {
  return (
    <GameMenuTrigger<HTMLTableRowElement> game={game} hint={false}>
      {renderRow}
    </GameMenuTrigger>
  )
}

/** Says that an option only looks at Played games: a quiet aside on the
 * label's baseline. */
function PlayedOnly() {
  return <span className="shrink-0 text-xs font-normal text-ink-faint">(played only)</span>
}

/** Every field a game can be missing, and how to tell it's missing: the
 * options behind the "Missing" filter below. Checked against `games.data`
 * client-side, same as every other GamesPage filter. */
const MISSING_FIELDS: Record<string, { label: string; test: (game: Game) => boolean; marker?: ReactNode }> = {
  cover: { label: 'No cover image', test: (g) => !g.cover_image_url },
  // Only games that have a cover count: without one there is nothing to crop,
  // and "No cover image" already covers them.
  portrait_crop: {
    label: 'No portrait crop',
    test: (g) =>
      !!g.cover_image_url && g.cover_focal_x == null && g.cover_focal_y == null && g.cover_zoom == null,
  },
  // A game whose date is TBD is not missing one: it has none to enter yet.
  release_date: { label: 'No release date', test: (g) => !g.release_date && !g.release_date_tbd },
  // Played games only: those are the ones Stats leaves out without one (see
  // playedGames in lib/stats), and the date is not missing from a game not
  // played yet. Marked as such wherever it is offered or applied.
  logged_date: {
    label: 'No logged date',
    test: (g) => g.status === 'played' && !g.logged_date,
    marker: <PlayedOnly />,
  },
  score: { label: 'No score', test: (g) => g.score == null },
  notes: { label: 'No notes', test: (g) => !g.notes },
  platform: { label: 'No platform', test: (g) => !g.platform },
  genres: { label: 'No genres', test: (g) => !g.genres || g.genres.length === 0 },
  developers: { label: 'No developers', test: (g) => !g.developers || g.developers.length === 0 },
  publishers: { label: 'No publishers', test: (g) => !g.publishers || g.publishers.length === 0 },
  // Games never identified through the game form's Identify button.
  igdb: { label: 'No IGDB link', test: (g) => g.igdb_id == null },
}

/** Every country the companies of a kind are from, by name, for a country
 * filter's options; and "Unknown" last, when some of them have none set. */
function countryOptions(companies: Lookup[]): FilterOption[] {
  const countries = new Set(companies.map(countryOrUnknown))
  const unknown = countries.delete(UNKNOWN_COUNTRY)
  const options = Array.from(countries, (code) => ({ value: code, label: countryName(code) })).sort((a, b) =>
    a.label.localeCompare(b.label),
  )
  return unknown ? [...options, { value: UNKNOWN_COUNTRY, label: 'Unknown' }] : options
}

/** Every year present in `dates`, newest first, for a year filter's options. */
function uniqueYears(dates: (string | null)[]): string[] {
  const years = new Set(dates.map(yearOf).filter(Boolean))
  return Array.from(years).sort((a, b) => Number(b) - Number(a))
}

/**
 * The raw, Notion-like view of the library: every game, one row each, sorted
 * and filtered on columns rather than browsed by status or date.
 */
export function GamesPage() {
  useDocumentTitle('Games')
  const games = useGames()
  const genres = useLookups('genres')
  const developers = useLookups('developers')
  const publishers = useLookups('publishers')
  const platforms = useLookups('platforms')
  const dateFormat = usePreference('date_format')
  const defaultView = usePreference('games_view')

  // Every filter, the search text and the view mode live in the URL (see
  // useFilterParams) rather than in local state: reloading the page, or
  // following a link somebody else built by hand (say, "metroidvanias in
  // grid view"), reproduces exactly this screen. `view` defaults to '' here
  // rather than to a concrete layout: an empty URL is what falls back to the
  // signed-in account's own preference below, while an explicit `?view=`
  // (typed by hand or set by clicking a toggle) always wins.
  const [filters, setFilter, setFilters] = useFilterParams({
    q: '',
    exact: '',
    status: '',
    genre: '',
    developer: '',
    publisher: '',
    developerCountry: '',
    publisherCountry: '',
    platform: '',
    missing: '',
    releaseYear: '',
    playedYear: '',
    playedAfter: '',
    view: '',
    sort: '',
    sortDir: '',
  })
  const {
    status,
    genre: genreSlug,
    developer: developerSlug,
    publisher: publisherSlug,
    developerCountry,
    publisherCountry,
    platform: platformSlug,
    missing,
    releaseYear,
    playedYear,
    playedAfter,
  } = filters
  const exactMatch = filters.exact === '1'
  const view = filters.view === 'grid' || filters.view === 'table' ? filters.view : defaultView

  // Sorting lives in the URL rather than component state, same as every
  // other filter here, the point being that it survives a switch between
  // table and grid view (both read the same sorted `rows` below) instead of
  // resetting every time, which is what a `useState` scoped to <DataTable>
  // used to do. A URL with no `sort` opens in the account's default order,
  // as one with no `view` opens in its default view; one with a `sort` runs
  // ascending unless it says otherwise.
  const defaultSortField = usePreference('games_sort')
  const defaultSortDesc = usePreference('games_sort_dir') === 'desc'
  const defaultSort = useMemo(
    () => ({ id: defaultSortField, desc: defaultSortDesc }),
    [defaultSortField, defaultSortDesc],
  )
  const sortField = filters.sort || defaultSort.id
  const sortDesc = filters.sort ? filters.sortDir === 'desc' : defaultSort.desc
  const sorting: SortingState = useMemo(() => [{ id: sortField, desc: sortDesc }], [sortField, sortDesc])
  const setSorting = useCallback(
    (updater: SortingState | ((old: SortingState) => SortingState)) => {
      const [next] = typeof updater === 'function' ? updater(sorting) : updater
      const isDefault = !next || (next.id === defaultSort.id && next.desc === defaultSort.desc)
      setFilters({
        sort: isDefault ? '' : next.id,
        sortDir: !isDefault && next.desc ? 'desc' : '',
      })
    },
    [sorting, defaultSort, setFilters],
  )

  const modal = useGameModal()
  const offline = useOffline()
  // N opens the "New game" panel, unless one is open already.
  useCommand({
    id: 'new-game',
    group: 'page',
    label: 'New game',
    icon: <PlusIcon className="size-4" />,
    shortcut: 'n',
    run: modal.openNew,
    enabled: !offline && !modal.game && !modal.creating,
  })
  const shortcutsOn = useShortcutsOn()
  // / puts the cursor in the search box, after what is written in it.
  const searchRef = useRef<HTMLDivElement>(null)
  useCommand({
    id: 'search-list',
    group: 'page',
    label: 'Search the games',
    icon: <SearchIcon className="size-4" />,
    shortcut: '/',
    run: () => focusAtEnd(searchRef.current?.querySelector('input')),
    enabled: !modal.game && !modal.creating,
  })
  // The other layout, as the switch beside the New game button offers it.
  useCommands(
    modal.game || modal.creating
      ? []
      : [
          {
            id: 'view',
            group: 'page',
            label: view === 'table' ? 'Show as grid' : 'Show as table',
            icon: view === 'table' ? <GridIcon className="size-4" /> : <TableIcon className="size-4" />,
            run: () => setFilter('view', view === 'table' ? 'grid' : 'table'),
          },
        ],
  )

  // The search box is local state, not `filters.q` directly: a value bound
  // straight to the URL snaps back to it on every re-render, and a fast
  // typist outruns how quickly a search-param update round-trips through
  // the router, dropping characters. Typed text is source of truth locally;
  // `filters.q` only seeds it once (so a reload or a hand-built link still
  // works) and is written back debounced, same as the filtering below.
  const [search, setSearch] = useState(filters.q)
  const debouncedSearch = useDebouncedValue(search, 150)

  useEffect(() => {
    setFilter('q', debouncedSearch)
    // Only the debounced value should push to the URL: filters.q itself is
    // deliberately not a dependency, or a change to any *other* filter
    // (which also updates `filters`) would re-fire this and re-set `q` to
    // whatever it already is, which is harmless but pointless churn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch])

  const releaseYears = useMemo(
    () => uniqueYears((games.data ?? []).map((g) => g.release_date)),
    [games.data],
  )
  const playedYears = useMemo(
    () => uniqueYears((games.data ?? []).map((g) => g.logged_date)),
    [games.data],
  )

  // Every field the "+ Filter" button can add, in the order it lists them
  // (and the order active pills render in). Genre, developer, publisher and
  // platform are `multi`: a game can carry several of each, and matching
  // "any of" the picked values is what the rows filter above does for them.
  const filterFields = useMemo<FilterField[]>(
    () => [
      { key: 'status', label: 'Status', kind: 'single', options: Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label })) },
      { key: 'genre', label: 'Genre', kind: 'multi', options: (genres.data ?? []).map((g) => ({ value: g.slug, label: g.name })) },
      { key: 'developer', label: 'Developer', kind: 'multi', options: (developers.data ?? []).map((d) => ({ value: d.slug, label: d.name })) },
      { key: 'publisher', label: 'Publisher', kind: 'multi', options: (publishers.data ?? []).map((p) => ({ value: p.slug, label: p.name })) },
      { key: 'developerCountry', label: 'Developer country', kind: 'multi', options: countryOptions(developers.data ?? []) },
      { key: 'publisherCountry', label: 'Publisher country', kind: 'multi', options: countryOptions(publishers.data ?? []) },
      { key: 'platform', label: 'Platform', kind: 'multi', options: (platforms.data ?? []).map((p) => ({ value: p.slug, label: p.name })) },
      { key: 'releaseYear', label: 'Release year', kind: 'single', options: releaseYears.map((year) => ({ value: year, label: year })) },
      { key: 'playedYear', label: 'Played year', kind: 'single', options: playedYears.map((year) => ({ value: year, label: year })) },
      {
        key: 'playedAfter',
        label: 'Played after release',
        kind: 'range',
        options: AGE_UNITS,
        summary: describeAgeRange,
        compare: (a, b) => boundDays(a) - boundDays(b),
      },
      {
        key: 'missing',
        label: 'Missing',
        kind: 'single',
        options: Object.entries(MISSING_FIELDS).map(([value, { label, marker }]) => ({ value, label, marker })),
      },
    ],
    [genres.data, developers.data, publishers.data, platforms.data, releaseYears, playedYears],
  )

  // Genre, developer, publisher and platform filters hold a comma-joined
  // list of slugs rather than one: a game can carry several genres or
  // developers, and matching "any of" the selected values (not "all of") is
  // what makes multi-selecting them useful.
  const genreSlugs = useMemo(() => (genreSlug ? genreSlug.split(',') : []), [genreSlug])
  const developerSlugs = useMemo(() => (developerSlug ? developerSlug.split(',') : []), [developerSlug])
  const publisherSlugs = useMemo(() => (publisherSlug ? publisherSlug.split(',') : []), [publisherSlug])
  const platformSlugs = useMemo(() => (platformSlug ? platformSlug.split(',') : []), [platformSlug])
  const developerCountries = useMemo(() => (developerCountry ? developerCountry.split(',') : []), [developerCountry])
  const publisherCountries = useMemo(() => (publisherCountry ? publisherCountry.split(',') : []), [publisherCountry])
  const playedAfterRange = useMemo(() => parseRange(playedAfter), [playedAfter])

  const rows = useMemo(() => {
    const needle = foldCase(debouncedSearch.trim())
    return (games.data ?? []).filter((game) => {
      if (needle) {
        const matches = exactMatch ? foldCase(game.title).includes(needle) : fuzzyMatch(debouncedSearch, game.title) != null
        if (!matches) return false
      }
      if (status && game.status !== status) return false
      if (genreSlugs.length && !game.genres?.some((g) => genreSlugs.includes(g.slug))) return false
      if (developerSlugs.length && !game.developers?.some((d) => developerSlugs.includes(d.slug))) return false
      if (publisherSlugs.length && !game.publishers?.some((p) => publisherSlugs.includes(p.slug))) return false
      if (developerCountries.length && !game.developers?.some((d) => developerCountries.includes(countryOrUnknown(d)))) return false
      if (publisherCountries.length && !game.publishers?.some((p) => publisherCountries.includes(countryOrUnknown(p)))) return false
      if (platformSlugs.length && !(game.platform && platformSlugs.includes(game.platform.slug))) return false
      if (missing && !MISSING_FIELDS[missing]?.test(game)) return false
      if (releaseYear && yearOf(game.release_date) !== releaseYear) return false
      if (playedYear && yearOf(game.logged_date) !== playedYear) return false
      if (playedAfterRange && !inAgeRange(game, playedAfterRange)) return false
      return true
    })
  }, [
    games.data,
    debouncedSearch,
    exactMatch,
    status,
    genreSlugs,
    developerSlugs,
    publisherSlugs,
    developerCountries,
    publisherCountries,
    platformSlugs,
    missing,
    releaseYear,
    playedYear,
    playedAfterRange,
  ])

  const stats = useMemo(() => {
    const scored = rows.filter((game) => game.score != null)
    const average = scored.length
      ? scored.reduce((sum, game) => sum + (game.score ?? 0), 0) / scored.length
      : null
    return {
      count: rows.length,
      average,
      releaseSpan: dateRangeSpan(rows.map((g) => g.release_date), dateFormat),
      releaseRange: dateRange(rows.map((g) => g.release_date), dateFormat),
      loggedSpan: dateRangeSpan(rows.map((g) => g.logged_date), dateFormat),
      loggedRange: dateRange(rows.map((g) => g.logged_date), dateFormat),
    }
  }, [rows, dateFormat])

  const columns = useMemo<ColumnDef<Game, unknown>[]>(
    () => [
      {
        accessorKey: 'title',
        header: 'Title',
        size: 260,
        cell: (info) => {
          const game = info.row.original
          const unreleased = isUnreleased(game)
          return (
            <span className="flex min-w-0 items-center gap-2.5">
              <CoverImage
                url={game.cover_image_url}
                size="sm"
                className={`h-9 w-7 rounded-[3px] bg-sunken ${unreleased ? UNRELEASED_RING : ''}`}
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
        cell: (info) => <PlatformBadge platform={info.row.original.platform} />,
      },
      {
        id: 'genres',
        header: 'Genres',
        size: 220,
        accessorFn: (game) => (game.genres ?? []).map((g) => g.name).join(', ') || undefined,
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
    ],
    [dateFormat],
  )

  // One sorted order shared by both views: the table renders it through
  // `table` directly, and the grid reads `sortedRows` off the same instance
  // so the two stay identical when switching between them.
  const table = useReactTable({
    data: rows,
    columns,
    // A game with nothing in the field sorted by comes after all those with
    // something, whichever way: an order by release date starts with the
    // dates, not with the games that have none. Each field's first
    // direction is set too, rather than guessed from the first row's value,
    // which an empty one would get wrong. Only the score starts highest.
    defaultColumn: { sortUndefined: 'last', sortDescFirst: false },
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })
  const sortedRows = table.getRowModel().rows.map((row) => row.original)
  // A library with no games at all is not one the filters emptied.
  const emptyMessage = games.data?.length === 0 ? 'No games yet.' : 'No games match these filters.'
  const [coverSize, setCoverSize] = useGridCoverSize()

  // The list scrolls in a region of its own, under the filters.
  const listRef = useRef<HTMLDivElement>(null)
  useReloadScroll(() => listRef.current, games.data != null)
  useBackScroll(() => listRef.current, games.data != null)
  useScrollToTop(() => listRef.current)

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 py-3 sm:px-6">
        <div ref={searchRef} className="relative order-1 min-w-0 flex-1 sm:order-none sm:flex-none">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-faint" />
          <Field
            label=""
            aria-label="Search games"
            aria-keyshortcuts={shortcutsOn ? '/' : undefined}
            autoComplete="off"
            spellCheck={false}
            placeholder="Search games…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => event.key === 'Escape' && event.currentTarget.blur()}
            className={`h-9 w-full pl-7 sm:w-56 ${search ? 'pr-[4.5rem]' : 'pr-10'}`}
          />
          <div className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-0.5">
            <button
              type="button"
              onClick={() => setFilter('exact', exactMatch ? '' : '1')}
              aria-label="Exact match"
              aria-pressed={exactMatch}
              data-tooltip="Exact match"
              className={[
                'flex h-5 items-center justify-center rounded-[4px] px-1 text-[10px] font-semibold transition-colors duration-75',
                exactMatch ? 'bg-accent-soft text-accent' : 'text-ink-faint hover:bg-hover hover:text-ink-muted',
              ].join(' ')}
            >
              Aa
            </button>
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="flex size-5 items-center justify-center rounded-full text-ink-faint transition-colors duration-75 hover:bg-hover hover:text-ink"
              >
                <XIcon className="size-3.5" />
              </button>
            )}
          </div>
        </div>

        <FilterBar fields={filterFields} values={filters} onChange={(key, value) => setFilter(key as keyof typeof filters, value)} />

        <div className="order-5 ml-auto flex items-center gap-2 sm:order-none">
          <GridSortControl table={table} defaultSort={defaultSort} hideAtRest={view === 'table'} />
          {view === 'grid' && <CoverSizeButton size={coverSize} onChange={setCoverSize} />}
          {/* What the view shows, as it shows it: built here, so offline too. */}
          <button
            type="button"
            onClick={() => downloadGamesCsv(sortedRows)}
            disabled={sortedRows.length === 0}
            aria-label="Download these games as CSV"
            data-tooltip="Download as CSV"
            className="flex size-8 items-center justify-center rounded-control text-ink-faint transition-colors duration-75 hover:bg-hover hover:text-ink-muted disabled:pointer-events-none disabled:opacity-45"
          >
            <DownloadIcon className="size-4" />
          </button>
          <div className="relative flex items-center gap-0.5 rounded-control bg-sunken p-0.5">
            <SlidingThumb selected={view} />
            <button
              type="button"
              onClick={() => setFilter('view', 'table')}
              aria-label="Table view"
              data-tooltip="Table"
              aria-pressed={view === 'table'}
              data-selected={view === 'table'}
              data-no-tap
              className={[
                'relative flex size-7 items-center justify-center rounded-[3px] transition-colors duration-75',
                view === 'table' ? 'text-ink' : 'text-ink-faint hover:text-ink-muted',
              ].join(' ')}
            >
              <TableIcon className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => setFilter('view', 'grid')}
              aria-label="Grid view"
              data-tooltip="Grid"
              aria-pressed={view === 'grid'}
              data-selected={view === 'grid'}
              data-no-tap
              className={[
                'relative flex size-7 items-center justify-center rounded-[3px] transition-colors duration-75',
                view === 'grid' ? 'text-ink' : 'text-ink-faint hover:text-ink-muted',
              ].join(' ')}
            >
              <GridIcon className="size-4" />
            </button>
          </div>
        </div>

        <Button
          variant="primary"
          className="order-6 sm:order-none"
          onClick={modal.openNew}
          disabled={offline}
          data-tooltip="Create a game"
          data-tooltip-kbd="N"
          aria-keyshortcuts={shortcutsOn ? 'n' : undefined}
        >
          <PlusIcon className="size-4" />
          New game
        </Button>
      </div>

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto scrollbar-persistent px-4 py-3 sm:px-6">
        {games.isError && !offline && <Notice tone="error">{errorMessage(games.error)}</Notice>}
        {games.isPending && <p className="text-[13px] text-ink-faint">Loading…</p>}
        {games.data && view === 'table' && (
          <DataTable
            table={table}
            onRowClick={modal.openGame}
            onRowPointerEnter={(game) => preloadImage(game.cover_image_url)}
            rowMenu={gameRowMenu}
            emptyMessage={emptyMessage}
          />
        )}
        {games.data && view === 'grid' && (
          <>
            {sortedRows.length === 0 ? (
              <p className="px-1 py-6 text-[13px] text-ink-faint">{emptyMessage}</p>
            ) : (
              <div
                className="grid gap-x-4 gap-y-6"
                style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${COVER_MIN_WIDTH[coverSize]}px, 1fr))` }}
              >
                {sortedRows.map((game) => (
                  <GameCoverCard
                    key={game.id}
                    game={game}
                    onClick={() => modal.openGame(game)}
                    caption={gridCaption(game, sortField, dateFormat)}
                    className="w-full"
                  />
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <GamesStats stats={stats} />
    </div>
  )
}
