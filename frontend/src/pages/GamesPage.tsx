import { useCallback, useDeferredValue, useEffect, useMemo, useRef, type ReactElement } from 'react'

import { getCoreRowModel, getSortedRowModel, useReactTable, type SortingState } from '@tanstack/react-table'

import { COMMANDS } from '../commands/catalogue'
import { useCommand, useCommands, useKeyHint } from '../commands/registry'
import { CoverSizeButton } from '../components/CoverSizeButton'
import { DataTable } from '../components/DataTable'
import { Emoji } from '../components/Emoji'
import { Empty } from '../components/Empty'
import { FilterBar } from '../components/FilterBar'
import { FilterLinks } from '../components/FilterLinks'
import { GameMenuTrigger } from '../components/GameContextMenu'
import { GameCoverCard } from '../components/GameCoverCard'
import { GamesFigures } from '../components/GamesFigures'
import { GamesStats } from '../components/GamesStats'
import { GamesViewButton } from '../components/GamesViewButton'
import { GridSortControl } from '../components/GridSortControl'
import { DownloadIcon, GridIcon, SectionsIcon, StarIcon, TableIcon } from '../components/icons'
import { NewGameButton } from '../components/NewGameButton'
import { PhoneHeader } from '../components/PageHeader'
import { PhoneFilters } from '../components/PhoneFilters'
import { Loading } from '../components/Loading'
import { ErrorNotice } from '../components/Notice'
import { SearchBox } from '../components/SearchBox'
import { SegmentedControl, type SegmentedOption } from '../components/SegmentedControl'
import { useArrowSelection } from '../hooks/useArrowSelection'
import { useConsoleSummary } from '../hooks/useConsoleSummary'
import { useBackScroll } from '../hooks/useBackScroll'
import type { ContextMenuTriggerProps } from '../hooks/useContextMenu'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useFilterParams } from '../hooks/useFilterParams'
import { useGameModal } from '../hooks/useGameModal'
import { useGames } from '../queries/useGames'
import { COVER_MIN_WIDTH, PHONE_COVER_COLUMNS, useGridCoverSize } from '../hooks/useGridCoverSize'
import { usePageSearch } from '../hooks/usePageSearch'
import { useLookups } from '../queries/useLookups'
import { useOffline } from '../queries/useOffline'
import { useReloadScroll } from '../hooks/useReloadScroll'
import { useScrollbarWidth } from '../hooks/useScrollbarWidth'
import { useScrollToTop } from '../hooks/useScrollToTop'
import { useSearchText } from '../hooks/useSearchText'
import { useTopBar } from '../hooks/useTopBar'
import { usePreference } from '../queries/useSession'
import { preloadImage } from '../lib/cover'
import { dateRange, dateRangeSpan, formatDate, pluralize } from '../lib/format'
import type { FilterField } from '../lib/filterFields'
import { MISSING_FIELDS, countryOptions, filterGames, uniqueYears } from '../lib/gameFilters'
import { gameSections, NO_SCORE } from '../lib/gameSections'
import { downloadGamesCsv } from '../lib/gamesCsv'
import { focusAtEnd } from '../lib/keyboard'
import { AGE_UNITS, boundDays, describeAgeRange } from '../lib/releaseAge'
import type { DateFormat, GamesView } from '../types/auth'
import { STATUS_LABELS, type Game } from '../types/game'
import { gameColumns } from './gameColumns'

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

const VIEW_OPTIONS: SegmentedOption<GamesView>[] = [
  { value: 'table', label: 'Table view', tooltip: 'Table', icon: TableIcon },
  { value: 'grid', label: 'Grid view', tooltip: 'Grid', icon: GridIcon },
  { value: 'sections', label: 'Sections view', tooltip: 'Sections', icon: SectionsIcon },
]

/**
 * The raw, Notion-like view of the library: every game, one row each, sorted
 * and filtered on columns rather than browsed by status or date.
 */
