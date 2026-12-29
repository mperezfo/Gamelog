import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { GameCoverCard } from '../components/GameCoverCard'
import { Gallery } from '../components/Gallery'
import { LibraryBoard } from '../components/LibraryBoard'
import { LibraryTabs } from '../components/LibraryTabs'
import { Loading } from '../components/Loading'
import { ErrorNotice } from '../components/Notice'
import { GameCalendar } from '../components/GameCalendar'
import { MenuLink } from '../components/MenuLink'
import { UpcomingRelease } from '../components/UpcomingRelease'
import { Welcome } from '../components/Welcome'
import { NewGameButton } from '../components/NewGameButton'
import { PageHeader, PhoneHeader } from '../components/PageHeader'
import { useConsoleSummary } from '../hooks/useConsoleSummary'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useGameModal } from '../hooks/useGameModal'
import { useGames } from '../queries/useGames'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { useOffline } from '../queries/useOffline'
import { compareForBoard, compareNames } from '../lib/gameSort'
import { upcomingGames } from '../lib/upcoming'
import { GAME_STATUSES, type Game, type GameStatus } from '../types/game'

const TOP_RATED_COUNT = 10

/**
 * Where most of the time on this application goes: the whole library at a
 * glance, and the fastest path to editing any one game in it.
 */
