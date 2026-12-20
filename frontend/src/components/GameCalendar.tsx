import { useMemo, useRef, useState, type CSSProperties } from 'react'

import { useGameMenu } from '../hooks/useGameMenu'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { usePreference } from '../hooks/useSession'
import { monthGrid, monthLabel, monthNames, WEEKDAY_LABELS } from '../lib/calendar'
import { preloadImage } from '../lib/cover'
import { formatDate } from '../lib/format'
import { UNRELEASED_IMAGE, UNRELEASED_RING, isUnreleased } from '../lib/upcoming'
import type { CalendarView } from '../types/auth'
import type { Game } from '../types/game'
import { Button } from './Button'
import { Dropdown } from './Dropdown'
import { ChevronDownIcon, ChevronUpIcon } from './icons'
import { CoverImage } from './CoverImage'
import { WishlistCoverMark, WishlistTitleDot } from './WishlistMark'
import { Emoji } from './Emoji'
import { GamesPreview } from './GamesPreview'
import { LookupIcon } from './LookupIcon'
import { PlatformBadge } from './PlatformBadge'
import { Popover } from './Popover'
import { PressShield } from './PressShield'
import { SlidingThumb } from './SlidingThumb'

type DateField = 'release_date' | 'logged_date'

const FIELD_LABELS: Record<DateField, string> = {
  release_date: 'Release dates',
  logged_date: 'Logged dates',
}

/** The date each of the account's calendar view preferences opens on. */
const VIEW_FIELDS: Record<CalendarView, DateField> = {
  release: 'release_date',
  logged: 'logged_date',
}

interface GameCalendarProps {
  games: Game[]
  onSelectGame: (game: Game) => void
}

const MAX_PER_DAY = 3
const MIN_YEAR = 1970
const MAX_YEAR = new Date().getFullYear() + 5

const MONTH_OPTIONS = monthNames().map((name, index) => ({ value: String(index), label: name }))

/** A game's genres that have an icon to show. */
function genreIcons(game: Game) {
  return (game.genres ?? []).filter((genre) => genre.icon)
}

function startOfThisMonth(): Date {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), 1)
}

function isValidYear(value: string): boolean {
  if (!/^\d{4}$/.test(value)) return false
  const year = Number(value)
  return year >= MIN_YEAR && year <= MAX_YEAR
}

/** A month grid, toggling between when a game came out and when you logged
 * it. Built by hand: a calendar is arithmetic on a handful of integers, not
 * worth a library for one view. */
