import { startTransition, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'

import { COMMANDS } from '../commands/catalogue'
import { useCommand } from '../commands/registry'
import { BarButton } from '../components/BarButton'
import { BarList } from '../components/BarList'
import { Dropdown } from '../components/Dropdown'
import { Empty } from '../components/Empty'
import { Fade } from '../components/Fade'
import { GenreMap } from '../components/GenreMap'
import { ChevronDownIcon, ChevronLeftIcon, WarningIcon, XIcon } from '../components/icons'
import { Loading } from '../components/Loading'
import { ErrorNotice } from '../components/Notice'
import { NavIcon } from '../components/NavIcon'
import { PageHeader } from '../components/PageHeader'
import { PlayedChart } from '../components/PlayedChart'
import { Popover } from '../components/Popover'
import { ScoreHistogram } from '../components/ScoreHistogram'
import { SegmentedControl, type SegmentedOption } from '../components/SegmentedControl'
import { SheetRow } from '../components/SheetRow'
import { useConsoleSummary } from '../hooks/useConsoleSummary'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useHistoryParam } from '../hooks/useHistoryParam'
import { useSwipePager } from '../hooks/useSwipePager'
import { useGameModal } from '../hooks/useGameModal'
import { useGames } from '../queries/useGames'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { useOffline } from '../queries/useOffline'
import { usePhone } from '../hooks/usePhone'
import { formatScore } from '../lib/format'
import { daysAfterRelease } from '../lib/releaseAge'
import { FOLD_TIMING, OPEN_TIMING, slideHeight } from '../lib/slideHeight'
import {
  averageScore,
  breakdown,
  byTimeAfterRelease,
  countryBreakdown,
  formatAfterRelease,
  formatYears,
  inYear,
  monthLabel,
  monthBuckets,
  playedGames,
  playedYears,
  releaseAge,
  scoreBins,
  yearBuckets,
  type BreakdownKind,
  type Highlight,
} from '../lib/stats'
import { PrototypePanel } from '../prototype/PrototypePanel'
import { useVariant } from '../prototype/variants'
import type { Game } from '../types/game'
import { isCompanyKind } from '../types/lookup'

/** Rows of the breakdown before it scrolls, below `lg`, where it sits on its
 * own above Scores rather than beside it. From `lg` up the column beside it
 * decides instead (see useAlignedRows). */
const STACKED_ROWS = 8

/** How many rows a breakdown list shows below `lg` before "Show all": there
 * it grows with the page, like the Dashboard's status tabs, rather than
 * scrolling inside itself, which took the page's scroll and the swipe
 * between tabs whenever a touch started on it. */
const PHONE_ROWS = 10

/** What a game's line says in the preview of a breakdown row: the month it
 * was played in, and the year too unless the page is about one. */
function loggedMonth(year: string) {
  return (game: Game) => (game.logged_date ? monthLabel(game.logged_date, !year) : null)
}

/** And in the preview of an age band: how long after its release. */
function timeAfterRelease(game: Game) {
  const days = daysAfterRelease(game)
  return days == null ? null : formatAfterRelease(days)
}

const BREAKDOWN_OPTIONS: SegmentedOption<BreakdownKind>[] = [
  { value: 'platforms', label: 'Platforms' },
  { value: 'genres', label: 'Genres' },
  { value: 'developers', label: 'Developers' },
  { value: 'publishers', label: 'Publishers' },
]

type View = 'time' | 'map'

const VIEW_OPTIONS: SegmentedOption<View>[] = [
  { value: 'time', label: 'Over time' },
  { value: 'map', label: 'Genre map' },
]

/** The same on a phone, where the view is the title of the page. */
const PHONE_VIEWS: { value: View; label: string; icon: string }[] = [
  { value: 'time', label: 'Stats', icon: '/stats' },
  { value: 'map', label: 'Genre map', icon: 'genre-map' },
]

/** Whether the developers' and publishers' breakdown lists the companies or
 * the countries they are from. */
const BY_COUNTRY_OPTIONS: SegmentedOption<boolean>[] = [
  { value: false, label: 'Companies' },
  { value: true, label: 'Countries' },
]

