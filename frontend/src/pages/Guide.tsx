import { useEffect, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { COMMANDS, PLACES, placesOf, type CommandSpec, type Place } from '../commands/catalogue'
import { ChevronRightIcon } from '../components/icons'
import { Key, Keys } from '../components/Key'
import { PageContainer } from '../components/PageContainer'
import { useScheduledBackups } from '../queries/useBackup'
import { useDeleted } from '../queries/useDeleted'
import { useDocumentTitle } from '../hooks/useDocumentTitle'

/** The guide's sections, in order, each at its own address (/guide#id),
 * which the rest of the app links to where a short explanation is not
 * enough. An id stays once something links to it. */
const SECTIONS = [
  { id: 'statuses', title: 'Statuses' },
  { id: 'details', title: "A game's details" },
  { id: 'identify', title: 'Identify' },
  { id: 'finding', title: 'Finding games' },
  { id: 'stats', title: 'Stats' },
  { id: 'records', title: 'Genres, developers, publishers and platforms' },
  { id: 'deleted', title: 'Deleted' },
  { id: 'backups', title: 'Backups' },
  { id: 'shortcuts', title: 'Shortcuts and menus' },
  { id: 'app', title: 'The installed app' },
] as const

export type GuideSectionId = (typeof SECTIONS)[number]['id']

/** Where whoever runs the server finds how to set it up. */
const SELF_HOSTING_DOCS = 'https://github.com/mperezfo/Gamelog/blob/main/docs/self-hosting.md'

/**
 * How the app works and what it can do beyond what each screen shows, in
 * plain words: written for whoever uses it, where `docs/` is for whoever
 * runs the server. Part of the app, so it works offline and looks like the
 * rest.
 *
 * Kept current with the app: a change to what a section describes changes
 * the section in the same pull request (see docs/development.md).
 */
export function Guide() {
  useDocumentTitle('Guide')
  useScrollToHash()

  return (
    <PageContainer>
      <article className="flex flex-col gap-10">
        <header className="flex flex-col gap-4">
          <h1 className="text-lg font-semibold tracking-tight text-ink">Guide</h1>
          <p className="text-sm leading-relaxed text-ink-muted">
            How Gamelog works, and what it can do beyond what each screen shows.
          </p>
          <nav aria-label="Contents">
            {/* Down the first column, then the second, as a list reads. */}
            <ol className="grid gap-x-8 gap-y-1.5 text-sm sm:grid-flow-col sm:grid-rows-5">
              {SECTIONS.map(({ id, title }, index) => (
                <li key={id} className="flex gap-2">
                  <span className="w-4 shrink-0 text-right text-ink-faint tabular-nums">{index + 1}</span>
                  <a href={`#${id}`} className="text-accent hover:underline">
                    {title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </header>

        <GuideSection id="statuses">
          <P>Every game has one of four statuses, which follow it from wanting it to finishing it:</P>
          <List>
            <li>
              <B>Wishlist</B>: wanted, not owned yet.
            </li>
            <li>
              <B>Pending</B>: owned, not started yet.
            </li>
            <li>
              <B>Playing</B>: in progress.
            </li>
            <li>
              <B>Played</B>: finished, or set aside.
            </li>
          </List>
          <P>
            On a wide screen the Dashboard shows them as a board, one column each. A game dragged to another column
            changes status; dragged within its column, it changes places with games of the same logged date, the
            rest staying in date order. On a smaller screen the board becomes tabs, one status at a time, which a
            swipe moves between, and a game's status changes from its form.
          </P>
          <P>
            A game still to come shows its cover faded, with a dashed outline. A game on the wishlist that is already
            out carries a small tag on its cover, as a reminder that it can be bought.
          </P>
        </GuideSection>

        <GuideSection id="details">
          <List>
            <li>
              <B>Score</B>: from 0 to 10, with one decimal. Stats average it.
            </li>
            <li>
              <B>Logged date</B>: the day that matters for the game, usually the day it was finished. The board puts
              the most recently logged games first, Stats count each played game in the month of its logged date,
              and the calendar can show logged dates instead of release dates. A played game without one is left out
              of Stats, so marking a game as played offers today.
            </li>
            <li>
              <B>Release date</B>: when the game came out, or comes out. <B>TBD</B>, in the date picker, marks a game
              announced without a date. Games still to come are listed under Coming up on the Dashboard.
            </li>
            <li>
              <B>Cover</B>: an image file, uploaded or dropped onto the cover, or one found with{' '}
              <B>Search image</B> on IGDB and SteamGridDB. Once picked, it can be moved and zoomed to frame well in
              the grid.
            </li>
            <li>
              <B>Notes</B>: anything else worth keeping about the game.
            </li>
          </List>
          <P>
            Genres, developers, publishers and a platform can be picked from the existing ones or typed in: a new
            name is marked <B>new</B>, and created when the game is saved.
          </P>
        </GuideSection>

        <GuideSection id="identify">
          <P>
            <B>Identify</B>, in a game's form, looks its title up on IGDB and fills in the release date, platform,
            developers and publishers from it. It takes two steps, since a title alone is often ambiguous (an
            original and its remake share one): pick the game among the results, then confirm what it would change.
          </P>
          <P>
            Nothing is saved until the game is: Apply only fills in the form. The game is then linked to its IGDB
            page, and the developers, publishers and platform it brought are linked too, so that the next game
            identified finds them.
          </P>
          <P>
            The quickest way to add a game is to type its title, Identify it, and pick a cover with Search image.
          </P>
        </GuideSection>

        <GuideSection id="finding">
          <P>
            The search box in the sidebar finds games, developers, publishers, platforms and genres from any page. A
            game picked opens it; anything else opens the Games page with the games that have it.
          </P>
          <P>
            The Games page lists the whole library, as a table or as a grid of covers. Its own search narrows the
            list (<B>Aa</B> asks for the exact words), <B>Filter</B> keeps the games of a status, platform, genre,
            developer, publisher, their country or a year, or those with a field still empty, and <B>Sort</B> orders
            them. Clicking a column header of the table sorts by it, and again turns the order around. The view and
            the order it opens in are set in <AppLink to="/account/preferences">Preferences</AppLink>. What is shown
            can be downloaded as a spreadsheet (CSV).
          </P>
        </GuideSection>

        <GuideSection id="stats">
          <P>
            Stats is about the games played: each one counts in the month of its logged date, so a played game
            without one is left out. A year can be picked to narrow the whole page to it.
          </P>
          <P>
            Pointing at a count or a bar previews the games behind it, and clicking it shows them on the Games page.
            On a phone, holding it does the preview.
          </P>
        </GuideSection>

        <GuideSection id="records">
          <P>
            Genres, developers, publishers and platforms have pages of their own, each a list with how many games
            have them. The count opens those games. A record can have an icon or an emoji and a colour, and a
            developer or publisher a country, which Stats break down by.
          </P>
          <P>
            A record some game still uses cannot be deleted: its delete button is disabled, and says by how many
            games. On a phone, the actions of a row are behind its <B>⋯</B>.
          </P>
        </GuideSection>

        <GuideSection id="deleted">
          <DeletedText />
        </GuideSection>

        <GuideSection id="backups">
          <P>
            <AppLink to="/account/backups">Account → Backups</AppLink> downloads the whole account as one .zip file:
            every game, genre, developer, publisher and platform, the profile, and every cover and avatar. What is in
            Deleted is not included.
          </P>
          <P>
            Restoring a backup replaces the games, the profile and the password with what it holds, and adds its
            genres, developers, publishers and platforms to the existing ones. The password must be changed
            afterwards, and every other browser signed in to the account is signed out. It is meant for moving to
            another server or recovering from a lost one, not for combining two libraries.
          </P>
          <ScheduledBackupsText />
        </GuideSection>

        <GuideSection id="shortcuts">
          <P>On a computer, the keyboard reaches most of the app:</P>
          <List>
            <li>
              <Keys of={COMMANDS.newGame} /> adds a game on the Dashboard and the Games page, and a new entry on the
              pages of genres, developers, publishers and platforms.
            </li>
            <li>
              <Keys of={COMMANDS.search} /> goes to the search box in the sidebar, from anywhere.
            </li>
            <li>
              <Keys of={COMMANDS.goGames} prefix /> shows a key beside each section of the sidebar, opening it if it
              is closed, and that key goes there: <Keys of={COMMANDS.goGames} /> to Games,{' '}
              <Keys of={COMMANDS.goStats} /> to Stats. The keys stay the same, so they can be pressed without
              looking. Any other key puts them away.
            </li>
            <li>
              <Keys of={COMMANDS.palette} /> (<Key>⌘</Key> on a Mac) lists what is done
              most often where one is, with each command's keys beside it: the open game's, the page's, the other
              sections. Typing looks through every command, the theme, signing out and the page's every sort,
              filter and control included, and <Key>Enter</Key> runs the one picked. The page's own wait while the game
              panel covers it.
            </li>
            <li>
              <Keys of={COMMANDS.searchGames} /> goes to the page's own search field, or to the sidebar's on the
              Dashboard.
            </li>
            <li>
              <Key>Esc</Key> closes the game panel, a menu or a popover.
            </li>
            <li>
              In the search results, <Key>↑</Key> <Key>↓</Key> move through them and <Key>Enter</Key> opens the
              one picked. In menus, the arrow keys move between entries.
            </li>
            <li>
              In a date field, the numbers can be typed straight through: it moves on to the next part by itself,{' '}
              <Key>←</Key> <Key>→</Key> move between day, month and year, and <Key>Backspace</Key> on an empty part
              goes back to the one before.
            </li>
          </List>
          <P>
            A button with a shortcut names it in its tooltip. The single keys (<Keys of={COMMANDS.newGame} />,{' '}
            <Keys of={COMMANDS.search} />, <Keys of={COMMANDS.searchGames} />, <Keys of={COMMANDS.goGames} prefix />)
            can be turned off in <AppLink to="/account/preferences">Account → Preferences</AppLink>;{' '}
            <Keys of={COMMANDS.palette} onlyFirst />, <Key>Esc</Key>, the arrow keys and <Key>Enter</Key> keep
            working.
          </P>
          <EveryCommand />
          <P>
            A right-click on a game anywhere (a card, a row, a search result, a calendar day) opens its menu: open
            its full page or a new tab, copy its title or link, save its cover, or delete it. A right-click on a link
            inside the app offers to open it in a new tab or copy it. On a phone, holding the game or the link does
            the same, and holding anything with a tooltip shows it.
          </P>
          <P>
            The notice left by a delete goes by itself after a few seconds; a right-click, or a swipe to the side on
            a phone, puts it away sooner.
          </P>
        </GuideSection>

        <GuideSection id="app">
          <P>
            Gamelog can be installed, with <B>Add to Home Screen</B> on a phone or the install button of the
            browser on a computer, and then opens in a window of its own. Holding its icon offers shortcuts: a new
            game, the search, and the games being played.
          </P>
          <P>
            When the server cannot be reached, the app still opens, read-only, with the library and its covers as
            they were the last time it reached the server. A strip at the top says so, and editing stays disabled
            until the server answers again. That copy is kept on each device after signing in on it once, and
            deleted on signing out.
          </P>
        </GuideSection>
      </article>
    </PageContainer>
  )
}

/** How long deleted things are kept, as this server keeps them. */
function DeletedText() {
  const { data } = useDeleted()
  const days = data?.keep_days
  const kept =
    days === undefined
      ? 'for as long as the server keeps them'
      : days === 0
        ? 'until removed from there'
        : `for ${days === 1 ? 'a day' : `${days} days`}`

  return (
    <>
      <P>
        Nothing is lost on a delete. A game or a record deleted leaves a notice with <B>Undo</B> for a few
        seconds, and is kept in <AppLink to="/account/deleted">Account → Deleted</AppLink> {kept}, from where it can
        be restored. After that it is deleted for good.
      </P>
      <P>
        A game restored brings back with it the deleted records it had. Restoring is refused while something else
        has the same name.
      </P>
    </>
  )
}

/** The scheduled backups, and whether this server takes them. */
function ScheduledBackupsText() {
  const { data } = useScheduledBackups()

  return (
    <>
      <P>
        The server can also take that same backup of every account by itself, every day, and keep a history of
        them, listed under Backups, each one a download.
        {data && (data.enabled ? ' This server takes them.' : ' This server does not take them yet.')}
      </P>
      <P>
        Whoever runs the server turns them on by saying how many daily, weekly and monthly backups to keep, with
        the settings <Code>GAMELOG_BACKUP_DAILY</Code>, <Code>GAMELOG_BACKUP_WEEKLY</Code> and{' '}
        <Code>GAMELOG_BACKUP_MONTHLY</Code>. The{' '}
        <a
          href={`${SELF_HOSTING_DOCS}#scheduled-backups`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-accent hover:underline"
        >
          server documentation
        </a>{' '}
        has the details.
      </P>
    </>
  )
}

/** Every command of the catalogue under the place it applies in, in the
 * catalogue's order, with its keys: folded away, since it is there to look
 * something up rather than to read through. */
function EveryCommand() {
  const commands: CommandSpec[] = Object.values(COMMANDS)
  const places = Object.keys(PLACES) as Place[]

  return (
    <details className="group">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-sm font-medium text-ink-muted transition-colors duration-75 hover:text-ink [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon className="size-4 shrink-0 transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none" />
        Every command and its keys
      </summary>
      <div className="mt-3 flex flex-col gap-4 pl-5">
        {places.map((place) => (
          <div key={place} className="flex flex-col gap-1">
            <h3 className="text-[13px] font-medium text-ink">{PLACES[place].title}</h3>
            <ul className="flex flex-col">
              {commands
                .filter((command) => placesOf(command).includes(place))
                .map((command) => (
                  <li
                    key={command.id}
                    className="flex items-baseline justify-between gap-3 border-b border-line py-1.5 text-sm text-ink-muted last:border-b-0"
                  >
                    <span>{typeof command.label === 'string' ? (command.guideLabel ?? command.label) : command.guideLabel}</span>
                    {command.keys && (
                      <span className="shrink-0 text-right">
                        <Keys of={command} />
                      </span>
                    )}
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </div>
    </details>
  )
}

/** A section, its heading the one in SECTIONS. */
function GuideSection({ id, children }: { id: GuideSectionId; children: ReactNode }) {
  const title = SECTIONS.find((section) => section.id === id)!.title
  return (
    // Clear of the top of the page when jumped to.
    <section id={id} className="flex scroll-mt-6 flex-col gap-3">
      <h2 className="text-base font-semibold tracking-tight text-ink">{title}</h2>
      {children}
    </section>
  )
}

function P({ children }: { children: ReactNode }) {
  return <p className="text-sm leading-relaxed text-ink-muted">{children}</p>
}

function List({ children }: { children: ReactNode }) {
  return (
    <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm leading-relaxed text-ink-muted marker:text-ink-faint">
      {children}
    </ul>
  )
}

/** A name as the app shows it: a button, a field, a status. */
function B({ children }: { children: ReactNode }) {
  return <span className="font-medium text-ink">{children}</span>
}

function Code({ children }: { children: ReactNode }) {
  return <code className="text-xs text-ink">{children}</code>
}

function AppLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="text-accent hover:underline">
      {children}
    </Link>
  )
}

/**
 * Brings the section an address names into view: on arriving from a link
 * elsewhere in the app, which a client-side navigation does not do by
 * itself, and on following one of the contents.
 */
function useScrollToHash() {
  const { hash } = useLocation()
  useEffect(() => {
    if (!hash) return
    document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView()
  }, [hash])
}
