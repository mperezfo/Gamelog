import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'

import { COMMANDS } from '../commands/catalogue'
import { useCommands } from '../commands/registry'
import { useGameMenu } from '../hooks/useGameMenu'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { useSwipePager } from '../hooks/useSwipePager'
import { useToday } from '../hooks/useToday'
import { usePreference } from '../queries/useSession'
import { monthGrid, WEEKDAY_LABELS } from '../lib/calendar'
import { coverFitStyle, coverFocalStyle, preloadImage } from '../lib/cover'
import { formatDate } from '../lib/format'
import { UNRELEASED_IMAGE, UNRELEASED_RING, isUnreleased } from '../lib/upcoming'
import type { CalendarView } from '../types/auth'
import type { Game } from '../types/game'
import { Button } from './Button'
import { ChevronLeftIcon, ChevronRightIcon } from './icons'
import { CoverImage } from './CoverImage'
import { WishlistCoverMark, WishlistTitleDot } from './WishlistMark'
import { Emoji } from './Emoji'
import { GamesPreview } from './GamesPreview'
import { LookupIcon } from './LookupIcon'
import { MonthPicker } from './MonthPicker'
import { PlatformBadge } from './PlatformBadge'
import { Popover } from './Popover'
import { PressShield } from './PressShield'
import { SegmentedControl, type SegmentedOption } from './SegmentedControl'

type DateField = 'release_date' | 'logged_date'

const FIELD_OPTIONS: SegmentedOption<DateField>[] = [
  { value: 'release_date', label: 'Release dates' },
  { value: 'logged_date', label: 'Logged dates' },
]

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

/** A game's genres that have an icon to show. */
function genreIcons(game: Game) {
  return (game.genres ?? []).filter((genre) => genre.icon)
}

function startOfThisMonth(): Date {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), 1)
}

function addMonths(month: Date, months: number): Date {
  return new Date(month.getFullYear(), month.getMonth() + months, 1)
}