export function GameCalendar({ games, onSelectGame }: GameCalendarProps) {
  const defaultView = usePreference('calendar_view')
  // Only where the calendar starts: toggling it on the dashboard is for the
  // moment, and leaves the account's preference as it was.
  const [field, setField] = useState<DateField>(VIEW_FIELDS[defaultView])
  const [month, setMonth] = useState(startOfThisMonth)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [yearDraft, setYearDraft] = useState(String(month.getFullYear()))
  const [yearInvalid, setYearInvalid] = useState(false)
  const pickerButtonRef = useRef<HTMLButtonElement>(null)
  // A phone's day is too narrow for a title: there it is the first game's
  // cover alone, and a day of several opens a list of them in full.
  const isPhone = !useMediaQuery('(min-width: 640px)')
  const [openDay, setOpenDay] = useState<string | null>(null)
  const [dayAnchor, setDayAnchor] = useState<HTMLElement | null>(null)
  const dayAnchorRef = useMemo(() => ({ current: dayAnchor }), [dayAnchor])

  function commitYearDraft() {
    if (!isValidYear(yearDraft)) {
      setYearInvalid(true)
      return
    }
    setYearInvalid(false)
    setMonth((m) => new Date(Number(yearDraft), m.getMonth(), 1))
  }

  function stepYear(delta: number) {
    const base = isValidYear(yearDraft) ? Number(yearDraft) : month.getFullYear()
    const year = Math.min(MAX_YEAR, Math.max(MIN_YEAR, base + delta))
    setYearDraft(String(year))
    setYearInvalid(false)
    setMonth((m) => new Date(year, m.getMonth(), 1))
  }

  const byDay = useMemo(() => {
    const map = new Map<string, Game[]>()
    for (const game of games) {
      const date = game[field]
      if (!date) continue
      const key = date.slice(0, 10)
      const list = map.get(key)
      if (list) list.push(game)
      else map.set(key, [game])
    }
    return map
  }, [games, field])

  const cells = useMemo(() => monthGrid(month), [month])
  const openGames = openDay ? (byDay.get(openDay) ?? []) : []

  function openGame(game: Game) {
    setOpenDay(null)
    onSelectGame(game)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="relative flex items-center gap-0.5 self-start rounded-control bg-sunken p-0.5">
        <SlidingThumb selected={field} />
        {(Object.keys(FIELD_LABELS) as DateField[]).map((value) => (
          <button
            key={value}
            type="button"
            data-selected={field === value}
            data-no-tap
            onClick={() => setField(value)}
            className={[
              'relative rounded-[3px] px-2.5 py-1 text-xs font-medium transition-colors duration-75',
              field === value ? 'text-ink' : 'text-ink-faint hover:text-ink-muted',
            ].join(' ')}
          >
            {FIELD_LABELS[value]}
          </button>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2">
        <div>
          <button
            ref={pickerButtonRef}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={pickerOpen}
            onClick={() => {
              // Opens on the year shown, whatever was left typed last time.
              if (!pickerOpen) {
                setYearDraft(String(month.getFullYear()))
                setYearInvalid(false)
              }
              setPickerOpen(!pickerOpen)
            }}
            className="text-sm font-medium text-ink hover:text-accent"
          >
            {monthLabel(month)}
          </button>

          <Popover
            anchorRef={pickerButtonRef}
            open={pickerOpen}
            onClose={() => setPickerOpen(false)}
            aria-label="Pick the month"
            className="flex items-center gap-1.5 p-2"
          >
            <Dropdown
              aria-label="Month"
              value={String(month.getMonth())}
              onChange={(value) => {
                setMonth((m) => new Date(m.getFullYear(), Number(value), 1))
                // A year left half typed gives way to the one shown.
                setYearDraft(String(month.getFullYear()))
                setYearInvalid(false)
              }}
              options={MONTH_OPTIONS}
              className="h-8 rounded-control bg-field shadow-field px-2 text-sm text-ink"
            />
            <div className="relative flex">
              <input
                aria-label="Year"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={4}
                value={yearDraft}
                onChange={(event) => {
                  setYearDraft(event.target.value.replace(/\D/g, ''))
                  setYearInvalid(false)
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') commitYearDraft()
                  else if (event.key === 'ArrowUp') {
                    event.preventDefault()
                    if (isValidYear(yearDraft)) stepYear(1)
                  } else if (event.key === 'ArrowDown') {
                    event.preventDefault()
                    if (isValidYear(yearDraft)) stepYear(-1)
                  }
                }}
                onBlur={commitYearDraft}
                className={[
                  'h-8 w-20 rounded-control bg-field shadow-field py-0 pl-2 pr-6 text-sm text-ink outline-none',
                  yearInvalid ? 'ring-1 ring-danger' : '',
                ].join(' ')}
              />
              <div className="absolute inset-y-0 right-1 flex flex-col justify-center">
                <button
                  type="button"
                  aria-label="Next year"
                  tabIndex={-1}
                  disabled={!isValidYear(yearDraft)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => stepYear(1)}
                  className="flex h-3.5 w-4 items-center justify-center text-ink-faint hover:text-ink disabled:pointer-events-none disabled:opacity-30"
                >
                  <ChevronUpIcon className="size-3" />
                </button>
                <button
                  type="button"
                  aria-label="Previous year"
                  tabIndex={-1}
                  disabled={!isValidYear(yearDraft)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => stepYear(-1)}
                  className="flex h-3.5 w-4 items-center justify-center text-ink-faint hover:text-ink disabled:pointer-events-none disabled:opacity-30"
                >
                  <ChevronDownIcon className="size-3" />
                </button>
              </div>
            </div>
          </Popover>
        </div>

        <div className="flex items-center gap-1">
          <Button variant="ghost" className="h-7 px-2 text-xs" onClick={() => setMonth(startOfThisMonth())}>
            Today
          </Button>
          <Button
            variant="ghost"
            className="px-2"
            aria-label="Previous month"
            onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))}
          >
            <ChevronUpIcon className="size-4 -rotate-90" />
          </Button>
          <Button
            variant="ghost"
            className="px-2"
            aria-label="Next month"
            onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))}
          >
            <ChevronDownIcon className="size-4 -rotate-90" />
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-px overflow-hidden rounded-control border border-line bg-line text-xs">
        {WEEKDAY_LABELS.map((label) => (
          <div key={label} className="bg-sunken px-1.5 py-1 text-center font-medium text-ink-faint">
            {label}
          </div>
        ))}

        {/* Every day is the same height, so a month keeps the calendar's
            height whatever it holds: tall enough for three titles and a
            "+N more", and a single game's cover fills whatever is left. On a
            phone, a day is its first game's cover (see CoverDay). */}
        {cells.map((cell) => {
          const dayGames = byDay.get(cell.key) ?? []
          if (isPhone) {
            return (
              <CoverDay
                key={cell.key}
                cell={cell}
                dayGames={dayGames}
                open={openDay === cell.key}
                onToggle={(anchor) => {
                  setDayAnchor(anchor)
                  setOpenDay(openDay === cell.key ? null : cell.key)
                }}
                onOpenGame={openGame}
              />
            )
          }
          const single = dayGames.length === 1
          return (
            <div
              key={cell.key}
              className={[
                'flex h-[92px] flex-col gap-0.5 overflow-hidden bg-surface px-1 py-1 2xl:h-28',
                cell.inMonth ? '' : 'opacity-40',
              ].join(' ')}
            >
              <span className={cell.isToday ? 'inline-flex size-4 items-center justify-center rounded-full bg-accent text-[11px] text-accent-ink' : 'text-[11px] text-ink-faint'}>
                {cell.date.getDate()}
              </span>
              {/* A few pixels apart, so that each game, and each dashed
                  outline, stands on its own: three rows and the "+N more"
                  line still fit the cell's height (see CalendarGame). */}
              <div className={`flex flex-col gap-[5px] ${single ? 'min-h-0 flex-1' : ''}`}>
                {dayGames.slice(0, MAX_PER_DAY).map((game) => (
                  <CalendarGame key={game.id} game={game} single={single} onSelect={() => onSelectGame(game)} />
                ))}
              </div>
              {dayGames.length > MAX_PER_DAY && (
                <MoreGames date={cell.key} dayGames={dayGames} onOpenGame={onSelectGame} />
              )}
            </div>
          )
        })}
      </div>

      <Popover
        anchorRef={dayAnchorRef}
        open={isPhone && openGames.length > 0}
        onClose={() => setOpenDay(null)}
        aria-label="Games of the day"
        className="flex w-64 flex-col gap-1 p-1.5"
      >
        {openGames.map((game) => (
          <DayRow key={game.id} game={game} onSelect={() => openGame(game)} />
        ))}
      </Popover>
    </div>
  )
}

