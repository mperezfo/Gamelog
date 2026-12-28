import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { COMMANDS } from '../../commands/catalogue'
import { SearchIcon } from '../../components/icons'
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
        <Keys of={COMMANDS.newGame} /> adds a game. On the Genres, Developers, Publishers and Platforms pages, it
        adds a new one.
      </>
    ),
    shortcut: true,
  },
  {
    on: 'pointer',
    text: (
      <>
        <Keys of={COMMANDS.search} /> jumps to the search box in the sidebar, from any page.{' '}
        <Keys of={COMMANDS.searchGames} /> jumps to the page's own search.
      </>
    ),
    shortcut: true,
  },
  {
    on: 'pointer',
    text: (
      <>
        <Keys of={COMMANDS.goGames} prefix /> shows a key next to each section in the sidebar. Press that key to
        open the section.
      </>
    ),
    more: 'shortcuts',
    shortcut: true,
  },
  {
    on: 'pointer',
    text: (
      <>
        <Keys of={COMMANDS.palette} /> opens the command palette. It lists the page's commands and their
        shortcuts.
      </>
    ),
    more: 'shortcuts',
  },
  {
    on: 'pointer',
    text: (
      <>
        The arrow keys move through the games on the Games page, and through the lists of genres, developers,
        publishers and platforms. <Key>Enter</Key> opens the selected one.
      </>
    ),
    more: 'shortcuts',
  },
  {
    on: 'pointer',
    text: (
      <>
        With Vim-like keys on in Account → Preferences, <Key>H</Key> <Key>J</Key> <Key>K</Key> <Key>L</Key> work as
        the arrow keys.
      </>
    ),
    more: 'shortcuts',
    shortcut: true,
  },
  {
    on: 'pointer',
    text: (
      <>
        <Key>Esc</Key> closes the game panel, a menu or a popover.
      </>
    ),
  },
  {
    on: 'pointer',
    text: (
      <>
        <Keys of={COMMANDS.saveGame} /> saves the open game, or creates it, from any field.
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
        In a game's panel, <Key>Ctrl</Key>+click a genre, a developer, a publisher or the platform to see its
        games. Right-click it to open them in a new tab.
      </>
    ),
    more: 'details',
  },
  { on: 'pointer', text: 'In a date field, the numbers can be typed in one go (the field moves to the next part by itself).', more: 'shortcuts' },
  { on: 'pointer', text: 'On the board, drag a game to another column to change its status.', more: 'statuses' },
  { on: 'pointer', text: 'On Stats, point at a count, a bar or a row to preview its games.' },
  { on: 'pointer', text: 'A collapsed sidebar expands while the pointer is over it.' },
  { on: 'pointer', text: 'Drop an image file onto the cover to use it as the cover.' },
  { on: 'pointer', text: 'While cropping a cover or a profile picture, the mouse wheel zooms and the arrow keys move the crop.' },
  { on: 'pointer', text: 'Right-click the notice after a delete to dismiss it.' },

  { on: 'touch', text: 'Touch and hold a game anywhere to open its menu.' },
  {
    on: 'touch',
    text: "In a game's panel, touch and hold a genre, a developer, a publisher or the platform to show its games.",
  },
  { on: 'touch', text: 'Touch and hold anything with a tooltip to see the tooltip.' },
  { on: 'touch', text: "Swipe a game's panel to the right to close it." },
  { on: 'touch', text: 'While cropping a cover or a profile picture, pinch to zoom.' },
  { on: 'touch', text: 'On the Dashboard, swipe the board to move between the status tabs.' },
  { on: 'touch', text: 'On Stats, swipe the breakdown to move between its tabs.' },
  { on: 'touch', text: 'Swipe the calendar to go to the next or the previous month.' },
  { on: 'touch', text: 'On Stats, touch and hold a bar or a row to preview its games.' },
  {
    on: 'touch',
    text: "On the Genres, Developers, Publishers and Platforms pages, a row's ⋯ shows its actions.",
  },
  { on: 'touch', text: 'Tap a calendar day with several games to list them.' },
  { on: 'touch', text: 'Swipe the notice after a delete to the side to dismiss it.' },

  { on: 'both', text: "Identify fills in a game's details from IGDB.", more: 'identify', needs: 'identify' },
  {
    on: 'both',
    text: (
      <>
        <SearchIcon className="inline size-3.5 align-[-2px]" /> Search for an image finds a cover online. The cover
        can then be moved and zoomed.
      </>
    ),
    needs: 'images',
  },
  { on: 'both', text: 'A played game needs a logged date to appear in the Stats charts.', more: 'details' },
  { on: 'both', text: 'Anything deleted can be restored from Account → Deleted for a while.', more: 'deleted' },
  { on: 'both', text: 'Generate recovery codes in Account → Security, in case the password is lost.' },
  { on: 'both', text: 'Without a connection, the app still opens in read-only mode.', more: 'app' },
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
    <Section title="Tips">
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