export function GamesPage() {
  useDocumentTitle('Games')
  const phone = useTopBar() !== null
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
  const [chosen, setFilter, setFilters] = useFilterParams({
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
  // The controls show what is chosen at once, and the games follow as soon
  // as they are drawn, without holding up anything that moves meanwhile.
  const filters = useDeferredValue(chosen)
  const {
    status,
    genre,
    developer,
    publisher,
    developerCountry,
    publisherCountry,
    platform,
    missing,
    releaseYear,
    playedYear,
    playedAfter,
  } = filters
  const exactMatch = filters.exact === '1'
  /** The view an address asks for, or the account's own. A phone has no room
   * for the table, held upright: it shows the covers. */
  function viewOf(value: string) {
    const asked = VIEW_OPTIONS.find((option) => option.value === value)?.value ?? defaultView
    return phone && asked === 'table' ? 'grid' : asked
  }
  const view = viewOf(filters.view)
  const chosenView = viewOf(chosen.view)

  // Sorting lives in the URL rather than component state, same as every
  // other filter here, so that it survives a switch between table and grid
  // view (both read the same sorted `rows` below). A URL with no `sort`
  // opens in the account's default order, as one with no `view` opens in its
  // default view; one with a `sort` runs ascending unless it says otherwise.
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
  // The same function every time, for the covers not to be drawn again.
  const openGameRef = useRef(modal.openGame)
  useEffect(() => {
    openGameRef.current = modal.openGame
  })
  const openGame = useCallback((game: Game) => openGameRef.current(game), [])
  const offline = useOffline()
  // On a phone, the + of the bottom bar is this page's button.
  useCommand(COMMANDS.newGame, { run: modal.openNew, enabled: phone && !offline })
  const search = useSearchText(chosen.q, (q) => setFilter('q', q, true))
  const debouncedSearch = useDeferredValue(search.debounced)
  const phoneSearch = usePageSearch({
    label: 'Search games',
    text: search.text,
    setText: search.setText,
    shown: debouncedSearch,
    scroller: () => listRef.current,
  })

  // / puts the cursor in the search box, after what is written in it.
  const searchRef = useRef<HTMLDivElement>(null)
  useCommand(COMMANDS.searchGames, {
    run: () => (phone ? phoneSearch.open() : focusAtEnd(searchRef.current?.querySelector('input'))),
  })
  const searchKey = useKeyHint(COMMANDS.searchGames)
  // The other layouts, as the switch beside the New game button offers them.
  useCommands([
    { command: COMMANDS.showAsGrid, run: () => setFilter('view', 'grid'), enabled: view !== 'grid' },
    { command: COMMANDS.showAsTable, run: () => setFilter('view', 'table'), enabled: view !== 'table' && !phone },
    { command: COMMANDS.showAsSections, run: () => setFilter('view', 'sections'), enabled: view !== 'sections' },
  ])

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
  // "any of" the picked values is what filterGames does for them.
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
        options: Object.entries(MISSING_FIELDS).map(([value, { label, playedOnly }]) => ({
          value,
          label,
          marker: playedOnly && <PlayedOnly />,
        })),
      },
    ],
    [genres.data, developers.data, publishers.data, platforms.data, releaseYears, playedYears],
  )

  const rows = useMemo(
    () =>
      filterGames(games.data ?? [], {
        search: debouncedSearch,
        exactMatch,
        status,
        genre,
        developer,
        publisher,
        developerCountry,
        publisherCountry,
        platform,
        missing,
        releaseYear,
        playedYear,
        playedAfter,
      }),
    [
      games.data,
      debouncedSearch,
      exactMatch,
      status,
      genre,
      developer,
      publisher,
      developerCountry,
      publisherCountry,
      platform,
      missing,
      releaseYear,
      playedYear,
      playedAfter,
    ],
  )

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

  // The filters in use, as the URL names them, with the search as `search`.
  const activeFilters = Object.fromEntries(
    Object.entries({
      search: debouncedSearch.trim(),
      exact: debouncedSearch.trim() && exactMatch ? 'yes' : '',
      status,
      genre,
      developer,
      publisher,
      developerCountry,
      publisherCountry,
      platform,
      missing,
      releaseYear,
      playedYear,
      playedAfter,
    }).filter(([, value]) => value),
  )
  const anyFilter = Object.keys(activeFilters).length > 0
  useConsoleSummary(
    games.data ? JSON.stringify(activeFilters) : null,
    'Showing games',
    anyFilter ? { count: rows.length, total: games.data?.length ?? 0, ...activeFilters } : { count: rows.length },
  )

  const columns = useMemo(() => gameColumns(dateFormat, sortDesc), [dateFormat, sortDesc])

  // One sorted order shared by every view: the table renders it through
  // `table` directly, and the covers read `shownGames` off the same instance.
  // Only the sections move the games with nothing to sort by to the end. The
  // app does not use React Compiler, the only thing the warning is about.
  // oxlint-disable-next-line react/incompatible-library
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
  const sortedGames = table.getRowModel().rows.map((row) => row.original)
  const sections = view === 'sections' ? gameSections(sortedGames, sortField) : null
  const shownGames = sections ? sections.flatMap((section) => section.games) : sortedGames
  const [coverSize, setCoverSize] = useGridCoverSize()

  // The toolbar's smaller controls, found by typing in the palette (the
  // sort's, the cover size's and "+ Filter" bind their own): the search
  // box's "Aa" while there is a search, every filter at once, and the
  // download.
  const filtered = filterFields.some((field) => chosen[field.key as keyof typeof chosen])
  const clearFilters = () => setFilters(Object.fromEntries(filterFields.map((field) => [field.key, ''])))
  useCommands([
    { command: COMMANDS.exactMatchOn, run: () => setFilter('exact', '1'), enabled: !exactMatch && search.text !== '' },
    { command: COMMANDS.exactMatchOff, run: () => setFilter('exact', ''), enabled: exactMatch && search.text !== '' },
    {
      command: COMMANDS.clearFilters,
      run: clearFilters,
      enabled: filtered,
    },
    { command: COMMANDS.downloadCsv, run: () => downloadGamesCsv(shownGames), enabled: shownGames.length > 0 },
  ])

  // The list scrolls in a region of its own, under the filters.
  const listRef = useRef<HTMLDivElement>(null)
  // The grid's right edge stays in line with the toolbar's.
  useScrollbarWidth(listRef)
  useReloadScroll(() => listRef.current, games.data != null)
  useBackScroll(() => listRef.current, games.data != null, JSON.stringify(filters))
  useScrollToTop(() => listRef.current)
  // The arrow keys move through the grid's covers or the table's rows.
  const itemsRef = useRef<HTMLElement>(null)
  const setItems = useCallback((node: HTMLElement | null) => {
    itemsRef.current = node
  }, [])
  useArrowSelection({
    items: itemsRef,
    scroller: listRef,
    search: searchRef,
    settled: search.text === debouncedSearch,
    isList: view === 'table',
    // The panel's cover, as the pointer reaching a card does.
    onRest: (index) => preloadImage(shownGames[index]?.cover_image_url),
  })

  /** A grid of covers: the whole list, or one of its sections. */
  const covers = (games: Game[]) => (
    <div
      data-arrows="covers"
      className="grid gap-x-3 gap-y-5 sm:gap-x-4 sm:gap-y-6"
      style={{
        gridTemplateColumns: phone
          ? `repeat(${PHONE_COVER_COLUMNS[coverSize]}, minmax(0, 1fr))`
          : `repeat(auto-fill, minmax(${COVER_MIN_WIDTH[coverSize]}px, 1fr))`,
      }}
    >
      {games.map((game) => (
        <GameCoverCard
          key={game.id}
          game={game}
          onClick={openGame}
          caption={gridCaption(game, sortField, dateFormat)}
          // Under a section's heading, which stays at the top.
          className={sections ? 'w-full scroll-mt-14 scroll-mb-3' : 'w-full scroll-my-3'}
          small={phone && coverSize === 'small'}
        />
      ))}
    </div>
  )

  const filterProps = {
    fields: filterFields,
    values: chosen,
    onChange: (key: string, value: string) => setFilter(key as keyof typeof chosen, value),
  }
  const exactChosen = chosen.exact === '1'
  const exactMatchButton = (
    <button
      type="button"
      onClick={() => setFilter('exact', exactChosen ? '' : '1')}
      aria-label="Exact match"
      aria-pressed={exactChosen}
      data-tooltip="Exact match"
      className={[
        'relative flex h-5 items-center justify-center rounded-[4px] px-1 text-[10px] font-semibold transition-colors duration-75',
        // As easy to press as the icons beside it.
        'max-sm:text-xs max-sm:before:absolute max-sm:before:-inset-2.5',
        exactChosen ? 'bg-accent-soft text-accent' : 'text-ink-faint hover:bg-hover hover:text-ink-muted',
      ].join(' ')}
    >
      Aa
    </button>
  )
  const total = games.data?.length ?? 0
  const summary = rows.length === total ? pluralize(total, 'game') : `${rows.length} of ${pluralize(total, 'game')}`

  const phoneHeader = (
    <PhoneHeader title="Games" search={phoneSearch} searchExtra={exactMatchButton}>
      <GamesViewButton
        table={table}
        sort={chosen.sort ? { id: chosen.sort, desc: chosen.sortDir === 'desc' } : defaultSort}
        defaultSort={defaultSort}
        view={chosenView}
        onView={(next) => setFilter('view', next)}
        coverSize={coverSize}
        onCoverSize={setCoverSize}
        onDownload={shownGames.length > 0 ? () => downloadGamesCsv(shownGames) : undefined}
      />
      <PhoneFilters {...filterProps} onClear={clearFilters} summary={summary} />
    </PhoneHeader>
  )

  // Over the first pixel of the list: on a screen whose pixels do not line up
  // with it, the covers would show in a hairline between this and a section's
  // heading.
  const toolbar = (
    <div className="relative z-20 -mb-px flex shrink-0 flex-wrap items-center gap-2 bg-canvas px-(--page-pad) py-3">
      <SearchBox
        ref={searchRef}
        label="Search games"
        value={search.text}
        onChange={search.setText}
        aria-keyshortcuts={searchKey['aria-keyshortcuts']}
        className="min-w-0"
        fieldClassName="sm:w-56"
        extra={exactMatchButton}
      />

      <FilterBar {...filterProps} />

      {/* These and "New game" go to another line together. */}
      <div className="ml-auto flex items-center gap-1.5 md:gap-2">
        <GridSortControl table={table} defaultSort={defaultSort} inTable={view === 'table'} />
        <CoverSizeButton size={coverSize} onChange={setCoverSize} hidden={view === 'table'} />
        {/* What the view shows, as it shows it: built here, so offline too. */}
        <button
          type="button"
          onClick={() => downloadGamesCsv(shownGames)}
          disabled={shownGames.length === 0}
          aria-label="Download these games as CSV"
          data-tooltip="Download as CSV"
          className="flex size-8 items-center justify-center rounded-control text-ink-faint transition-colors duration-75 hover:bg-hover hover:text-ink-muted disabled:pointer-events-none disabled:opacity-45"
        >
          <DownloadIcon className="size-4" />
        </button>
        <SegmentedControl
          aria-label="View"
          options={VIEW_OPTIONS}
          value={chosenView}
          onChange={(next) => setFilter('view', next)}
          className="h-8"
        />
        <NewGameButton />
      </div>
    </div>
  )

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {phone ? phoneHeader : toolbar}

      {/* Never sideways: in a narrow window the room for the selection's ring
          is wider than the page's edge. */}
      <div
        ref={listRef}
        className={[
          'min-h-0 flex-1 overflow-x-hidden overflow-y-auto scrollbar-persistent pb-3',
          // Clear of the line of filters laid over it (see PhoneFilters).
          phone && filtered ? 'pt-14.5 [&::-webkit-scrollbar-track]:mt-11.5' : 'pt-3',
        ].join(' ')}
      >
        <div className="pl-(--page-pad) pr-[max(0px,calc(var(--page-pad)-var(--scrollbar,0px)))]">
          {phone && total > 0 && <GamesFigures stats={stats} total={total} summary={summary} />}
          {!offline && <ErrorNotice error={games.error} />}
          {games.isPending && <Loading />}
          {/* A library with no games at all is not one the filters emptied. */}
          {games.data && shownGames.length === 0 && (
            <Empty search centred>{games.data.length === 0 ? 'No games yet.' : 'No games match these filters.'}</Empty>
          )}
          {shownGames.length > 0 && view === 'table' && (
            <FilterLinks>
              <DataTable
                table={table}
                onRowClick={modal.openGame}
                onRowPointerEnter={(game) => preloadImage(game.cover_image_url)}
                rowMenu={gameRowMenu}
                bodyRef={setItems}
              />
            </FilterLinks>
          )}
          {view === 'grid' && shownGames.length > 0 && <div ref={setItems}>{covers(shownGames)}</div>}
          {sections && (
            <div ref={setItems} className="-mt-8 max-sm:-mt-5">
              {sections.map(({ label, games }) => (
                // No box of its own, so that its heading stays at the top
                // until the next one covers it. Pushed out by the end of its
                // section, they would flicker by in a fast scroll.
                <section key={label} aria-label={label} className="contents">
                  {/* Over the covers that scroll under it, and the ring of
                      a selected one, which is a little wider. */}
                  <h2 className="sticky -top-3 z-10 -mx-2 mt-5 flex items-center gap-1.5 bg-canvas px-2 pt-3 pb-2.5 text-base font-semibold tracking-tight text-ink">
                    {/* A score alone could be anything. */}
                    {sortField === 'score' && label !== NO_SCORE && <StarIcon className="size-4 text-ink-faint" />}
                    <Emoji value={label} />
                    <span aria-hidden="true" className="mx-2 h-px flex-1 bg-line" />
                    <span className="text-xs font-normal tracking-normal text-ink-faint tabular-nums">{games.length}</span>
                  </h2>
                  {covers(games)}
                </section>
              ))}
            </div>
          )}
        </div>
      </div>

      {!phone && <GamesStats stats={stats} total={total} dateFormat={dateFormat} />}
    </div>
  )
}
