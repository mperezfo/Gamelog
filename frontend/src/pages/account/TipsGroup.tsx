import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { COMMANDS } from '../../commands/catalogue'
import { Key, Keys } from '../../components/Key'
import { Section } from '../../components/Section'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { usePhone } from '../../hooks/usePhone'
import { useShortcutsOn } from '../../hooks/useShortcutsOn'
import { isInstalled } from '../../lib/display'
import type { GuideSectionId } from './GuideGroup'

/** Where a tip works: with a mouse, on any touch screen, on one narrow enough
 * for the Dashboard's board to be in tabs, on a phone held upright, or in the
 * app installed on that phone. */
type Device = 'computer' | 'touch' | 'tabs' | 'phone' | 'app'

interface Tip {
  /** Left out for a tip that works everywhere. */
  on?: Device
  text: ReactNode
  /** The guide's section that says more, when one line is not enough. */
  more?: GuideSectionId
  /** About a single-key shortcut: left out while they are turned off. */
  shortcut?: boolean
}

/**
 * What is hard to find without being told: menus behind a right-click or a
 * hold, gestures, keys. In groups, by where in the app each one is used.
 *
 * Kept short, at about ten tips on each device: what the screen already
 * shows, or needs explaining, is for the guide (see docs/development.md).
 */
const GROUPS: { title: string; tips: Tip[] }[] = [
  {
    title: 'Games',
    tips: [
      {
        on: 'computer',
        text: 'Right-click a game anywhere to open its menu. Right-click a link to open it in a new tab or copy it.',
      },
      {
        on: 'computer',
        text: (
          <>
            In a game's panel, <Key>Ctrl</Key>+click a genre, a developer, a publisher or the platform to see its games.
          </>
        ),
        more: 'details',
      },
      { on: 'computer', text: "In a game's panel, drop an image file onto the cover to use it as the cover." },
      {
        on: 'computer',
        text: 'In a date field, type the numbers in one go. The cursor moves to the next part by itself.',
      },
      { on: 'touch', text: 'Touch and hold a game anywhere to open its menu.' },
      {
        on: 'touch',
        text: "In a game's panel, touch and hold a genre, a developer, a publisher or the platform to see its games.",
        more: 'details',
      },
      { on: 'touch', text: "Swipe a game's panel to the right to close it." },
      {
        on: 'phone',
        // The lists only take it where a pinch does not zoom the page.
        text: isInstalled()
          ? 'Pinch a large cover to see it on the full screen. Swipe it up or down to go back.'
          : "Pinch the cover in a game's panel to see it on the full screen. Swipe it up or down to go back.",
      },
      {
        text: (
          <>
            A deleted game can be restored for a while, in <span className="whitespace-nowrap">Account → Deleted</span>.
          </>
        ),
        more: 'deleted',
      },
    ],
  },
  {
    title: 'Dashboard',
    tips: [
      { on: 'tabs', text: 'Swipe the board to move between the status tabs.' },
      { on: 'touch', text: 'Swipe the calendar to change the month.' },
    ],
  },
  {
    title: 'Stats',
    tips: [
      { on: 'touch', text: 'Touch and hold a number, a bar or a row to preview its games.' },
      { on: 'touch', text: 'Swipe the breakdown to move between its tabs.' },
    ],
  },
  {
    title: 'Keyboard',
    tips: [
      {
        on: 'computer',
        text: (
          <>
            <Keys of={COMMANDS.palette} /> opens the command palette, a list of what can be done on the page.
          </>
        ),
        more: 'shortcuts',
      },
      {
        on: 'computer',
        text: (
          <>
            <Keys of={COMMANDS.newGame} /> creates a game. On the Genres page, it creates a genre. The Developers,
            Publishers and Platforms pages work the same way.
          </>
        ),
        shortcut: true,
      },
      {
        on: 'computer',
        text: (
          <>
            <Keys of={COMMANDS.search} /> goes to the search box in the sidebar, from any page.{' '}
            <Keys of={COMMANDS.searchGames} /> goes to the search box of the page.
          </>
        ),
        shortcut: true,
      },
      {
        on: 'computer',
        text: (
          <>
            <Keys of={COMMANDS.goGames} prefix /> shows a key next to each section in the sidebar. Press that key to go
            to the section.
          </>
        ),
        shortcut: true,
      },
      {
        on: 'computer',
        text: (
          <>
            The arrow keys select a game on the Games page, or an item on the Genres, Developers, Publishers and
            Platforms pages. <Key>Enter</Key> opens the game, or shows the games of the item.
          </>
        ),
        more: 'shortcuts',
      },
      {
        on: 'computer',
        text: (
          <>
            <Keys of={COMMANDS.saveGame} /> saves the open game from any field. A new game is created the same way.
          </>
        ),
      },
    ],
  },
  {
    title: 'Anywhere',
    tips: [
      { on: 'app', text: 'Pull down from the top of any page to search everything.', more: 'finding' },
      { on: 'touch', text: 'Touch and hold a button to see its tooltip.' },
    ],
  },
]

/** The tips that work on this device, in their groups, then the way to the
 * whole guide. Those about single-key shortcuts only while they are on. */
export function TipsGroup() {
  const touch = useMediaQuery('(pointer: coarse)')
  // As the Dashboard tells it.
  const board = useMediaQuery('(min-width: 1024px)')
  const phone = usePhone() && touch
  const shortcutsOn = useShortcutsOn()
  const works: Record<Device, boolean> = {
    computer: !touch,
    touch,
    tabs: touch && !board,
    phone,
    app: phone && isInstalled(),
  }
  const groups = GROUPS.map(({ title, tips }) => ({
    title,
    tips: tips.filter((tip) => (!tip.on || works[tip.on]) && (shortcutsOn || !tip.shortcut)),
  })).filter(({ tips }) => tips.length > 0)

  return (
    <Section asPage title="Tips">
      <div className="flex max-w-[560px] flex-col gap-6">
        {groups.map(({ title, tips }) => (
          <section key={title} className="flex flex-col gap-2">
            <h3 className="text-sm font-medium text-ink">{title}</h3>
            <ul className="flex list-disc flex-col gap-2 pl-5 text-sm leading-relaxed text-ink-muted marker:text-ink-faint">
              {tips.map((tip, index) => (
                <li key={index}>
                  {tip.text}
                  {tip.more && (
                    <>
                      {' '}
                      <Link
                        to={`/account/guide#${tip.more}`}
                        className="text-[13px] whitespace-nowrap text-accent hover:underline"
                      >
                        More
                      </Link>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <p className="text-[13px] text-ink-muted">
        Everything else is in the{' '}
        <Link to="/account/guide" className="text-accent hover:underline">
          user guide
        </Link>
        .
      </p>
    </Section>
  )
}
