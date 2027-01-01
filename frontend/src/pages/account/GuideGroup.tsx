import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { COMMANDS, listingOf, PLACES, placesOf, type CommandSpec, type Place } from '../../commands/catalogue'
import { ChevronRightIcon, CropIcon, SearchIcon, StarIcon } from '../../components/icons'
import { Key, Keys } from '../../components/Key'
import { Section } from '../../components/Section'
import { useScheduledBackups } from '../../queries/useBackup'
import { useDeleted } from '../../queries/useDeleted'
import { useGlideToHash } from '../../hooks/useGlideToHash'

/** The guide's sections, in order, each at its own address (/account/guide#id),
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
export function GuideGroup() {
  useGlideToHash()

  return (
    <Section
      asPage
      title="User guide"
      description="How Gamelog works, and what it can do beyond what each screen shows."
    >
      {/* As wide as there is room for, which the column of groups shares. */}
      <nav aria-label="Contents" className="@container">
        {/* Down the first column, then the second, as a list reads. */}
        <ol className="grid gap-x-8 gap-y-1.5 text-sm @md:grid-flow-col @md:grid-rows-5">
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
      <div className="mt-4 flex flex-col gap-10">
        <GuideSection id="statuses">
          <P>Every game has one of these four statuses:</P>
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
              <B>Played</B>: finished, or abandoned.
            </li>
          </List>
          <P>
            On a wide screen, the Dashboard shows a board with one column for each status. Drag a game to another column
            to change its status. The games in a column are sorted by their logged date, which is usually the day the
            game was finished. The most recent ones come first. Games without a logged date come last. Games with the
            same logged date, or without one, can be dragged into another order.
          </P>
          <P>
            On a smaller screen, the board has a tab for each status. Swipe to move between the tabs. To change a game's
            status there, open the game.
          </P>
          <P>The Dashboard's calendar shows one month at a time. On a phone, swipe it to change the month.</P>
          <P>
            A game that is not out yet has a faded cover with a dashed outline. A wishlist game that is already out has
            a small tag on its cover. The tag is a reminder that the game has not been bought yet.
          </P>
        </GuideSection>

        <GuideSection id="details">
          <P>
            Click a game anywhere to open its panel. The panel shows the details of the game. Every detail can be
            changed there. Some of them need an explanation:
          </P>
          <List>
            <li>
              <B>Score</B>: from 0 to 10, with one decimal. Stats shows the average score.
            </li>
            <li>
              <B>Logged date</B>: usually the day the game was finished. It can be any other day that matters for the
              game. The board, Stats and the <B>Year played</B> filter use this date. The calendar shows release dates,
              and can show logged dates instead. A played game without a logged date does not appear in the charts in
              Stats. For such a game, the field has a <B>Today</B> button, which fills in today's date.
            </li>
            <li>
              <B>Release date</B>: the day the game came out, or will come out. For a game announced without a date,
              pick <B>TBD</B> in the date picker. The Dashboard lists the games that are not out yet under{' '}
              <B>Coming up</B>. Gamelog compares their dates with those of IGDB, an online database of video games. If
              IGDB has a different date for a game, Coming up shows that date (<B>IGDB now says …</B>). Press{' '}
              <B>Apply</B> to save it.
            </li>
            <li>
              <B>Cover</B>: an image file. Upload it, or drop it onto the cover.{' '}
              <B>
                <InlineIcon icon={SearchIcon} /> Search for an image
              </B>{' '}
              shows images to choose from. They come from IGDB and from SteamGridDB, an online collection of game
              covers.{' '}
              <B>
                <InlineIcon icon={CropIcon} /> Set the portrait crop
              </B>{' '}
              opens the image with a frame over it. The covers in the rest of the app show only the part inside the
              frame. Drag the image until the frame holds the right part, or move the frame with the arrow keys. To
              zoom, use the slider or the mouse wheel, or pinch the image. Right-click the cover (touch and hold it on a
              phone) to open it in a new tab or save it. If a game has no image, Gamelog makes a cover with its title.
              That cover has the icon and the colour of the game's main genre, which is the first one picked. If the
              game has a second genre, its colour is at the bottom. Genres without an icon are left out.
            </li>
            <li>
              <B>Notes</B>: anything else worth keeping about the game. Web addresses in the notes become links.
              Right-click a link (touch and hold it on a phone) to open it in a new tab or copy it.
            </li>
          </List>
          <P>
            Genres, developers, publishers and platforms can be picked from a list. A name that is not in the list can
            be typed. That name is marked <B>new</B>. Saving the game creates the new genre, developer, publisher or
            platform.
          </P>
          <P>
            In a game's panel, the list of genres starts with the genres of the game. The ones used most in the library
            come next. <B>Show all</B> shows the rest. To find a genre by its name, press <B>+</B> and type.{' '}
            <Key>Enter</Key> picks the highlighted genre, or removes it if the game already has it. The arrow keys
            highlight another genre.
          </P>
          <P>
            A game can have several genres. The first one picked is the main genre, shown in a stronger blue. On the
            Dashboard, a game shows the icons of all its genres and the name of the main one. To make another genre the
            main one, point at it and click its <InlineIcon icon={StarIcon} /> star. On a phone, the star is always
            visible. Another way is to right-click the genre (touch and hold it on a phone) and pick{' '}
            <B>Make main genre</B>.
          </P>
          <P>
            A game can also have several developers and publishers. The table on the Games page shows the first of each,
            and how many more there are. To change their order in a game's panel, drag one with the mouse to another
            place. On a phone, touch and hold one and pick <B>Move to the front</B>. With the keyboard, <Key>←</Key>{' '}
            <Key>→</Key> select one, and <Key>Shift</Key>+<Key>←</Key> <Key>→</Key> move it.
          </P>
          <P>
            To see every game of a genre, right-click the genre in a game's panel. On a phone, touch and hold it. A menu
            opens, with options to show the games in the same tab or in a new one. <Key>Ctrl</Key>+click shows them in
            the same tab, without opening the menu. Developers, publishers and platforms work the same way.
          </P>
          <P>
            On a phone, tap the cover in a game's panel to see the whole image. Below it are buttons to search for
            another image, upload one or crop the current one. Tap the image to see it full screen, where it can be
            zoomed. Swipe it up or down to go back.
          </P>
          <P>
            When Gamelog is installed as an app, pinching a large cover on the Dashboard or on the Games page also shows
            it full screen. The last section of this guide explains how to install the app.
          </P>
          <P>On a phone, swipe a game's panel to the right to close it.</P>
        </GuideSection>

        <GuideSection id="identify">
          <P>
            The <B>Identify</B> button in a game's panel looks up the title on IGDB. Pressing <Key>Enter</Key> in the
            title field does the same. Identify can fill in the title, the release date, the platform, the developers
            and the publishers.
          </P>
          <P>
            Several games can have the same title, such as an original and its remake. That is why Identify first shows
            the games it found. Pick the right one, then choose which fields to fill in.
          </P>
          <P>
            <B>Apply</B> fills in the panel. Nothing is saved until the game is saved. Saving also links the game to its
            IGDB page. The developers, publishers and platform are linked to IGDB as well. The next time Identify finds
            one of them, it uses the one already in the library.
          </P>
          <P>
            On a phone, a linked game shows <B>Linked to IGDB</B> under its title instead of the Identify button. Tap it
            to open the IGDB page, to identify the game again or to unlink it.
          </P>
          <P>
            The quickest way to add a game is to press <B>New game</B> (<B>+</B> on a phone), type the title and
            press <B>Identify</B>. After that, pick a cover with{' '}
            <B>
              <InlineIcon icon={SearchIcon} /> Search for an image
            </B>{' '}
            and save the game.
          </P>
        </GuideSection>

        <GuideSection id="finding">
          <P>
            <B>Search everything</B> finds games, genres, developers, publishers and platforms. Picking a game opens it.
            Picking a genre opens the Games page with the games of that genre. Developers, publishers and platforms work
            the same way.
          </P>
          <P>
            On a computer, Search everything is the search box in the sidebar. On a phone, press{' '}
            <InlineIcon icon={SearchIcon} /> at the top of the Dashboard, Stats or Account. In the installed app, it
            also opens by pulling down from the top of any page.
          </P>
          <P>
            The Games page shows the whole library in one of three views. The table needs a wide screen, so a phone held
            upright only has the other two.
          </P>
          <List>
            <li>
              <B>Table</B>: a row for each game. Click a column header to sort by that column. Click it again to reverse
              the order. Click a platform, a genre, a developer or a publisher to show only its games. Click it again to
              show every game. Genres are icons: point at one to see its name. A number, such as +2, says how many more
              genres, developers or publishers the game has: point at it to see their names. On a tablet, touch and hold
              the icon or the number instead.
            </li>
            <li>
              <B>Grid</B>: the covers of the games.
            </li>
            <li>
              <B>Sections</B>: the covers in groups. The groups depend on how the games are sorted. For example, games
              sorted by title have a group for each letter.
            </li>
          </List>
          <P>
            The search box on the Games page shows the games whose title matches the text typed, or comes close to it.
            With the <B>Aa</B> button on, the title has to contain exactly that text. Capital letters and accents do not
            matter, whether the button is on or off.
          </P>
          <P>
            <B>Filter</B> shows only some of the games. The filters are the status, the platform, the genre, the
            developer, the publisher, the country of the developer or the publisher, the year of release and the year
            played. Two more filters are the time between the release and the day a game was played, and a missing
            field, such as the cover. When several genres are picked, <B>Has any</B> appears beside the search box in the
            list of genres: the games shown have at least one of those genres. Click it to change it to <B>Has all</B>,
            which shows only the games with every one of them. <B>Sort</B> changes the order of the covers.
          </P>
          <P>
            On a phone, these controls are three buttons at the top of the page. They open the search box, the filters,
            and a menu with the view, the size of the covers and their order.
          </P>
          <P>
            <B>Download as CSV</B>, at the top of the Games page, saves a file with the games shown there. Any
            spreadsheet program can open it. On a phone, the option is in the same menu as the view and the sort
            order. <AppLink to="/account/preferences">Account → Preferences</AppLink> sets the view and the sort order
            the page opens with. A different view can be set there for phones.
          </P>
        </GuideSection>

        <GuideSection id="stats">
          <P>
            Stats has two views: <B>Over time</B>, with charts, and <B>Genre map</B>. On a phone, tap the title at the
            top of the page to change the view.
          </P>
          <P>
            The charts and the map only count played games. In the charts, each game counts in the month of its logged
            date. Played games without a logged date do not appear in either view. If there are any, a warning sign
            appears next to the number of played games in <B>Over time</B>. Click the sign to see those games.
          </P>
          <P>
            Pick a year to see the whole page for that year. In the chart of all years, click a year to see its months.
          </P>
          <P>
            The <B>Breakdown</B> has a row for each platform, with its number of games. Other tabs do the same for
            genres, developers and publishers. On a phone, swipe to move between the tabs.
          </P>
          <P>
            Two more charts are <B>Scores</B> and <B>Played after release</B>. The first shows how many games have each
            score. The second shows how long after their release the games were played.
          </P>
          <P>
            Point at a number, a bar or a row to preview its games. On a phone, touch and hold it instead. Click a row
            of the breakdown to highlight its games in the chart at the top. Clicking a bar in <B>Scores</B> or a row
            in <B>Played after release</B> does the same. Click again to remove the highlight. The arrow at the end of a
            row opens its games on the Games page.
          </P>
          <P>
            The <B>Genre map</B> has an island for each genre. The more games have it as their main genre, the larger
            the island. Genres that have games in common are close to each other. Drag the map to move it. To zoom, use
            the mouse wheel, or pinch the map on a phone. Zoom in to see the covers of the games.
          </P>
          <P>
            Click an island to open it. It shows all the games of the genre, with lines to their other genres. To close
            the island, press <Key>Esc</Key> or click outside it. On a phone, tap a game once to see its title and its
            genres, and again to open it.
          </P>
          <P>
            Right-click an island (touch and hold it on a phone) to see how many games the genre has and to open them
            on the Games page.
          </P>
        </GuideSection>

        <GuideSection id="records">
          <P>
            Genres, developers, publishers and platforms have a page each. On a phone, tap the title at the top of the
            Games page to go to them.
          </P>
          <P>
            In this guide, a genre, a developer, a publisher or a platform is called an item. Every item shows how many
            games have it. Click the number to see those games.
          </P>
          <P>
            A genre can have an icon with a colour, or an emoji. A platform can have a colour. A developer or a
            publisher can have a country. Stats can group developers and publishers by country.
          </P>
          <P>
            An item that a game still uses cannot be deleted. Its delete button is disabled, and the button's tooltip
            says how many games use it. On a phone, the <B>⋯</B> button of a row shows its actions.
          </P>
        </GuideSection>

        <GuideSection id="deleted">
          <DeletedText />
        </GuideSection>

        <GuideSection id="backups">
          <P>
            <AppLink to="/account/backups">Account → Backups</AppLink> downloads the whole account as one .zip file. The
            file has every game, genre, developer, publisher and platform. It also has the profile, the preferences, the
            covers and the profile picture. Deleted games and items are not included.
          </P>
          <P>
            A backup is restored on the same page. The library, the profile and the preferences in the file replace
            those of the account. Some things stay as they are: the password, the recovery codes (for when the password
            is lost), the API tokens (keys that let other programs use the account) and everything in Deleted.
          </P>
          <P>
            Restore a backup to move to another server, or to recover from a lost one. Restoring does not merge two
            libraries.
          </P>
          <P>
            Gamelog saves a copy of the account before every restore. The copy is listed under Restore, as{' '}
            <B>Before the last restore</B>. Restore that copy to undo the restore.
          </P>
          <ScheduledBackupsText />
          <P>
            A backup does not help when the password is lost. For that, there are recovery codes.{' '}
            <AppLink to="/account/security">Account → Security</AppLink> generates ten codes, and each code works once.
            To use a code, press <B>Use a recovery code</B> on the sign-in page. The page asks for the username, the
            code and a new password. Without a code, only the admin can set a new password.
          </P>
        </GuideSection>

        <GuideSection id="shortcuts">
          <P>
            On a computer, <Keys of={COMMANDS.palette} /> (<Key>⌘</Key> on a Mac) opens the command palette, a list of
            what can be done. It first shows the most common commands for the current screen. Type to search every
            command, for example to change the theme, to sign out, or to sort and filter the page. Press{' '}
            <Key>Enter</Key> to run the selected command. While a game's panel is open, the palette hides the commands
            of the page behind it.
          </P>
          <EveryCommand />
          <P>Some commands have a shortcut next to their name. These other keys are useful too:</P>
          <List>
            <li>
              <Keys of={COMMANDS.goGames} prefix /> shows a key next to each section in the sidebar. Press that key to
              go to the section. For example, <Keys of={COMMANDS.goGames} /> goes to Games and{' '}
              <Keys of={COMMANDS.goStats} /> goes to Stats. The keys never change, so they soon become a habit. Press
              any other key to hide them.
            </li>
            <li>
              The arrow keys select a game on the Games page. They also select an item on the Genres, Developers,
              Publishers and Platforms pages. <Key>Enter</Key> opens the selected game, or shows the games of the
              selected item. <Key>Home</Key> and <Key>End</Key> select the first and the last one. <Key>Esc</Key> clears
              the selection. In the page's search box, <Key>↓</Key> selects the first result.
            </li>
            <li>
              On the Genres, Developers, Publishers and Platforms pages, <Key>←</Key> <Key>→</Key> move between the
              selected item and its edit and delete buttons.
            </li>
            <li>
              <Key>Esc</Key> closes the game panel, a menu or a list of options.
            </li>
            <li>
              <Keys of={COMMANDS.saveGame} /> (<Key>⌘</Key> <Key>Enter</Key> on a Mac) saves the open game from any
              field. A new game is created the same way. <Key>Enter</Key> alone never saves a game.
            </li>
            <li>
              In the search results, <Key>↑</Key> <Key>↓</Key> move through the list. <Key>Enter</Key> opens the
              selected result. In menus and lists of options, the arrow keys move between the options.
            </li>
            <li>
              In a date field, type the numbers in one go. The cursor moves to the next part by itself. <Key>←</Key>{' '}
              <Key>→</Key> move between the day, the month and the year. <Key>Backspace</Key> in an empty part goes back
              to the previous one.
            </li>
          </List>
          <P>
            The tooltip of a button shows its shortcut, if it has one. Some shortcuts are a single key:{' '}
            <Keys of={COMMANDS.newGame} /> (new game), <Keys of={COMMANDS.search} /> (the search box in the sidebar),{' '}
            <Keys of={COMMANDS.searchGames} /> (the search box of the page) and <Keys of={COMMANDS.goGames} prefix />{' '}
            (go to a section). The single keys can be turned off in{' '}
            <AppLink to="/account/preferences">Account → Preferences</AppLink>. The other shortcuts keep working.
          </P>
          <P>
            For anyone used to Vim, a text editor, <AppLink to="/account/preferences">Account → Preferences</AppLink>{' '}
            can also turn on Vim-like keys. They need the single-key shortcuts to be on. These are the keys:
          </P>
          <List>
            <li>
              <Key>H</Key> <Key>J</Key> <Key>K</Key> <Key>L</Key> work as <Key>←</Key> <Key>↓</Key> <Key>↑</Key>{' '}
              <Key>→</Key>, except in text fields.
            </li>
            <li>
              <Key>Ctrl</Key> <Key>J</Key> and <Key>Ctrl</Key> <Key>K</Key> move down and up a list while typing in its
              search box. This also works in the command palette: there, <Key>Ctrl</Key> <Key>K</Key> moves up instead
              of closing it. Press <Key>Esc</Key> to close the palette.
            </li>
            <li>
              <Key>Ctrl</Key> <Key>D</Key> and <Key>Ctrl</Key> <Key>U</Key> go down and up half a screen.
            </li>
            <li>
              <Key>Ctrl</Key> <Key>O</Key> and <Key>Ctrl</Key> <Key>I</Key> go back and forward, like the browser's
              arrows.
            </li>
            <li>
              <Key>0</Key> (or <Key>_</Key>) and <Key>$</Key> go to the first and the last game of a row of covers. In
              the table, they scroll all the way to the left and to the right.
            </li>
            <li>
              <Keys of={COMMANDS.undo} /> undoes a deletion while the notice about it is on the screen.
            </li>
          </List>
          <P>
            Right-click a game anywhere to open its menu. From the menu, open the game as a full page or in a new tab,
            copy its title or its link, save its cover, or delete the game. Right-click a link to open it in a new tab
            or copy it. On a phone, touch and hold the game or the link instead. A game already fills the screen there,
            so its menu does not offer the full page.
          </P>
          <P>
            To pick from a dropdown in one movement, hold the mouse button down on it, move to the option and release.
          </P>
          <P>On a phone, touch and hold a button to see its tooltip.</P>
          <P>
            After a deletion, a notice appears for a few seconds. To close the notice sooner, right-click it. On a
            phone, swipe it to the side.
          </P>
        </GuideSection>

        <GuideSection id="app">
          <P>
            Gamelog can be installed as an app. On a phone, use the browser's <B>Add to Home Screen</B> option. Some
            browsers call it <B>Install app</B>. Touch and hold the app's icon to create a game, open the search or see
            the games being played.
          </P>
          <P>
            Gamelog also opens when the server cannot be reached. This works in the installed app and in the browser.
            The library is then shown as it was the last time the server answered. Nothing can be changed until the
            server answers again.
          </P>
          <P>
            While the app is offline, a strip at the top says so. The app checks every few seconds whether the server
            answers. Press the strip to check at once.
          </P>
          <P>
            To work without the server, each device keeps a copy of the library. The copy is first made after signing
            in, and is kept up to date while the server answers. Signing out deletes it.
          </P>
        </GuideSection>
      </div>
    </Section>
  )
}

