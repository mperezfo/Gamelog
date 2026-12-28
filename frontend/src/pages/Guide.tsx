import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { COMMANDS, listingOf, PLACES, placesOf, type CommandSpec, type Place } from '../commands/catalogue'
import { ChevronRightIcon, SearchIcon } from '../components/icons'
import { Key, Keys } from '../components/Key'
import { PageContainer } from '../components/PageContainer'
import { useScheduledBackups } from '../queries/useBackup'
import { useDeleted } from '../queries/useDeleted'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useGlideToHash } from '../hooks/useGlideToHash'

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
  useGlideToHash()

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
                  <Link to={`#${id}`} className="text-accent hover:underline">
                    {title}
                  </Link>
                </li>
              ))}
            </ol>
          </nav>
        </header>

        <GuideSection id="statuses">
          <P>Every game has one of four statuses. They follow a game from wanting it to finishing it:</P>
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
            On a wide screen the Dashboard shows the statuses as a board, with one column each. Drag a game to
            another column to change its status. Within a column, a game can only change places with games of the
            same logged date. The other games stay in date order. On a smaller screen the board becomes tabs, one
            per status. Swipe to move between them. To change a game's status, use its panel.
          </P>
          <P>The Dashboard's calendar shows a month at a time. On a phone, swipe it to change month.</P>
          <P>
            A game that is not out yet has a faded cover with a dashed outline. A wishlist game that is already out
            has a small tag on its cover, as a reminder that it has not been bought yet.
          </P>
        </GuideSection>

        <GuideSection id="details">
          <List>
            <li>
              <B>Score</B>: from 0 to 10, with one decimal. Stats shows the average.
            </li>
            <li>
              <B>Logged date</B>: the day that matters for the game, usually the day it was finished. The board shows
              the most recently logged games first. Stats places each played game in the month of its logged date,
              and the <B>Played year</B> filter on the Games page goes by its year. The calendar can switch between
              release dates and logged dates. A played game without a logged date is left out of the charts in
              Stats. That is why the field offers a <B>Today</B> button when a game is marked as played.
            </li>
            <li>
              <B>Release date</B>: when the game came out, or will come out. For a game announced without a date,
              pick <B>TBD</B> in the date picker. The Dashboard lists the games not out yet under Coming up. When IGDB
              has a different date for one of them, Coming up shows it (<B>IGDB now says …</B>). <B>Apply</B> saves it.
            </li>
            <li>
              <B>Cover</B>: an image file, uploaded or dropped onto the cover.{' '}
              <B>
                <InlineIcon icon={SearchIcon} /> Search for an image
              </B>{' '}
              finds one on IGDB and SteamGridDB. Once picked, the cover can be moved and zoomed so it looks right in the
              grid. Right-click the cover (touch and hold on a phone) to open it in a new tab or save it.
            </li>
            <li>
              <B>Notes</B>: anything else worth keeping about the game. Web addresses in the notes become links.
              Click one to open it. Right-click it (touch and hold on a phone) to open it in a new tab or copy it.
            </li>
          </List>
          <P>
            Genres, developers, publishers and the platform can be picked from the existing ones or typed in. A name
            that does not exist yet shows a small <B>new</B> tag. It is only created when the game is saved.
            Right-click one of them (touch and hold on a phone) to see its games. <Key>Ctrl</Key>+click goes straight to
            them.
          </P>
          <P>On a phone, swipe a game's panel to the right to close it.</P>
        </GuideSection>

        <GuideSection id="identify">
          <P>
            <B>Identify</B>, in a game's panel, looks up the title on IGDB. It fills in the title, release date,
            platform, developers and publishers. Pressing <Key>Enter</Key> in the title field also starts it. It
            takes two steps, because a title alone is often ambiguous (an original
            and its remake share one, for example). First pick the game from the results, then choose which fields
            to change.
          </P>
          <P>
            <B>Apply</B> only fills in the panel: nothing is saved until the game is saved. Then the game is linked
            to its IGDB page. The developers, publishers and platform it brought are linked too, so Identify reuses
            them for the next game.
          </P>
          <P>
            The quickest way to add a game is to type its title, Identify it, and pick a cover with{' '}
            <B>
              <InlineIcon icon={SearchIcon} /> Search for an image
            </B>
            .
          </P>
        </GuideSection>

        <GuideSection id="finding">
          <P>
            The search box in the sidebar finds games, developers, publishers, platforms and genres from any page.
            Picking a game opens it. Picking anything else opens the Games page with the games that have it.
          </P>
          <P>
            The Games page lists the whole library: as a table, as a grid of covers, or as covers in sections that
            follow the order (one per letter, score, year and so on). Its own search narrows the
            list, and <B>Aa</B> matches the exact words. <B>Filter</B> keeps only the games with a given status,
            platform, genre, developer, publisher, country or year. It can also filter by how long after its
            release a game was played, or keep only the games where a given field is empty. <B>Sort</B> changes the order. In the table, click a column header to sort by it, and
            click it again to reverse the order. Click a platform, a genre, a developer or a publisher there to show
            only its games, and click it again to show them all. <AppLink to="/account/preferences">Preferences</AppLink> sets the
            default view and order. The games shown can be downloaded as a CSV file.
          </P>
        </GuideSection>

        <GuideSection id="stats">
          <P>
            Stats only looks at played games. Each one is placed in the month of its logged date, so a played game
            without a logged date is left out of the charts. When there are some, a warning sign next to{' '}
            <B>Played</B> leads to them. Pick a specific year to see the whole page for that year only. In the chart
            of all years, click a year to open its months.
          </P>
          <P>
            Point at a count, a bar or a row to preview its games. On a phone, touch and hold it instead. Click a
            row to highlight its games in every chart. Click it again to stop. The arrow at the end of a row
            opens its games on the Games page.
          </P>
          <P>The breakdown lists the games by platform, genre, developer or publisher. On a phone, swipe it to move between them.</P>
        </GuideSection>

        <GuideSection id="records">
          <P>
            The Genres, Developers, Publishers and Platforms pages show how many games have each item. Click the
            count to see those games. A genre can have an icon or an emoji, with a colour. A platform can have a
            colour. A developer or a publisher can have a country. Stats can group games by country.
          </P>
          <P>
            An item that a game still uses cannot be deleted. Its delete button is disabled, and its tooltip says
            how many games use it. On a phone, a row's actions are behind its <B>⋯</B>.
          </P>
        </GuideSection>

        <GuideSection id="deleted">
          <DeletedText />
        </GuideSection>

        <GuideSection id="backups">
          <P>
            <AppLink to="/account/backups">Account → Backups</AppLink> downloads the whole account as one .zip file.
            It holds every game, genre, developer, publisher and platform, the profile, the preferences, and every
            cover and profile picture. Games and other items waiting in Deleted are not included.
          </P>
          <P>
            Restoring a backup replaces the games, the genres, developers, publishers and platforms, the profile and
            the preferences with the ones in the backup. The password, the recovery codes, the API tokens and Deleted
            stay as they are. A copy of the account is saved first, and listed under Restore as Before the last
            restore: restoring that copy undoes the restore. Restoring is meant for moving to another server or
            recovering from a lost one. It should not be used to merge two libraries.
          </P>
          <P>
            If the password is lost, a recovery code gets the account back.{' '}
            <AppLink to="/account/security">Account → Security</AppLink> generates ten of them. Each one works once.
            On the sign-in page, Use a recovery code asks for the username, a code and a new password. Without codes,
            the admin can set a new password.
          </P>
          <ScheduledBackupsText />
        </GuideSection>

        <GuideSection id="shortcuts">
          <P>
            On a computer, <Keys of={COMMANDS.palette} /> (<Key>⌘</Key> on a Mac) opens the command palette. It
            shows the most common commands for the current screen. Type to search through every command, including
            the theme, signing out and each page's sorts, filters and controls.
            Press <Key>Enter</Key> to run the selected one. While the game panel is open, the page's commands are
            hidden.
          </P>
          <EveryCommand />
          <P>Commands with a shortcut also run from the keyboard. Other useful keys:</P>
          <List>
            <li>
              <Keys of={COMMANDS.goGames} prefix /> shows a key next to each section in the sidebar (and opens the
              sidebar if it is closed). Press that key to go to the section: <Keys of={COMMANDS.goGames} /> goes to
              Games, <Keys of={COMMANDS.goStats} /> to Stats, and so on. The keys always stay the same, so they soon
              become muscle memory. Any other key hides them.
            </li>
            <li>
              On the Games page, and in the lists of genres, developers, publishers and platforms, the arrow keys
              select a game or an entry. <Key>Enter</Key> opens it. <Key>Home</Key> and <Key>End</Key> go to the
              first and the last one. <Key>Esc</Key> clears the selection. In the page's search box, <Key>↓</Key>{' '}
              goes to the first result.
            </li>
            <li>
              In those lists, <Key>←</Key> <Key>→</Key> move between the selected entry and its edit and delete
              buttons.
            </li>
            <li>
              <Key>Esc</Key> closes the game panel, a menu or a popover.
            </li>
            <li>
              While a game is open, <Keys of={COMMANDS.saveGame} /> saves it, or creates it, from any field (
              <Key>⌘</Key> <Key>Enter</Key> on a Mac). A plain <Key>Enter</Key> never does.
            </li>
            <li>
              In the search results, <Key>↑</Key> <Key>↓</Key> move through the list, and <Key>Enter</Key> opens
              the selected result. In menus, the arrow keys move between entries.
            </li>
            <li>
              In a date field, the numbers can be typed in one go: the field moves on to the next part by itself.{' '}
              <Key>←</Key> <Key>→</Key> move between day, month and year. <Key>Backspace</Key> on an empty part goes
              back to the previous one.
            </li>
          </List>
          <P>
            A button's tooltip shows its shortcut (if it has one). The single-key shortcuts (
            <Keys of={COMMANDS.newGame} />, <Keys of={COMMANDS.search} />, <Keys of={COMMANDS.searchGames} />,{' '}
            <Keys of={COMMANDS.goGames} prefix />) can be turned off in{' '}
            <AppLink to="/account/preferences">Account → Preferences</AppLink>. <Keys of={COMMANDS.palette} onlyFirst />,{' '}
            <Keys of={COMMANDS.saveGame} />, <Key>Esc</Key>, the arrow keys and <Key>Enter</Key> still work.
          </P>
          <P>
            For anyone used to Vim, <AppLink to="/account/preferences">Account → Preferences</AppLink> has a switch for
            Vim-like keys. It is off by default, and needs the single-key shortcuts on. It adds these keys:
          </P>
          <List>
            <li>
              <Key>H</Key> <Key>J</Key> <Key>K</Key> <Key>L</Key> work as <Key>←</Key> <Key>↓</Key> <Key>↑</Key>{' '}
              <Key>→</Key>, except in text fields.
            </li>
            <li>
              <Key>Ctrl</Key> <Key>J</Key> and <Key>Ctrl</Key> <Key>K</Key> move down and up a list while typing in its
              search box. That includes the command palette, which closes with <Key>Esc</Key>.
            </li>
            <li>
              <Key>Ctrl</Key> <Key>D</Key> and <Key>Ctrl</Key> <Key>U</Key> go down and up half a screen.
            </li>
            <li>
              <Key>Ctrl</Key> <Key>O</Key> and <Key>Ctrl</Key> <Key>I</Key> go back and forward, like the browser&apos;s
              arrows.
            </li>
            <li>
              <Key>0</Key> (or <Key>_</Key>) and <Key>$</Key> go to the start and the end of a row in the Games grid. In
              the table, they scroll all the way to the left and to the right.
            </li>
            <li>
              <Keys of={COMMANDS.undo} /> undoes a delete while its notice shows.
            </li>
          </List>
          <P>
            Right-click a game anywhere to open its menu: on a card, a row, a search result or a calendar day. The
            menu can open the game's full page or a new tab, copy its title or link, save its cover, or delete the
            game. Right-click a link inside the app to open it in a new tab or copy it. On a phone, touch and hold
            the game or the link instead. Touch and hold anything with a tooltip to see the tooltip.
          </P>
          <P>
            After a delete, a notice shows for a few seconds and then goes away. To close it sooner, right-click it,
            or swipe it to the side on a phone.
          </P>
        </GuideSection>

        <GuideSection id="app">
          <P>
            Gamelog can be installed as an app. On a phone, use the browser's <B>Add to Home Screen</B> option (some
            browsers call it <B>Install app</B>). Touch and hold the app's icon for shortcuts: create a new game, open
            the search, or see the games being played.
          </P>
          <P>
            When the server cannot be reached, Gamelog still opens, as an app or in the browser, but in read-only
            mode. It shows the library and its covers as they were the last time it reached the server. A strip at
            the top says so, and editing stays off until the server answers again. Each device keeps this copy once someone has signed in on it, and
            deletes it on signing out.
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
        ? 'until they are removed by hand'
        : `for ${days === 1 ? 'a day' : `${days} days`}`

  return (
    <>
      <P>
        Nothing is lost on a delete. When a game or another item is deleted, a notice with <B>Undo</B> shows for a
        few seconds. Deleted items go to <AppLink to="/account/deleted">Account → Deleted</AppLink>,
        where they can be restored. They are kept there {kept}. After that, they are deleted for good.
      </P>
      <P>
        Restoring a game also restores the deleted genres, developers, publishers and platform it had. Nothing can be restored while something else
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
        The server can also back up every account by itself each day, and keep a history of these backups. They
        are listed under Backups, and each one can be downloaded.
        {data && (data.enabled ? ' They are turned on for this server.' : ' They are not turned on for this server yet.')}
      </P>
      <P>
        Whoever runs the server turns them on. The settings <Code>GAMELOG_BACKUP_DAILY</Code>,{' '}
        <Code>GAMELOG_BACKUP_WEEKLY</Code> and <Code>GAMELOG_BACKUP_MONTHLY</Code> set how many daily, weekly and
        monthly backups to keep. The{' '}
        <a
          href={`${SELF_HOSTING_DOCS}#scheduled-backups`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-accent hover:underline"
        >
          server documentation
        </a>{' '}
        has more details.
      </P>
      <P>
        The admin can also back up every account by hand, for example before an update. Those backups are listed
        apart, as Made by the admin.
      </P>
    </>
  )
}

/** Every command of the palette under the place it applies in, in the
 * catalogue's order, with its keys where it has some: folded away, since it
 * is there to look something up rather than to read through. */
function EveryCommand() {
  const commands = (Object.values(COMMANDS) as CommandSpec[]).filter((command) => listingOf(command) !== 'never')
  const places = Object.keys(PLACES) as Place[]

  return (
    <details className="group">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-sm font-medium text-ink-muted transition-colors duration-75 hover:text-ink [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon className="size-4 shrink-0 transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none" />
        Every command in the palette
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
    // Clear of the top of the page when a link leads to it, which also
    // focuses it and points it out (see useGlideToHash).
    <section
      id={id}
      tabIndex={-1}
      className="relative flex scroll-mt-6 flex-col gap-3 outline-none"
    >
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

/** A button's icon in running text, the size of the text around it. */
function InlineIcon({ icon: Icon }: { icon: (props: { className?: string }) => ReactNode }) {
  return <Icon className="inline size-3.5 align-[-2px]" />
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
