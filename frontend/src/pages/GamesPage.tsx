import { useCallback, useDeferredValue, useEffect, useMemo, useRef, type ReactElement } from 'react'

import { getCoreRowModel, getSortedRowModel, useReactTable, type SortingState } from '@tanstack/react-table'

import { COMMANDS } from '../commands/catalogue'
import { useCommand, useCommands, useKeyHint } from '../commands/registry'
import { CoverGrid, CoverSections } from '../components/CoverGrid'
import { CoverSizeButton } from '../components/CoverSizeButton'
import { DataTable } from '../components/DataTable'
import { Empty } from '../components/Empty'
import { FilterBar } from '../components/FilterBar'
import { FilterLinks } from '../components/FilterLinks'
import { GameMenuTrigger } from '../components/GameContextMenu'
import { GamesFigures } from '../components/GamesFigures'
import { GamesStats } from '../components/GamesStats'
import { GamesViewButton } from '../components/GamesViewButton'
import { GridSortControl } from '../components/GridSortControl'
import { DownloadIcon, GridIcon, SectionsIcon, TableIcon } from '../components/icons'
import { NewGameButton } from '../components/NewGameButton'
import { PhoneHeader } from '../components/PageHeader'
import { PhoneFilters } from '../components/PhoneFilters'
import { Loading } from '../components/Loading'
import { ErrorNotice } from '../components/Notice'
import { SearchBox } from '../components/SearchBox'
import { SearchToggle } from '../components/SearchToggle'
import { SegmentedControl, type SegmentedOption } from '../components/SegmentedControl'
import { useArrowSelection } from '../hooks/useArrowSelection'
import { useConsoleSummary } from '../hooks/useConsoleSummary'
import { useBackScroll } from '../hooks/useBackScroll'
import type { ContextMenuTriggerProps } from '../hooks/useContextMenu'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useFilterParams } from '../hooks/useFilterParams'
import { useGameModal } from '../hooks/useGameModal'
import { useGames } from '../queries/useGames'
import { useGridCoverSize } from '../hooks/useGridCoverSize'
import { useOpening } from '../hooks/useOpening'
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
import { dateRange, dateRangeSpan, pluralize } from '../lib/format'
import type { FilterField } from '../lib/filterFields'
import { MISSING_FIELDS, countryOptions, filterGames, uniqueYears } from '../lib/gameFilters'
import { gameSections } from '../lib/gameSections'
import { downloadGamesCsv } from '../lib/gamesCsv'
import { focusAtEnd } from '../lib/keyboard'
import { notLoaded } from '../lib/notLoaded'
import { AGE_UNITS, boundDays, describeAgeRange } from '../lib/releaseAge'
import type { GamesView } from '../types/auth'
import { STATUS_LABELS, type Game } from '../types/game'
import { gameColumns, gameRowText } from './gameColumns'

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
  const defaultView = usePreference(phone ? 'games_view_phone' : 'games_view')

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
    genreMatch: '',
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
    genreMatch,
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
   * for the table, held upright: it shows the account's own there too. */
  function viewOf(value: string) {
    const asked = VIEW_OPTIONS.find((option) => option.value === value)?.value
    return asked && !(phone && asked === 'table') ? asked : defaultView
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

  const gamesNotLoaded = notLoaded(games)
  const genresNotLoaded = notLoaded(genres)
  const developersNotLoaded = notLoaded(developers)
  const publishersNotLoaded = notLoaded(publishers)
  const platformsNotLoaded = notLoaded(platforms)

  // Every field the "+ Filter" button can add, in the order it lists them
  // (and the order active pills render in). Genre, developer, publisher and
  // platform are `multi`: a game needs any of the picked values, or all of
  // the genres if asked (see filterGames).
  const filterFields = useMemo<FilterField[]>(
    () => [
      { key: 'status', label: 'Status', kind: 'single', options: Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label })) },
      { key: 'genre', label: 'Genre', kind: 'multi', options: (genres.data ?? []).map((g) => ({ value: g.slug, label: g.name })), notLoaded: genresNotLoaded, matchKey: 'genreMatch' },
      { key: 'developer', label: 'Developer', kind: 'multi', options: (developers.data ?? []).map((d) => ({ value: d.slug, label: d.name })), notLoaded: developersNotLoaded },
      { key: 'publisher', label: 'Publisher', kind: 'multi', options: (publishers.data ?? []).map((p) => ({ value: p.slug, label: p.name })), notLoaded: publishersNotLoaded },
      { key: 'developerCountry', label: 'Developer country', kind: 'multi', options: countryOptions(developers.data ?? []), notLoaded: developersNotLoaded },
      { key: 'publisherCountry', label: 'Publisher country', kind: 'multi', options: countryOptions(publishers.data ?? []), notLoaded: publishersNotLoaded },
      { key: 'platform', label: 'Platform', kind: 'multi', options: (platforms.data ?? []).map((p) => ({ value: p.slug, label: p.name })), notLoaded: platformsNotLoaded },
      { key: 'releaseYear', label: 'Release year', kind: 'single', options: releaseYears.map((year) => ({ value: year, label: year })), notLoaded: gamesNotLoaded },
      { key: 'playedYear', label: 'Year played', kind: 'single', options: playedYears.map((year) => ({ value: year, label: year })), notLoaded: gamesNotLoaded },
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
    [
      genres.data,
      genresNotLoaded,
      developers.data,
      developersNotLoaded,
      publishers.data,
      publishersNotLoaded,
      platforms.data,
      platformsNotLoaded,
      releaseYears,
      playedYears,
      gamesNotLoaded,
    ],
  )

  const rows = useMemo(
    () =>
      filterGames(games.data ?? [], {
        search: debouncedSearch,
        exactMatch,
        status,
        genre,
        genreMatch,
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
      genreMatch,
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
      genreMatch,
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
  const rowText = useCallback((game: Game) => gameRowText(game, dateFormat), [dateFormat])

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
  const sortedRows = table.getRowModel().rows
  // The same lists from one render to the next, for the covers not to be
  // drawn again.
  const sortedGames = useMemo(() => sortedRows.map((row) => row.original), [sortedRows])
  const sections = useMemo(
    () => (view === 'sections' ? gameSections(sortedGames, sortField) : null),
    [view, sortedGames, sortField],
  )
  const shownGames = sections ? sections.flatMap((section) => section.games) : sortedGames
  const [coverSize, setCoverSize] = useGridCoverSize()
  const opening = useOpening()

  // The toolbar's smaller controls, found by typing in the palette (the
  // sort's, the cover size's and "+ Filter" bind their own): the search
  // box's "Aa" while there is a search, every filter at once, and the
  // download.
  const filtered = filterFields.some((field) => chosen[field.key as keyof typeof chosen])
  const clearFilters = () => setFilters({ ...Object.fromEntries(filterFields.map((field) => [field.key, ''])), genreMatch: '' })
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

  const covers = { onOpenGame: openGame, sortField, dateFormat, coverSize, phone, opening }

  const filterProps = {
    fields: filterFields,
    values: chosen,
    onChange: (key: string, value: string) =>
      // With fewer than two genres there is nothing to match all of.
      setFilters({ [key]: value, ...(key === 'genre' && !value.includes(',') && { genreMatch: '' }) }),
  }
  const exactChosen = chosen.exact === '1'
  const exactMatchButton = (
    <SearchToggle
      on={exactChosen}
      onClick={() => setFilter('exact', exactChosen ? '' : '1')}
      aria-label="Exact match"
      aria-pressed={exactChosen}
      data-tooltip="Exact match"
    >
      Aa
    </SearchToggle>
  )
  const total = games.data?.length ?? 0
  const count = rows.length === total ? pluralize(total, 'game') : `${rows.length} of ${pluralize(total, 'game')}`
  const summary = games.data ? count : ''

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
    // Positioned for what lies over the list (see stretch).
    <div className="relative flex h-full flex-col overflow-hidden">
      {phone ? phoneHeader : toolbar}

      {/* Never sideways: in a narrow window the room for the selection's ring
          is wider than the page's edge. */}
      <div
        ref={listRef}
        data-page-scroll=""
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto scrollbar-persistent pt-[calc(var(--page-top)+0.75rem)] pb-3"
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
                rowText={rowText}
                opening={opening}
                bodyRef={setItems}
              />
            </FilterLinks>
          )}
          {view === 'grid' && shownGames.length > 0 && (
            <div ref={setItems}>
              <CoverGrid games={shownGames} {...covers} />
            </div>
          )}
          {sections && (
            <div ref={setItems} className="-mt-8 max-sm:-mt-5">
              <CoverSections sections={sections} {...covers} />
            </div>
          )}
        </div>
      </div>

      {!phone && games.data && <GamesStats stats={stats} total={total} dateFormat={dateFormat} />}
    </div>
  )
}