/** How long deleted things are kept, as this server keeps them. */
function DeletedText() {
  const { data } = useDeleted()
  const days = data?.keep_days
  const kept =
    days === undefined
      ? "How long they are kept depends on the server's settings."
      : days === 0
        ? 'They are kept there until they are deleted by hand.'
        : `They are deleted for good after ${days === 1 ? 'a day' : `${days} days`}.`

  return (
    <>
      <P>
        A deletion can be undone. A notice with an <B>Undo</B> button appears for a few seconds. After that, deleted
        games and items can be restored in <AppLink to="/account/deleted">Account → Deleted</AppLink>. {kept}
      </P>
      <P>
        Restoring a game also restores its genres, developers, publishers and platform, if they were deleted too. A game
        cannot be restored while another game has the same title. The same goes for an item and its name.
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
        The server can also back up every account once a day. The backups of this account are listed under{' '}
        <B>Scheduled</B>, where each one can be downloaded.
        {data &&
          (data.enabled ? ' Scheduled backups are on for this server.' : ' Scheduled backups are off for this server.')}
      </P>
      <P>
        The person who runs the server turns them on and off, with the settings <Code>GAMELOG_BACKUP_DAILY</Code>,{' '}
        <Code>GAMELOG_BACKUP_WEEKLY</Code> and <Code>GAMELOG_BACKUP_MONTHLY</Code>. These settings also say how many
        daily, weekly and monthly backups to keep. The{' '}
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
        The person who runs the server (the admin) can also back up every account by hand, for example before an
        update. The backups of this account made that way are listed under <B>Made by the admin</B>.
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
            <h4 className="text-[13px] font-medium text-ink">{PLACES[place].title}</h4>
            <ul className="flex flex-col">
              {commands
                .filter((command) => placesOf(command).includes(place))
                .map((command) => (
                  <li
                    key={command.id}
                    className="flex items-baseline justify-between gap-3 border-b border-line py-1.5 text-sm text-ink-muted last:border-b-0"
                  >
                    <span>
                      {typeof command.label === 'string' ? (command.guideLabel ?? command.label) : command.guideLabel}
                    </span>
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
    <section id={id} tabIndex={-1} className="relative flex scroll-mt-6 flex-col gap-3 outline-none">
      <h3 className="text-[15px] font-semibold tracking-tight text-ink">{title}</h3>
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
