import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { COMMANDS } from '../../commands/catalogue'
import { CropIcon, SearchIcon } from '../../components/icons'
import { Key, Keys } from '../../components/Key'
import { Section } from '../../components/Section'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { useShortcutsOn } from '../../hooks/useShortcutsOn'
import { useMetadataCapabilities } from '../../queries/useMetadata'
import type { GuideSectionId } from '../Guide'

interface Tip {
  /** Which devices it holds on: one with a mouse, one with a touch screen
   * (told apart as the board's drag and drop tells them), or both. */
  on: 'pointer' | 'touch' | 'both'
  text: ReactNode
  /** The guide's section that says more, when one line is not enough. */
  more?: GuideSectionId
  /** About a single-key shortcut: left out while they are turned off. */
  shortcut?: boolean
  /** About IGDB's Identify or the image search: left out while this server
   * has no credentials for it. */
  needs?: 'identify' | 'images'
}

/**
 * What is tucked away on purpose: menus behind a right-click or a hold,
 * single keys, previews on hover. One line each, for whoever goes looking;
 * nothing of it pops up anywhere else.
 *
 * Kept current with the app: a new shortcut, gesture or hidden behaviour
 * comes with its tip, and a tip goes with what it describes (see
 * docs/development.md).
 */
const TIPS: Tip[] = [
  {
    on: 'pointer',
    text: (
      <>
        <Keys of={COMMANDS.newGame} /> creates a game. On the Genres page, it creates a genre. The Developers,
        Publishers and Platforms pages work the same way.
      </>
    ),
    shortcut: true,
  },
  {
    on: 'pointer',
    text: (
      <>
        <Keys of={COMMANDS.search} /> goes to the search box in the sidebar, from any page.{' '}
        <Keys of={COMMANDS.searchGames} /> goes to the search box of the page.
      </>
    ),
    shortcut: true,
  },
  {
    on: 'pointer',
    text: (
      <>
        <Keys of={COMMANDS.goGames} prefix /> shows a key next to each section in the sidebar. Press that key to go to
        the section.
      </>
    ),
    more: 'shortcuts',
    shortcut: true,
  },
  {
    on: 'pointer',
    text: (
      <>
        <Keys of={COMMANDS.palette} /> opens the command palette, a list of what can be done on the page.
      </>
    ),
    more: 'shortcuts',
  },
  {
    on: 'pointer',
    text: (
      <>
        The arrow keys select a game on the Games page, or an item on the Genres, Developers, Publishers and Platforms
        pages. <Key>Enter</Key> opens the game, or shows the games of the item.
      </>
    ),
    more: 'shortcuts',
  },
  {
    on: 'pointer',
    text: (
      <>
        Account → Preferences can turn on keys like those of Vim, a text editor. <Key>H</Key> <Key>J</Key> <Key>K</Key>{' '}
        <Key>L</Key> then work as the arrow keys.
      </>
    ),
    more: 'shortcuts',
    shortcut: true,
  },
  {
    on: 'pointer',
    text: (
      <>
        <Key>Esc</Key> closes the game panel, a menu or a list of options.
      </>
    ),
  },
  {
    on: 'pointer',
    text: (
      <>
        <Keys of={COMMANDS.saveGame} /> saves the open game from any field. A new game is created the same way.
      </>
    ),
  },
  {
    on: 'pointer',
    text: 'Right-click a game anywhere to open its menu. Right-click a link to open it in a new tab or copy it.',
  },
  {
    on: 'pointer',
    text: (
      <>
        In a game's panel, <Key>Ctrl</Key>+click a genre, a developer, a publisher or the platform to see its games.
        Right-click the name for a menu that can open those games in a new tab.
      </>
    ),
    more: 'details',
  },
  {
    on: 'pointer',
    text: 'In a date field, type the numbers in one go. The cursor moves to the next part by itself.',
    more: 'shortcuts',
  },
  { on: 'pointer', text: 'On the board, drag a game to another column to change its status.', more: 'statuses' },
  { on: 'pointer', text: 'On Stats, point at a number, a bar or a row to preview its games.' },
  {
    on: 'pointer',
    text: 'To pick from a dropdown in one movement, hold the mouse button down on it, move to the option and release.',
  },
  { on: 'pointer', text: 'A collapsed sidebar opens while the pointer is over it.' },
  { on: 'pointer', text: 'Drop an image file onto the cover to use it as the cover.' },
  {
    on: 'pointer',
    text: 'While cropping a cover or a profile picture, zoom with the mouse wheel. Move the crop with the arrow keys.',
  },
  { on: 'pointer', text: 'A notice appears after a deletion. Right-click the notice to close it.' },

  { on: 'touch', text: 'In the app installed on a phone, pull down from the top of any page to search everything.', more: 'finding' },
  { on: 'touch', text: 'Touch and hold a game anywhere to open its menu.' },
  {
    on: 'touch',
    text: "In a game's panel, touch and hold a genre, a developer, a publisher or the platform to see its games.",
  },
  { on: 'touch', text: 'Touch and hold a button to see its tooltip.' },
  { on: 'touch', text: "Swipe a game's panel to the right to close it." },
  {
    on: 'touch',
    text: "On a phone, pinch the cover in a game's panel to see it on the full screen. Swipe it up or down to go back.",
    more: 'details',
  },
  { on: 'touch', text: 'While cropping a cover or a profile picture, pinch to zoom.' },
  { on: 'touch', text: 'On the Dashboard, swipe the board to move between the status tabs.' },
  { on: 'touch', text: 'On Stats, swipe the breakdown to move between its tabs.' },
  { on: 'touch', text: 'On the Dashboard, swipe the calendar to change the month.' },
  { on: 'touch', text: 'On Stats, touch and hold a number, a bar or a row to preview its games.' },
  {
    on: 'touch',
    text: 'On the Genres, Developers, Publishers and Platforms pages, the ⋯ button of a row shows its actions.',
  },
  { on: 'touch', text: 'On the calendar, tap a day with several games to see all of them.' },
  { on: 'touch', text: 'A notice appears after a deletion. Swipe the notice to the side to close it.' },

  { on: 'both', text: "Identify fills in a game's details from IGDB.", more: 'identify', needs: 'identify' },
  {
    on: 'both',
    text: (
      <>
        To find a cover online, press <SearchIcon className="inline size-3.5 align-[-2px]" /> Search for an image. To
        choose the part of it shown in the grid, press <CropIcon className="inline size-3.5 align-[-2px]" />.
      </>
    ),
    needs: 'images',
  },
  { on: 'both', text: 'A played game needs a logged date to appear in the Stats charts.', more: 'details' },
  {
    on: 'both',
    text: 'A deleted game, genre, developer, publisher or platform can be restored for a while, in Account → Deleted.',
    more: 'deleted',
  },
  {
    on: 'both',
    text: 'Generate recovery codes in Account → Security. They give access to the account if the password is lost.',
  },
  {
    on: 'both',
    text: 'Without a connection, the app still opens in read-only mode. Press the strip at the top to try to connect again.',
    more: 'app',
  },
]