type Cell = ReturnType<typeof monthGrid>[number]

/** A phone's day: its first game's cover, with a count of the rest and a
 * strip of its platform's colour. The cover alone is the button, so that a
 * press lights up the game rather than the whole day. A day of one game
 * opens its menu when held. */
function CoverDay({
  cell,
  dayGames,
  open,
  onToggle,
  onOpenGame,
}: {
  cell: Cell
  dayGames: Game[]
  open: boolean
  onToggle: (anchor: HTMLElement) => void
  onOpenGame: (game: Game) => void
}) {
  const first = dayGames[0]
  const triggerProps = useGameMenu(first)
  const tint = first?.platform?.color ? ({ '--tint': first.platform.color } as CSSProperties) : undefined
  return (
    <div
      className={[
        'flex h-[76px] flex-col gap-0.5 p-1 transition-colors duration-75',
        open ? 'bg-hover' : 'bg-surface',
        cell.inMonth ? '' : 'opacity-40',
      ].join(' ')}
    >
      <span className={cell.isToday ? 'inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-accent text-[11px] text-accent-ink' : 'text-[11px] text-ink-faint'}>
        {cell.date.getDate()}
      </span>
      {first && (
        <button
          // A day of several has nothing to hold: a tap lists its games, and
          // each of them has its menu there.
          {...(dayGames.length === 1 ? triggerProps : undefined)}
          type="button"
          onPointerEnter={() => preloadImage(first.cover_image_url)}
          onClick={(event) => (dayGames.length === 1 ? onOpenGame(first) : onToggle(event.currentTarget))}
          // White, for the press's ripple to read over the picture.
          className={`relative flex min-h-0 w-full flex-1 rounded-[3px] text-white ${isUnreleased(first) ? UNRELEASED_RING : ''}`}
        >
          <CoverImage
            url={first.cover_image_url}
            size="sm"
            className="size-full rounded-[3px] bg-black/10 text-ink-faint"
            imageClassName={isUnreleased(first) ? UNRELEASED_IMAGE : ''}
            iconClassName="size-3"
          >
            <WishlistCoverMark game={first} slot="thumb" />
          </CoverImage>
          {dayGames.length > 1 && (
            <span className="absolute top-0.5 right-0.5 rounded-[3px] bg-black/70 px-0.5 text-[10px] leading-3 font-medium">
              +{dayGames.length - 1}
            </span>
          )}
          {tint && <span className="tint-solid absolute inset-x-0 bottom-0 h-[3px] rounded-b-[3px]" style={tint} />}
        </button>
      )}
    </div>
  )
}

/** A game's title, with its platform and its genres' icons under it. */
function GameLines({ game }: { game: Game }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
      <span className="max-w-full truncate text-[13px] text-ink"><Emoji value={game.title} /></span>
      <span className="flex max-w-full items-center gap-1.5 text-xs text-ink-faint">
        <PlatformBadge platform={game.platform} className="py-0 text-[10px]" />
        {genreIcons(game).map((genre) => (
          <span key={genre.id} data-tooltip={genre.name}>
            <LookupIcon value={genre.icon!} color={genre.color} />
          </span>
        ))}
      </span>
    </span>
  )
}