/** How many months `to` is after `from`. */
function monthsBetween(from: Date, to: Date): number {
  return (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth()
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
  // The month in the middle of the track a swipe moves, with the one before
  // and the one after on either side. It catches up with `month` once a
  // swipe's slide is over, and the track is put back on the middle at once,
  // which shows the same month in the same place: months have no end, and
  // the track only ever needs these three.
  const [centre, setCentre] = useState(month)
  // A phone's day is too narrow for a title: there it is the first game's
  // cover alone, and a day of several opens a list of them in full.
  const isPhone = !useMediaQuery('(min-width: 640px)')
  const [openDay, setOpenDay] = useState<string | null>(null)
  const [dayAnchor, setDayAnchor] = useState<HTMLElement | null>(null)
  const dayAnchorRef = useMemo(() => ({ current: dayAnchor }), [dayAnchor])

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

  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const index = 1 + monthsBetween(centre, month)
  const { viewportRef, trackRef, panelRef, trackHandlers, placeNext } = useSwipePager(3, index, swipedTo, {
    bleed: 0,
    gap: 1,
  })

  /** A swipe let go of, towards the month before (0) or after (2). */
  function swipedTo(page: number) {
    const swiped = addMonths(centre, page - 1)
    setMonth(swiped)
    setOpenDay(null)
    // With nothing sliding, there is no end of a slide to wait for.
    if (reducedMotion) {
      placeNext()
      setCentre(swiped)
    }
  }

  /** Shows another month at once, from a button, a key or the picker. */
  function go(next: Date) {
    // Mid-slide, the track is on a side month: it goes back to the middle
    // at once, under the month now there.
    if (index !== 1) placeNext()
    setMonth(next)
    setCentre(next)
    setOpenDay(null)
  }

  const showingThisMonth = month.getTime() === startOfThisMonth().getTime()
  const step = (months: number) => go(addMonths(month, months))
  // Its buttons, found by typing in the palette.
  useCommands([
    { command: COMMANDS.calendarToday, run: () => go(startOfThisMonth()), enabled: !showingThisMonth },
    { command: COMMANDS.calendarNext, run: () => step(1) },
    { command: COMMANDS.calendarPrevious, run: () => step(-1) },
    { command: COMMANDS.calendarRelease, run: () => setField('release_date'), enabled: field !== 'release_date' },
    { command: COMMANDS.calendarLogged, run: () => setField('logged_date'), enabled: field !== 'logged_date' },
  ])

  const todayKey = useToday()
  const pages = useMemo(
    () =>
      [-1, 0, 1].map((offset) => {
        const shown = addMonths(centre, offset)
        return { key: `${shown.getFullYear()}-${shown.getMonth()}`, cells: monthGrid(shown, todayKey) }
      }),
    [centre, todayKey],
  )
  const openGames = openDay ? (byDay.get(openDay) ?? []) : []

  function openGame(game: Game) {
    setOpenDay(null)
    onSelectGame(game)
  }

  return (
    <div className="flex flex-col gap-3">
      <SegmentedControl
        aria-label="Dates shown"
        options={FIELD_OPTIONS}
        value={field}
        onChange={setField}
        className="self-start"
      />

      <div className="flex items-center justify-between gap-2">
        <MonthPicker month={month} onChange={go} />

        <div className="flex items-center gap-1">
          <Button variant="ghost" className="h-7 px-2 text-xs" onClick={() => go(startOfThisMonth())}>
            Today
          </Button>
          <Button
            variant="ghost"
            className="px-2"
            aria-label="Previous month"
            onClick={() => step(-1)}
          >
            <ChevronLeftIcon className="size-4" />
          </Button>
          <Button
            variant="ghost"
            className="px-2"
            aria-label="Next month"
            onClick={() => step(1)}
          >
            <ChevronRightIcon className="size-4" />
          </Button>
        </div>
      </div>

      <div className="overflow-hidden rounded-control border border-line bg-line text-xs">
        <div className="grid grid-cols-7 gap-px">
          {WEEKDAY_LABELS.map((label) => (
            <div key={label} className="bg-sunken px-1.5 py-1 text-center font-medium text-ink-faint">
              {label}
            </div>
          ))}
        </div>

        {/* The months, side by side on a track that a swipe moves (see
            useSwipePager), a line apart, like the days. Every day is the
            same height, so a month keeps the calendar's height whatever it
            holds: tall enough for three titles and a "+N more", and a
            single game's cover fills whatever is left. On a phone, a day is
            its first game's cover (see CoverDay). */}
        <div ref={viewportRef} className="mt-px overflow-clip">
          <div
            ref={trackRef}
            {...trackHandlers}
            onTransitionEnd={(event) => {
              trackHandlers.onTransitionEnd(event)
              // A swipe's slide to a side month is over: back to the middle.
              if (event.target === event.currentTarget && index !== 1) {
                placeNext()
                setCentre(month)
              }
            }}
            className="flex touch-pan-y touch-pinch-zoom items-start"
          >
            {pages.map(({ key, cells }, page) => (
              <div
                // By month, so that a month moving to the middle keeps
                // what it has drawn.
                key={key}
                ref={panelRef(page)}
                // Only the month shown can be reached.
                inert={page !== index}
                className="grid w-full shrink-0 grid-cols-7 gap-px"
              >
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
            ))}
          </div>
        </div>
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
          // A cover alone says nothing to a screen reader.
          aria-label={dayGames.length === 1 ? first.title : `All ${dayGames.length} games of the day`}
          // White, for the press's ripple to read over the picture.
          className={`relative flex min-h-0 w-full flex-1 rounded-[3px] text-white ${isUnreleased(first) ? UNRELEASED_RING : ''}`}
        >
          <CoverImage
            url={first.cover_image_url}
            game={first}
            size="sm"
            className="size-full rounded-[3px] bg-black/10 text-ink-faint"
            style={coverFocalStyle(first)}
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
  const fit = useCoverFit(game)
  return (
    <button
      {...triggerProps}
      type="button"
      onClick={onSelect}
      onPointerEnter={() => preloadImage(game.cover_image_url)}
      data-tooltip={game.title}
      className={`flex w-full items-center truncate overflow-hidden rounded-[3px] text-left font-medium fade-after hover:brightness-95 ${
        single ? 'min-h-0 flex-1 flex-col text-center' : 'gap-1 pr-1 pl-px text-[11px] leading-[14px]'
      } ${game.platform?.color ? 'tint' : 'bg-sunken text-ink hover:bg-hover'} ${unreleased ? DAY_UNRELEASED_RING : ''}`}
      style={game.platform?.color ? ({ '--tint': game.platform.color } as CSSProperties) : undefined}
    >
      <CoverImage
        url={game.cover_image_url}
        game={game}
        size="sm"
        className={single ? 'w-full grow basis-0 bg-black/10' : 'size-3 shrink-0 rounded-[2px] bg-black/10'}
        style={single ? fit.style : coverFocalStyle(game)}
        onLoad={single ? fit.onLoad : undefined}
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

/** The crop of a cover in a box of any shape (see coverFitStyle): a day's
 * only game takes whatever shape the day leaves it, wide on a large screen.
 * The portrait crop's zoom would stretch a thumbnail past its resolution
 * there, so the box is only slid to centre on the crop. Measured once the
 * image is in, and again whenever the box changes shape. */
function useCoverFit(game: Game) {
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [boxAspect, setBoxAspect] = useState<number | null>(null)

  useEffect(() => {
    if (!image) return
    const observer = new ResizeObserver(() => setBoxAspect(image.clientWidth / image.clientHeight))
    observer.observe(image)
    return () => observer.disconnect()
  }, [image])

  const style =
    image && boxAspect && image.naturalHeight
      ? coverFitStyle(game, image.naturalWidth / image.naturalHeight, boxAspect)
      : undefined
  return { style, onLoad: setImage }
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
      className={`flex w-full items-center gap-2 rounded-control py-1 pr-2 pl-1 text-left fade-after hover:bg-hover ${isUnreleased(game) ? UNRELEASED_RING : ''}`}
    >
      <CoverImage
        url={game.cover_image_url}
        game={game}
        size="sm"
        className="size-9 rounded-[3px] bg-well"
        style={coverFocalStyle(game)}
        imageClassName={isUnreleased(game) ? UNRELEASED_IMAGE : ''}
        iconClassName="size-3.5"
      >
        <WishlistCoverMark game={game} slot="thumb" />
      </CoverImage>
      <GameLines game={game} />
    </button>
  )
}