/** The tips for this device and those for every device, then the way to
 * the whole guide. Those about single-key shortcuts only while they are on,
 * and those about IGDB or the image search only where the server has them. */
export function TipsGroup() {
  const touch = useMediaQuery('(pointer: coarse)')
  const shortcutsOn = useShortcutsOn()
  const capabilities = useMetadataCapabilities().data
  const available = { identify: !!capabilities?.identify, images: !!capabilities?.image_sources.length }
  const shown = TIPS.filter(
    (tip) =>
      (tip.on === 'both' || tip.on === (touch ? 'touch' : 'pointer')) &&
      (shortcutsOn || !tip.shortcut) &&
      (!tip.needs || available[tip.needs]),
  )

  return (
    <Section asPage title="Tips">
      <ul className="flex max-w-[560px] list-disc flex-col gap-2 pl-5 text-sm leading-relaxed text-ink-muted marker:text-ink-faint">
        {shown.map((tip, index) => (
          <li key={index}>
            {tip.text}
            {tip.more && (
              <>
                {' '}
                <Link to={`/guide#${tip.more}`} className="text-[13px] whitespace-nowrap text-accent hover:underline">
                  More
                </Link>
              </>
            )}
          </li>
        ))}
      </ul>
      <p className="text-[13px] text-ink-muted">
        Everything else is in the{' '}
        <Link to="/guide" className="text-accent hover:underline">
          user guide
        </Link>
        .
      </p>
    </Section>
  )
}