/** The games of a day in the order the day lists them. */
const DAY_ORDER = () => 0

/**
 * The "+N more" under a wider screen's busy day: a click (or the keyboard,
 * or a tap on a tablet) shows every game of the day in the same popup the
 * Stats page previews its games in. A game in it opens its panel, and has
 * its menu. Like a menu, a click anywhere else only closes it.
 */
function MoreGames({ date, dayGames, onOpenGame }: { date: string; dayGames: Game[]; onOpenGame: (game: Game) => void }) {
  const dateFormat = usePreference('date_format')
  const anchorRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`All ${dayGames.length} games of the day`}
        className={`self-start rounded-[3px] px-1 text-[10px] leading-3 transition-colors duration-75 hover:text-ink ${open ? 'text-ink' : 'text-ink-faint'}`}
      >
        +{dayGames.length - MAX_PER_DAY} more
      </button>
      <PressShield open={open} onClose={() => setOpen(false)} />
      <Popover anchorRef={anchorRef} open={open} onClose={() => setOpen(false)} placement="bottom-start" aria-label="Games of the day">
        <GamesPreview
          heading={formatDate(date, dateFormat)}
          games={open ? dayGames : []}
          detail={(game) => <PlatformBadge platform={game.platform} className="py-0 text-[10px]" />}
          order={DAY_ORDER}
          onOpenGame={(game) => {
            setOpen(false)
            onOpenGame(game)
          }}
        />
      </Popover>
    </>
  )
}

/** The unreleased outline of a game in a wider screen's day, right on its
 * edge rather than a pixel off it (see UNRELEASED_RING), so that it stays
 * clear of the game above and below. */
const DAY_UNRELEASED_RING = UNRELEASED_RING.replace('outline-offset-1', 'outline-offset-0')

/** A game in a wider screen's day: a row of its title, or its cover and
 * title where it is the day's only one. A row is 14px tall, its text's line,
 * with no padding of its own, so that three of them fit a day with room
 * between them. */
function CalendarGame({ game, single, onSelect }: { game: Game; single: boolean; onSelect: () => void }) {
  const triggerProps = useGameMenu(game)
  const unreleased = isUnreleased(game)
  return (
    <button
      {...triggerProps}
      type="button"
      onClick={onSelect}
      onPointerEnter={() => preloadImage(game.cover_image_url)}
      data-tooltip={game.title}
      className={`flex w-full items-center truncate overflow-hidden rounded-[3px] text-left font-medium transition-colors duration-75 hover:brightness-95 ${
        single ? 'min-h-0 flex-1 flex-col text-center' : 'gap-1 pr-1 pl-px text-[11px] leading-[14px]'
      } ${game.platform?.color ? 'tint' : 'bg-sunken text-ink hover:bg-hover'} ${unreleased ? DAY_UNRELEASED_RING : ''}`}
      style={game.platform?.color ? ({ '--tint': game.platform.color } as CSSProperties) : undefined}
    >
      <CoverImage
        url={game.cover_image_url}
        size="sm"
        className={single ? 'w-full grow basis-0 bg-black/10' : 'size-3 shrink-0 rounded-[2px] bg-black/10'}
        imageClassName={unreleased ? UNRELEASED_IMAGE : ''}
        iconClassName={single ? 'size-3.5' : 'size-2.5'}
        overlay={single}
      >
        {single && <WishlistCoverMark game={game} slot="thumb" />}
      </CoverImage>
      {/* A row's cover is too small to mark: its title carries the dot. */}
      {!single && <WishlistTitleDot game={game} />}
      <span className={single ? 'w-full truncate px-1.5 py-0.5 text-[11px]' : 'truncate'}>
        <Emoji value={game.title} />
      </span>
    </button>
  )
}

/** A game in the list a phone's day of several opens. */
function DayRow({ game, onSelect }: { game: Game; onSelect: () => void }) {
  const triggerProps = useGameMenu(game)
  return (
    <button
      {...triggerProps}
      type="button"
      onClick={onSelect}
      onPointerEnter={() => preloadImage(game.cover_image_url)}
      className={`flex w-full items-center gap-2 rounded-control py-1 pr-2 pl-1 text-left transition-colors duration-75 hover:bg-hover ${isUnreleased(game) ? UNRELEASED_RING : ''}`}
    >
      <CoverImage
        url={game.cover_image_url}
        size="sm"
        className="size-9 rounded-[3px] bg-well"
        imageClassName={isUnreleased(game) ? UNRELEASED_IMAGE : ''}
        iconClassName="size-3.5"
      >
        <WishlistCoverMark game={game} slot="thumb" />
      </CoverImage>
      <GameLines game={game} />
    </button>
  )
}