/**
 * What has been played, over time and by what, from the library the app
 * already holds.
 *
 * Few charts, each doing more than one job: everything below the time chart
 * is also a way to pick out a slice of it. Pointing at a platform, a genre,
 * a range of scores or how old games were when played paints that slice
 * inside every bar and averages it in the score strip; a click keeps it
 * there. The period picker narrows the whole page to one year, which turns
 * the chart's years into that year's months.
 */
export function Stats() {
  useDocumentTitle('Stats')
  const games = useGames()
  const offline = useOffline()
  const modal = useGameModal()
  // A step in history: Back from a year goes back to all of them, rather
  // than leaving the page.
  const yearParam = useHistoryParam('year')
  // The slug of the genre whose island is open on the map. Back closes it.
  const island = useHistoryParam('island')
  const location = useLocation()
  const navigate = useNavigate()
  const view: View = island.value || new URLSearchParams(location.search).get('view') === 'map' ? 'map' : 'time'
  const viewId = useId()
  const phone = usePhone()
  const [kind, setKind] = useState<BreakdownKind>('platforms')
  // Developers and publishers can also be grouped by where they are from.
  // Kept while moving between the two tabs, so as to compare them.
  const [byCountry, setByCountry] = useState(false)
  const [preview, setPreview] = useState<Highlight | null>(null)
  const [pinned, setPinned] = useState<Highlight | null>(null)
  const active = preview ?? pinned

  const all = useMemo(() => games.data ?? [], [games.data])
  const played = useMemo(() => playedGames(all), [all])
  // All time counts every played game, the same as the board's Played
  // column, even one with no logged date, which the rest of the page leaves
  // out since it cannot be placed in a year.
  const playedTotal = useMemo(() => all.filter((game) => game.status === 'played').length, [all])
  const undated = playedTotal - played.length
  const years = useMemo(() => playedYears(played), [played])
  // A year from an old link that has nothing in it any more reads as "all
  // time" rather than as an empty page.
  const year = yearParam.value && years.includes(yearParam.value) ? yearParam.value : ''
  const scoped = useMemo(() => inYear(played, year), [played, year])

  useConsoleSummary(games.data ? `stats ${year}` : null, 'Showing stats', {
    period: year || 'all time',
    played: year ? scoped.length : playedTotal,
  })

  const buckets = useMemo(() => (year ? monthBuckets(scoped) : yearBuckets(played)), [year, scoped, played])
  // Every tab's list, side by side for a swipe to move between them. The
  // countries in place of the companies apply to both company tabs.
  const rowsByKind = useMemo(
    () =>
      BREAKDOWN_OPTIONS.map(({ value }) =>
        byCountry && isCompanyKind(value) ? countryBreakdown(scoped, value, year) : breakdown(scoped, value, year),
      ),
    [scoped, year, byCountry],
  )
  const kindIndex = BREAKDOWN_OPTIONS.findIndex((option) => option.value === kind)
  // The lists opened past their first rows with "Show all", by what they
  // list.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  /** Changes the address in place, with no island open on the map. */
  function replaceAddress(update: (params: URLSearchParams) => void, added: string[] = []) {
    const params = new URLSearchParams(location.search)
    params.delete('island')
    update(params)
    navigate({ search: params.toString() }, { replace: true, state: { params: added } })
  }
  function pickView(next: View) {
    if (next === view) return
    setPreview(null)
    setPinned(null)
    replaceAddress((params) => (next === 'map' ? params.set('view', next) : params.delete('view')))
  }
  function pickKind(next: BreakdownKind) {
    setKind(next)
    setPreview(null)
  }
  // The breakdown's tabs and their lists, named after each other.
  const breakdownId = useId()
  const { viewportRef, trackRef, thumbRef, tabRef, panelRef, trackHandlers } = useSwipePager(
    BREAKDOWN_OPTIONS.length,
    kindIndex,
    // The list is already sliding when a swipe lets go: the rest of the
    // page renders after, so as not to hold the slide up on a phone.
    (index) => startTransition(() => pickKind(BREAKDOWN_OPTIONS[index].value)),
  )
  const bins = useMemo(() => scoreBins(scoped), [scoped])
  const age = useMemo(() => releaseAge(scoped, year), [scoped, year])
  const average = averageScore(scoped)

  const backlog = useMemo(() => {
    const count = (status: string) => all.filter((game) => game.status === status).length
    return { playing: count('playing'), pending: count('pending'), wishlist: count('wishlist') }
  }, [all])

  const periodOptions = [
    { value: '', label: 'All time' },
    ...years.map((y) => ({ value: y, label: y })),
  ]

  // The period picker, opened from the palette.
  const periodRef = useRef<HTMLButtonElement>(null)
  useCommand(COMMANDS.changePeriod, { run: () => periodRef.current?.click(), enabled: years.length > 0 })

  function pickYear(value: string) {
    // The step in history that the island was becomes the year's.
    if (island.value && value !== year) {
      replaceAddress((params) => (value ? params.set('year', value) : params.delete('year')), value && !year ? ['year'] : [])
    } else if (value) yearParam.set(value)
    else yearParam.clear()
  }

  // These stay the same from one render to the next, so that pointing at a
  // row draws only the rows that change (see BarList).
  const togglePin = useCallback(
    (highlight: Highlight) => setPinned((current) => (current?.key === highlight.key ? null : highlight)),
    [],
  )
  const openGameRef = useRef(modal.openGame)
  useEffect(() => {
    openGameRef.current = modal.openGame
  })
  const openGame = useCallback((game: Game) => openGameRef.current(game), [])
  const rowDetail = useMemo(() => loggedMonth(year), [year])

  const selection = { activeKey: active?.key ?? null, pinnedKey: pinned?.key ?? null, onPreview: setPreview, onPin: togglePin }

  const wide = useMediaQuery('(min-width: 1024px)')
  const leftColumnRef = useRef<HTMLDivElement>(null)
  const rightColumnRef = useRef<HTMLDivElement>(null)
  const breakdownStartRef = useRef<HTMLDivElement>(null)
  const ageStartRef = useRef<HTMLDivElement>(null)
  const alignment = useAlignedRows(
    { leftColumn: leftColumnRef, rightColumn: rightColumnRef, breakdownStart: breakdownStartRef, ageStart: ageStartRef },
    wide ? age.bands.length : 0,
    // The columns only exist once there is something played to show, and
    // the age list only once something has a release date.
    `${games.isPending}:${played.length > 0}:${age.median != null}:${view}`,
  )

  const mapShown = view === 'map' && played.length > 0
  // The genre whose island is open, which a phone has as its title.
  const openGenre =
    phone && island.value ? scoped.find((game) => game.genres?.[0]?.slug === island.value)?.genres?.[0] : undefined
  const switcher = useVariant('switcher')
  const titleRef = useRef<HTMLDivElement>(null)
  const [viewsOpen, setViewsOpen] = useState(false)
  const other: View = view === 'map' ? 'time' : 'map'
  const switches = phone && played.length > 0 && !openGenre
  const viewName = PHONE_VIEWS.find(({ value }) => value === view)!.label

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-(--page-pad) py-5 sm:py-6">
      <PageHeader
        title={
          openGenre ? (
            openGenre.name
          ) : switches && switcher === 'names' ? (
            <span className="flex gap-3.5">
              {PHONE_VIEWS.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={value === view}
                  onClick={() => pickView(value)}
                  className={`h-10 transition-colors duration-150 ${value === view ? 'text-ink' : 'text-ink-faint'}`}
                >
                  {value === 'map' ? 'Map' : label}
                </button>
              ))}
            </span>
          ) : switches && switcher === 'toggle' ? (
            <button type="button" onClick={() => pickView(other)} className="flex h-10 items-center gap-1.5">
              {viewName}
              <SwapIcon />
            </button>
          ) : (
            (switches && switcher === 'sheet' && viewName) || 'Stats'
          )
        }
        onBack={openGenre && island.clear}
        menu={switches && switcher === 'sheet' ? { open: viewsOpen, onOpen: () => setViewsOpen(true) } : undefined}
      >
        {years.length > 0 && (
          <Dropdown
            ref={periodRef}
            aria-label="Period"
            value={year}
            onChange={pickYear}
            options={periodOptions}
            align="right"
            className="h-8 rounded-control px-2 text-sm font-medium text-ink transition-colors duration-75 enabled:hover:bg-hover"
          />
        )}
        {switches && switcher === 'icon' && (
          <BarButton onClick={() => pickView(other)} aria-label={PHONE_VIEWS.find(({ value }) => value === other)!.label}>
            <NavIcon to={other === 'map' ? 'genre-map' : '/stats'} filled={false} className="size-[22px]" />
          </BarButton>
        )}
      </PageHeader>
      <Popover anchorRef={titleRef} open={viewsOpen && phone} onClose={() => setViewsOpen(false)} aria-label="View" className="p-1 pb-2">
        {PHONE_VIEWS.map(({ value, label, icon }) => (
          <SheetRow
            key={value}
            icon={icon}
            label={label}
            current={value === view}
            onClick={() => {
              setViewsOpen(false)
              pickView(value)
            }}
          />
        ))}
      </Popover>

      <PrototypePanel />
      {!phone && (
        <SegmentedControl
          aria-label="View"
          options={VIEW_OPTIONS}
          value={view}
          onChange={pickView}
          tabsId={viewId}
          className="self-start"
        />
      )}

      {!offline && <ErrorNotice error={games.error} />}

      {/* While a request is out: offline, with nothing kept on the device,
          the offline banner says why the page is empty. */}
      {games.isLoading && <Loading />}

      {games.data && (
        <>
          {!(phone && mapShown) && (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
              <Figure
                label={year ? `Played in ${year}` : 'Played'}
                value={
                  <span className="flex items-center gap-1.5">
                    {year ? scoped.length : playedTotal}
                    {undated > 0 && <UndatedMark count={undated} />}
                  </span>
                }
              />
              <Figure
                label="Average score"
                value={formatScore(average)}
                tooltip={year ? `All time: ${formatScore(averageScore(played))}` : undefined}
              />
              <Figure label="Playing now" value={backlog.playing} />
              <Figure
                label="Backlog"
                value={backlog.pending + backlog.wishlist}
                tooltip={`${backlog.pending} pending, ${backlog.wishlist} on the wishlist`}
              />
            </dl>
          )}

          {played.length === 0 ? (
            // Played games with no logged date count above, but the charts
            // cannot place them.
            <Empty centred>
              {undated > 0 ? 'Played games appear here once they have a logged date.' : 'Games marked as played appear here.'}
            </Empty>
          ) : view === 'map' ? (
            <div role={phone ? undefined : 'tabpanel'} id={`${viewId}-panel-1`} aria-labelledby={phone ? undefined : `${viewId}-1`}>
              <GenreMap games={scoped} onOpenGame={openGame} into={island.value} onEnter={island.set} onLeave={island.clear} />
            </div>
          ) : (
            <div
              role={phone ? undefined : 'tabpanel'}
              id={`${viewId}-panel-0`}
              aria-labelledby={phone ? undefined : `${viewId}-0`}
              className="flex flex-col gap-8"
            >
              <Section
                title={year ? `Played in ${year}` : 'Played per year'}
                aside={
                  <div className="flex min-w-0 items-center gap-1">
                    <Fade className="min-w-0">
                      {pinned && (
                        <button
                          type="button"
                          onClick={() => setPinned(null)}
                          aria-label={`Stop showing ${pinned.label}`}
                          className="flex h-7 max-w-full items-center gap-1 rounded-control bg-sunken px-2 text-xs text-ink-muted transition-colors duration-75 hover:text-ink"
                        >
                          <span className="truncate">{pinned.label}</span>
                          <XIcon className="size-3.5 shrink-0" />
                        </button>
                      )}
                    </Fade>
                    <Fade className="shrink-0">
                      {year && (
                        <button
                          type="button"
                          onClick={yearParam.clear}
                          className="flex h-7 items-center gap-1 rounded-control px-1.5 text-xs text-ink-faint transition-colors duration-75 hover:bg-hover hover:text-ink"
                        >
                          <ChevronLeftIcon className="size-3.5" />
                          All years
                        </button>
                      )}
                    </Fade>
                  </div>
                }
              >
                <PlayedChart
                  buckets={buckets}
                  year={year}
                  onOpenGame={openGame}
                  highlight={active}
                  onSelect={year ? undefined : pickYear}
                />
              </Section>

              <div className="grid grid-cols-1 gap-8 lg:grid-cols-5 lg:gap-10">
                <div ref={leftColumnRef} className="lg:col-span-3">
                  <Section
                    title="Breakdown"
                    aside={
                      // Always there, and only faded in and out with the
                      // tabs it applies to, rather than popping in.
                      <div
                        inert={!isCompanyKind(kind)}
                        className={[
                          'transition-opacity duration-200 ease-out motion-reduce:transition-none',
                          isCompanyKind(kind) ? 'opacity-100' : 'opacity-0',
                        ].join(' ')}
                      >
                        <SegmentedControl
                          aria-label="List by"
                          // As tall as the tabs beside it on a touch screen.
                          className="pointer-coarse:h-9"
                          options={BY_COUNTRY_OPTIONS}
                          value={byCountry}
                          onChange={(next) => {
                            setByCountry(next)
                            setPreview(null)
                          }}
                        />
                      </div>
                    }
                  >
                    <SegmentedControl
                      aria-label="Breakdown"
                      options={BREAKDOWN_OPTIONS}
                      value={kind}
                      onChange={pickKind}
                      thumbRef={thumbRef}
                      optionRef={tabRef}
                      tabsId={breakdownId}
                      fill={!wide}
                      className={wide ? 'self-start overflow-x-auto' : ''}
                    />
                    <div>
                      <div ref={breakdownStartRef} style={{ height: alignment?.breakdownOffset }} aria-hidden="true" />
                      {/* The track a swipe moves, as in LibraryTabs. Its
                          padding, taken back by the margin, keeps the rows'
                          focus rings from being clipped. */}
                      <div ref={viewportRef} className="-m-1 overflow-clip p-1">
                        <div ref={trackRef} {...trackHandlers} className="flex touch-pan-y touch-pinch-zoom items-start">
                          {BREAKDOWN_OPTIONS.map((option, index) => {
                            const rows = rowsByKind[index]
                            const countries = byCountry && isCompanyKind(option.value)
                            const listKey = `${option.value}:${countries}`
                            return (
                              <div
                                key={option.value}
                                ref={panelRef(index)}
                                id={`${breakdownId}-panel-${index}`}
                                role="tabpanel"
                                aria-labelledby={`${breakdownId}-${index}`}
                                // Only the current list can be reached.
                                inert={index !== kindIndex}
                                className="w-full shrink-0"
                              >
                                {/* Below lg, only the first rows until "Show all". */}
                                <Fold
                                  total={rows.length}
                                  folds={!wide && rows.length > PHONE_ROWS}
                                  open={expanded.has(listKey)}
                                  onToggle={(open) =>
                                    setExpanded((opened) => {
                                      const next = new Set(opened)
                                      if (open) next.add(listKey)
                                      else next.delete(listKey)
                                      return next
                                    })
                                  }
                                >
                                  {(shown) => (
                                    // Keyed by what it lists, so that the
                                    // countries in place of the companies
                                    // start scrolled to the top.
                                    <BarList
                                      key={String(countries)}
                                      rows={rows.slice(0, shown)}
                                      visibleRows={wide ? (alignment?.rows ?? STACKED_ROWS) : undefined}
                                      games={scoped}
                                      onOpenGame={openGame}
                                      previewDetail={rowDetail}
                                      {...selection}
                                    />
                                  )}
                                </Fold>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    </div>
                  </Section>
                </div>

                <div ref={rightColumnRef} className="flex flex-col gap-8 lg:col-span-2">
                  <Section title="Scores">
                    <ScoreHistogram bins={bins} average={average} {...selection} />
                  </Section>

                  {age.median != null && (
                    <Section title="Played after release">
                      <p className="text-xs text-ink-muted">Usually played {formatYears(age.median)} after release.</p>
                      {/* A scale rather than a ranking: every band shows, in
                          order, rather than the top few. */}
                      <div>
                        <div ref={ageStartRef} style={{ height: alignment?.ageOffset }} aria-hidden="true" />
                        <BarList
                          rows={age.bands}
                          games={scoped}
                          onOpenGame={openGame}
                          previewDetail={timeAfterRelease}
                          previewOrder={byTimeAfterRelease}
                          {...selection}
                        />
                      </div>
                    </Section>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}

/** PROTOTYPE ONLY. */
function SwapIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-4 text-ink-faint">
      <path d="M8 9.5l4-4 4 4M8 14.5l4 4 4-4" />
    </svg>
  )
}

interface Alignment {
  /** Pixels added above the breakdown list, and above the age list. One of
   * the two is always 0. */
  breakdownOffset: number
  ageOffset: number
  /** Breakdown rows that end exactly where the last age band does. */
  rows: number
}

/**
 * Lines the breakdown up with the column beside it from `lg` up: its last
 * visible row ends exactly where the last age band does, and every row of
 * one list sits level with a row of the other.
 *
 * Both lists are made of rows of the same height, but nothing about the
 * sections above them (the tabs on one side; Scores and a line of summary
 * on the other) puts them a whole number of rows apart. So the shorter of
 * the two possible nudges, a few pixels, goes above one list or the other,
 * and the breakdown then shows as many rows as reach the bottom of the age
 * list, scrolling for the rest.
 *
 * Measured rather than worked out from the classes, like the dashboard's
 * board against its calendar: the sections' heights come from type, and
 * type is the font's to decide. Each list's start is an empty element of
 * its own whose top is where the list would begin with no nudge, and whose
 * height is the nudge, so measuring never reads back its own adjustment.
 *
 * `ageRows` is 0 below `lg`, where the columns stack and there is nothing
 * to line up with.
 */
function useAlignedRows(
  refs: {
    leftColumn: RefObject<HTMLDivElement | null>
    rightColumn: RefObject<HTMLDivElement | null>
    breakdownStart: RefObject<HTMLDivElement | null>
    ageStart: RefObject<HTMLDivElement | null>
  },
  ageRows: number,
  mounted: string,
): Alignment | null {
  const [alignment, setAlignment] = useState<Alignment | null>(null)
  const { leftColumn, rightColumn, breakdownStart, ageStart } = refs

  useLayoutEffect(() => {
    const left = leftColumn.current
    const right = rightColumn.current
    if (ageRows === 0 || !left || !right) return

    function measure() {
      const breakdownTop = breakdownStart.current?.getBoundingClientRect().top
      const ageTop = ageStart.current?.getBoundingClientRect().top
      const rowHeight = ageStart.current?.parentElement?.querySelector('li')?.getBoundingClientRect().height
      if (breakdownTop == null || ageTop == null || !rowHeight) {
        setAlignment(null)
        return
      }

      // How far past a whole number of rows the age list starts, measured
      // from the breakdown's first row; then whichever nudge is smaller.
      const past = (((ageTop - breakdownTop) % rowHeight) + rowHeight) % rowHeight
      const breakdownOffset = past <= rowHeight / 2 ? past : 0
      const ageOffset = past <= rowHeight / 2 ? 0 : rowHeight - past
      const ageBottom = ageTop + ageOffset + ageRows * rowHeight
      const rows = Math.max(Math.round((ageBottom - breakdownTop - breakdownOffset) / rowHeight), 1)

      setAlignment((current) =>
        current &&
        current.rows === rows &&
        Math.abs(current.breakdownOffset - breakdownOffset) < 0.5 &&
        Math.abs(current.ageOffset - ageOffset) < 0.5
          ? current
          : { breakdownOffset, ageOffset, rows },
      )
    }

    measure()
    // Either column changing size (a font arriving, the window narrowing
    // and text wrapping) can move where the lists start.
    const observer = new ResizeObserver(measure)
    observer.observe(left)
    observer.observe(right)
    return () => observer.disconnect()
  }, [leftColumn, rightColumn, breakdownStart, ageStart, ageRows, mounted])

  // Left over from the last time the columns sat side by side, and of no
  // use now that they stack.
  return ageRows === 0 ? null : alignment
}

/** The Games page, showing the played games with no logged date. */
const UNDATED_HREF = '/games?status=played&missing=logged_date'

function undatedMessage(count: number): string {
  return count === 1
    ? "1 played game has no logged date, so it won't appear in the charts."
    : `${count} played games have no logged date, so they won't appear in the charts.`
}

interface FoldProps {
  /** How many rows the list has. */
  total: number
  /** Whether it is cut to its first PHONE_ROWS at all: not where it scrolls
   * in place, nor when it is that short anyway. */
  folds: boolean
  open: boolean
  onToggle: (open: boolean) => void
  /** The list, with how many of its rows to show. */
  children: (shown: number) => ReactNode
}

/**
 * A breakdown's list on a phone: its first rows, then "Show all" and "Show
 * fewer", which slide its height open and closed. Folding, the rows stay
 * until the list has closed over them, and the page scrolls along, so that
 * the button stays where it was pressed. At once where the system asks for
 * less motion.
 */
function Fold({ total, folds, open, onToggle, children }: FoldProps) {
  const clipRef = useRef<HTMLDivElement>(null)
  // The height an opening starts from, measured before the other rows come.
  const openedFrom = useRef<number | null>(null)
  const folding = useRef<Animation | null>(null)

  useLayoutEffect(() => {
    const clip = clipRef.current
    if (open && clip && openedFrom.current !== null) {
      slideHeight(clip, openedFrom.current, clip.offsetHeight, OPEN_TIMING)
    }
    openedFrom.current = null
    // Folded: the rows are cut, and the list is that height of itself.
    if (!open) {
      folding.current?.cancel()
      folding.current = null
    }
  }, [open])

  function fold(clip: HTMLDivElement) {
    const last = clip.querySelectorAll('li')[PHONE_ROWS - 1]
    const from = clip.offsetHeight
    const to = last ? last.getBoundingClientRect().bottom - clip.getBoundingClientRect().top : from
    const scroller = clip.closest('main')
    const start = scroller?.scrollTop ?? 0
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onToggle(false)
      if (scroller) scroller.scrollTop = start - (from - to)
      return
    }
    const animation = slideHeight(
      clip,
      from,
      to,
      { ...FOLD_TIMING, fill: 'forwards' },
      scroller && { scroller, top: start },
    )
    folding.current = animation
    animation.finished.then(
      () => onToggle(false),
      () => {},
    )
  }

  function toggle() {
    const clip = clipRef.current
    if (!clip || folding.current) return
    if (open) {
      fold(clip)
    } else {
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) openedFrom.current = clip.offsetHeight
      onToggle(true)
    }
  }

  if (!folds) return children(total)
  return (
    <>
      <div ref={clipRef}>{children(open ? total : PHONE_ROWS)}</div>
      <button
        type="button"
        onClick={toggle}
        className="mt-1.5 flex h-9 w-full items-center justify-center gap-0.5 rounded-control text-[13px] font-medium text-ink-muted transition-colors duration-75 hover:bg-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:outline-none"
      >
        {open ? 'Show fewer' : `Show all ${total}`}
        <ChevronDownIcon
          className={`size-4 transition-transform duration-200 motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
        />
      </button>
    </>
  )
}

/** Points out the played games with no logged date, which the charts
 * cannot place, and leads to them on the Games page. Quiet, in the faint
 * ink of the page's other icons, so that it never outweighs the figure. */
function UndatedMark({ count }: { count: number }) {
  const message = undatedMessage(count)
  return (
    <Link
      to={UNDATED_HREF}
      aria-label={message}
      data-tooltip={message}
      className="relative -m-1 rounded-control p-1 text-ink-faint transition-colors duration-75 before:absolute before:-inset-[11px] hover:text-ink"
    >
      <WarningIcon className="size-3.5" />
    </Link>
  )
}

function Figure({ label, value, tooltip }: { label: string; value: ReactNode; tooltip?: string }) {
  return (
    // One with a tooltip takes the focus, which shows it, and a screen
    // reader reads it after the figure.
    <div
      className="flex flex-col gap-1 rounded-control focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:outline-none"
      data-tooltip={tooltip}
      tabIndex={tooltip ? 0 : undefined}
    >
      <dt className="text-xs text-ink-faint">{label}</dt>
      <dd className="text-2xl font-semibold tracking-tight text-ink tabular-nums">
        {value}
        {tooltip && <span className="sr-only">, {tooltip}</span>}
      </dd>
    </div>
  )
}

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-tight text-ink">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
}