export function Dashboard() {
  useDocumentTitle()
  const games = useGames()

  const modal = useGameModal()
  const offline = useOffline()
  // A library with no games yet gets the Welcome in place of the whole
  // page, header included.
  const empty = games.data?.length === 0
  // The library board is only capped to the calendar's height from `xl` up,
  // where the two sit side by side (see the comment further down); below
  // that they stack, and each keeps its own natural height instead.
  //
  // This is measured and applied in plain pixels rather than through CSS
  // alone (`items-stretch` etc.) on purpose: stretching only ever grows a
  // shorter flex item up to match a taller one, it never shrinks the taller
  // one down, and CSS Grid's own row tracks size to a row's tallest item's
  // *content* height by default regardless, so nothing about this layout
  // naturally caps the four board columns to the calendar's height without
  // a real, resolved pixel number.
  const rowRef = useRef<HTMLDivElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const calendarRef = useRef<HTMLDivElement>(null)
  const [calendarHeight, setCalendarHeight] = useState<number | null>(null)
  // Distance from the top of the row to the top of the column grid, i.e.
  // the height the "Library" heading itself takes up, which each column's
  // available height has to be reduced by.
  const [headerOffset, setHeaderOffset] = useState(0)
  // The calendar beside the board, from `xl` up, sets the columns' height.
  const isWideLayout = useMediaQuery('(min-width: 1280px)')
  // The four columns side by side, from `lg` up; below it, LibraryTabs.
  const isBoardLayout = useMediaQuery('(min-width: 1024px)')

  useEffect(() => {
    // Refs are still null on the very first render: the whole board is
    // behind `!games.isPending` (see below), so there is nothing to measure
    // until that flips and the elements actually mount. The column grid
    // also comes and goes with `isBoardLayout`, and the whole board with
    // `empty`: the Welcome takes its place, and the last height measured
    // as the calendar left was 0.
    const calendarEl = calendarRef.current
    if (!calendarEl) return

    function measure() {
      setCalendarHeight(calendarEl!.getBoundingClientRect().height)
      if (rowRef.current && gridRef.current) {
        setHeaderOffset(gridRef.current.getBoundingClientRect().top - rowRef.current.getBoundingClientRect().top)
      }
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(calendarEl)
    if (gridRef.current) observer.observe(gridRef.current)
    return () => observer.disconnect()
  }, [games.isPending, isBoardLayout, empty])

  const boardColumnHeight =
    isWideLayout && calendarHeight != null ? Math.max(calendarHeight - headerOffset, 0) : undefined

  const all = useMemo(() => games.data ?? [], [games.data])

  // Coming up, Top rated and Best of each genre only show while they have
  // something to show: an empty section is a permanent empty box for
  // someone who does not use what it is for, and most of a new library.
  const hasUpcoming = useMemo(() => upcomingGames(all).length > 0, [all])

  const topRated = useMemo(
    () =>
      all
        .filter((g) => g.score != null)
        .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
        .slice(0, TOP_RATED_COUNT),
    [all],
  )

  const bestPerGenre = useMemo(() => {
    const best = new Map<number, { name: string; game: Game }>()
    for (const game of all) {
      if (game.score == null) continue
      for (const genre of game.genres ?? []) {
        const current = best.get(genre.id)
        if (!current || (game.score ?? 0) > (current.game.score ?? 0)) {
          best.set(genre.id, { name: genre.name, game })
        }
      }
    }
    return Array.from(best.values()).sort((a, b) => compareNames(a.name, b.name))
  }, [all])

  const byStatus = useMemo(() => {
    const groups: Record<GameStatus, Game[]> = { wishlist: [], pending: [], playing: [], played: [] }
    for (const game of all) groups[game.status].push(game)
    for (const status of GAME_STATUSES) groups[status].sort(compareForBoard)
    return groups
  }, [all])

  useConsoleSummary(games.data ? 'dashboard' : null, 'Showing the dashboard', {
    wishlist: byStatus.wishlist.length,
    pending: byStatus.pending.length,
    playing: byStatus.playing.length,
    played: byStatus.played.length,
  })

  return (
    // Capped, and centred past the cap, for an ultra-wide screen, where the
    // board and the calendar would otherwise drift apart. The cap is about
    // what the page gets on a 1920-pixel monitor, so up to there nothing
    // changes, and the two halves keep the balance they have on one.
    <div className="mx-auto flex w-full max-w-[1880px] flex-col gap-8 px-(--page-pad) py-5 sm:py-6">
      {/* The Welcome is the whole page while the library is empty: the title
          would only frame it, and it holds its own New game button. */}
      {empty ? (
        <PhoneHeader title="Dashboard" />
      ) : (
        <PageHeader title="Dashboard">
          <NewGameButton className="max-sm:hidden" />
        </PageHeader>
      )}

      {!offline && <ErrorNotice error={games.error} />}

      {empty && <Welcome offline={offline} />}

      {/* While a request is out: offline, with nothing kept on the device,
          the offline banner says why the page is empty. */}
      {games.isLoading && <Loading />}

      {/* Only with games to show: with an error and nothing kept on the
          device, the notice above is the whole page. */}
      {games.data && !empty && (
        <>
          {hasUpcoming && (
            <Section title="Coming up">
              <UpcomingRelease games={all} onSelectGame={modal.openGame} />
            </Section>
          )}

          {/* Side by side from `xl` up, like the Notion board this replaces.
              On a wide screen, extra room past both panels' preferred
              widths (`xl:basis-[...]` below) is split evenly between them:
              both carry a plain `xl:grow`, so the board keeps gaining
              columns' worth of breathing room and the calendar keeps
              gaining cell size together, rather than one soaking up every
              extra pixel while the other sits pinned at its basis.

              Shrinking works differently, and deliberately so:
              library gives up width first, all the way down to
              `xl:min-w-[520px]` (roughly what four legible columns need),
              before the calendar loses anything past its own preferred
              width. Only once library is already pinned at that floor does
              the calendar start shrinking too, down to `xl:min-w-[320px]`,
              enough that its month grid still functions. That ordering
              comes from `xl:basis-[720px] xl:shrink-[3]` on library against
              `xl:basis-[420px] xl:shrink` on the calendar: flexbox assigns
              shrinkage in proportion to basis × shrink-factor, so library's
              much larger share absorbs nearly all of it until it is
              clamped at its floor, at which point the algorithm redirects
              the rest to the calendar, the only item left that can still
              give up space.

              Below `lg` the Library is LibraryTabs instead, one status at a
              time in a list that grows with the page: four stacked columns
              each scrolling on their own fought the page for every scroll
              gesture.

              The four status columns are always laid out four across
              from `lg` up regardless of how much width the flex row above
              actually gives this side (`isBoardLayout` keys off the
              viewport, not this container), so on a narrow *xl*
              window (the two sit side by side, but there isn't much row
              left after the sidebar) the columns need their own floor
              or they get squeezed arbitrarily thin, to the point titles are
              unreadable; `xl:min-w-[520px]` on the wrapper is that floor.

              From `xl` up each of the four columns is also capped to
              `boardColumnHeight` (the calendar's measured height, minus the
              "Board" heading), so the board reaches all the way down to
              the calendar's bottom edge and scrolls internally instead of
              stopping short (a gap) or growing to fit every pending game (no
              scrolling at all, just a very tall page). See the comment by
              `boardColumnHeight` above for why this has to be a real,
              measured pixel value rather than CSS alignment alone. */}
          <div ref={rowRef} className="flex flex-col gap-8 xl:flex-row xl:items-start">
            <div className="min-w-0 xl:min-w-[520px] xl:basis-[720px] xl:shrink-[3] xl:grow">
              <Section title="Board">
                {isBoardLayout ? (
                  <LibraryBoard
                    ref={gridRef}
                    byStatus={byStatus}
                    columnHeight={boardColumnHeight}
                    onOpenGame={modal.openGame}
                  />
                ) : (
                  <LibraryTabs byStatus={byStatus} onOpenGame={modal.openGame} />
                )}
              </Section>
            </div>

            <div ref={calendarRef} className="w-full min-w-0 xl:min-w-[320px] xl:basis-[420px] xl:shrink xl:grow">
              <Section title="Calendar">
                <GameCalendar games={all} onSelectGame={modal.openGame} />
              </Section>
            </div>
          </div>

          {topRated.length > 0 && (
            <Section title="Top rated" link={{ to: '/games?sort=score&sortDir=desc', tooltip: 'See all games by score' }}>
              <Gallery>
                {topRated.map((game) => (
                  <GameCoverCard
                    key={game.id}
                    game={game}
                    onClick={() => modal.openGame(game)}
                    variant="top"
                    className="w-40 shrink-0"
                  />
                ))}
              </Gallery>
            </Section>
          )}

          {bestPerGenre.length > 0 && (
            <Section title="Best of each genre">
              <Gallery>
                {bestPerGenre.map(({ name, game }) => (
                  <GameCoverCard
                    key={name}
                    game={game}
                    onClick={() => modal.openGame(game)}
                    caption={name}
                    variant="genre"
                    className="w-28 shrink-0"
                  />
                ))}
              </Gallery>
            </Section>
          )}
        </>
      )}

    </div>
  )
}

function Section({
  title,
  link,
  children,
}: {
  title: string
  /** Where the title leads, for one that does, and what its tooltip says. */
  link?: { to: string; tooltip: string }
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold tracking-tight text-ink">
        {link ? (
          <MenuLink to={link.to} label={title} data-tooltip={link.tooltip} className="underline-offset-2 hover:underline">
            {title}
          </MenuLink>
        ) : (
          title
        )}
      </h2>
      {children}
    </section>
  )
}
