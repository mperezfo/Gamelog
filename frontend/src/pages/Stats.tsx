import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'

import { COMMANDS } from '../commands/catalogue'
import { useCommand } from '../commands/registry'
import { BarList } from '../components/BarList'
import { Dropdown } from '../components/Dropdown'
import { Empty } from '../components/Empty'
import { Link } from 'react-router-dom'

import { AlertCircleIcon, ChevronLeftIcon, WarningIcon, XIcon } from '../components/icons'
import { ErrorNotice } from '../components/Notice'
import { PlayedChart } from '../components/PlayedChart'
import { ScoreHistogram } from '../components/ScoreHistogram'
import { SegmentedControl, type SegmentedOption } from '../components/SegmentedControl'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useHistoryParam } from '../hooks/useHistoryParam'
import { useGameModal } from '../hooks/useGameModal'
import { useGames } from '../queries/useGames'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { useStoredState } from '../hooks/useStoredState'
import { useOffline } from '../queries/useOffline'
import { formatScore } from '../lib/format'
import { daysAfterRelease } from '../lib/releaseAge'
import {
  averageScore,
  breakdown,
  byTimeAfterRelease,
  countryBreakdown,
  formatAfterRelease,
  formatYears,
  inYear,
  isCompanyKind,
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
import type { Game } from '../types/game'

/** Rows of the breakdown before it scrolls, below `lg`, where it sits on its
 * own above Scores rather than beside it. From `lg` up the column beside it
 * decides instead (see useAlignedRows). */
const STACKED_ROWS = 8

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
  const [kind, setKind] = useState<BreakdownKind>('platforms')
  // Developers and publishers can also be grouped by where they are from.
  // Kept while moving between the two tabs, so as to compare them.
  const [byCountry, setByCountry] = useState(false)
  const countries = byCountry && isCompanyKind(kind)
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
  // PROTOTYPE (#427), removed before merging: how the played games with no
  // logged date are pointed out.
  const [undatedStyle, setUndatedStyle] = useStoredState(
    'gamelog.prototype427b',
    UNDATED_STYLES.map(([value]) => value),
    'small',
  )
  const years = useMemo(() => playedYears(played), [played])
  // A year from an old link that has nothing in it any more reads as "all
  // time" rather than as an empty page.
  const year = yearParam.value && years.includes(yearParam.value) ? yearParam.value : ''
  const scoped = useMemo(() => inYear(played, year), [played, year])

  const buckets = useMemo(() => (year ? monthBuckets(scoped) : yearBuckets(played)), [year, scoped, played])
  const rows = useMemo(
    () => (countries && isCompanyKind(kind) ? countryBreakdown(scoped, kind, year) : breakdown(scoped, kind, year)),
    [scoped, kind, year, countries],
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
    if (value) yearParam.set(value)
    else yearParam.clear()
  }

  function togglePin(highlight: Highlight) {
    setPinned((current) => (current?.key === highlight.key ? null : highlight))
  }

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
    `${games.isPending}:${played.length > 0}:${age.median != null}`,
  )

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-(--page-pad) py-5 sm:py-6">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-semibold tracking-tight text-ink">Stats</h1>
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
      </div>

      {!offline && <ErrorNotice error={games.error} />}

      {!games.isPending && (
        <>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
            <Figure
              label={
                undatedStyle === 'label' && undated > 0 ? (
                  <span className="flex items-center gap-1">
                    {year ? `Played in ${year}` : 'Played'}
                    <UndatedMark count={undated} style={undatedStyle} />
                  </span>
                ) : year ? (
                  `Played in ${year}`
                ) : (
                  'Played'
                )
              }
              value={
                undated > 0 && undatedStyle !== 'label' ? (
                  <span className="flex items-center gap-1.5">
                    {year ? scoped.length : playedTotal}
                    <UndatedMark count={undated} style={undatedStyle} />
                  </span>
                ) : year ? (
                  scoped.length
                ) : (
                  playedTotal
                )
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

          {played.length === 0 ? (
            <Empty>Games marked as played appear here.</Empty>
          ) : (
            <>
              <Section
                title={year ? `Played in ${year}` : 'Played per year'}
                aside={
                  <div className="flex min-w-0 items-center gap-1">
                    {pinned && (
                      <button
                        type="button"
                        onClick={() => setPinned(null)}
                        aria-label={`Stop showing ${pinned.label}`}
                        className="flex h-7 min-w-0 items-center gap-1 rounded-control bg-sunken px-2 text-xs text-ink-muted transition-colors duration-75 hover:text-ink"
                      >
                        <span className="truncate">{pinned.label}</span>
                        <XIcon className="size-3.5 shrink-0" />
                      </button>
                    )}
                    {year && (
                      <button
                        type="button"
                        onClick={yearParam.clear}
                        className="flex h-7 shrink-0 items-center gap-1 rounded-control px-1.5 text-xs text-ink-faint transition-colors duration-75 hover:bg-hover hover:text-ink"
                      >
                        <ChevronLeftIcon className="size-3.5" />
                        All years
                      </button>
                    )}
                  </div>
                }
              >
                <PlayedChart
                  buckets={buckets}
                  year={year}
                  onOpenGame={modal.openGame}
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
                      onChange={(next) => {
                        setKind(next)
                        setPreview(null)
                      }}
                      className="self-start overflow-x-auto"
                    />
                    <div>
                      <div ref={breakdownStartRef} style={{ height: alignment?.breakdownOffset }} aria-hidden="true" />
                      {/* Keyed by what it lists, so that a new tab, or the
                          countries in place of the companies, starts
                          scrolled to the top. */}
                      <BarList
                        key={`${kind}:${countries}`}
                        rows={rows}
                        visibleRows={alignment?.rows ?? STACKED_ROWS}
                        games={scoped}
                        onOpenGame={modal.openGame}
                        previewDetail={loggedMonth(year)}
                        {...selection}
                      />
                    </div>
                  </Section>
                </div>

                <div ref={rightColumnRef} className="flex flex-col gap-8 lg:col-span-2">
                  <Section title="Scores">
                    <ScoreHistogram bins={bins} average={average} {...selection} />
                  </Section>

                  {age.median != null && (
                    <Section title="Age when played">
                      <p className="text-xs text-ink-muted">Usually played {formatYears(age.median)} after release.</p>
                      {/* A scale rather than a ranking: every band shows, in
                          order, rather than the top few. */}
                      <div>
                        <div ref={ageStartRef} style={{ height: alignment?.ageOffset }} aria-hidden="true" />
                        <BarList
                          rows={age.bands}
                          games={scoped}
                          onOpenGame={modal.openGame}
                          previewDetail={timeAfterRelease}
                          previewOrder={byTimeAfterRelease}
                          {...selection}
                        />
                      </div>
                    </Section>
                  )}
                </div>
              </div>
            </>
          )}
        </>
      )}

      {/* PROTOTYPE (#427), removed before merging. */}
      {undated > 0 && (
        <div className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+12px)] z-40 mx-auto flex max-w-sm items-center gap-1 rounded-control bg-surface p-1 text-xs shadow-dialog">
          <span className="px-1.5 font-medium text-warn-ink">#427</span>
          {UNDATED_STYLES.map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setUndatedStyle(value)}
              className={`h-8 flex-1 rounded-[4px] ${undatedStyle === value ? 'bg-hover font-medium text-ink' : 'text-ink-muted'}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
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
    ? "1 played game has no logged date, so it doesn't appear in the charts."
    : `${count} played games have no logged date, so they don't appear in the charts.`
}

/** PROTOTYPE (#427), removed before merging: the ways to mark them. */
const UNDATED_STYLES = [
  ['icon', 'Now'],
  ['small', 'Small'],
  ['grey', 'Grey'],
  ['circle', 'Circle'],
  ['dot', 'Dot'],
  ['label', 'Label'],
] as const

type UndatedStyle = (typeof UNDATED_STYLES)[number][0]

/** The mark that points out the played games with no logged date, and
 * leads to them on the Games page. */
function UndatedMark({ count, style }: { count: number; style: UndatedStyle }) {
  const message = undatedMessage(count)
  const glyph =
    style === 'icon' ? (
      <WarningIcon className="size-4.5" />
    ) : style === 'small' ? (
      <WarningIcon className="size-3.5" />
    ) : style === 'grey' ? (
      <WarningIcon className="size-3.5" />
    ) : style === 'circle' ? (
      <AlertCircleIcon className="size-3.5" />
    ) : style === 'dot' ? (
      <span className="block size-1.5 rounded-full bg-warn" />
    ) : (
      <WarningIcon className="size-3" />
    )
  const colour =
    style === 'icon'
      ? 'text-warn hover:opacity-75'
      : style === 'grey'
        ? 'text-ink-faint hover:text-warn'
        : style === 'dot'
          ? 'self-start mt-1 hover:opacity-75'
          : 'text-warn/70 hover:text-warn'
  return (
    <Link
      to={UNDATED_HREF}
      aria-label={message}
      data-tooltip={message}
      className={`-m-1 rounded-control p-1 transition-[color,opacity] duration-75 ${colour}`}
    >
      {glyph}
    </Link>
  )
}

function Figure({ label, value, tooltip }: { label: ReactNode; value: ReactNode; tooltip?: string }) {
  return (
    <div className="flex flex-col gap-1" data-tooltip={tooltip}>
      <dt className="text-xs text-ink-faint">{label}</dt>
      <dd className="text-2xl font-semibold tracking-tight text-ink tabular-nums">{value}</dd>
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
