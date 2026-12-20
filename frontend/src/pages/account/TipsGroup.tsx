import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { COMMANDS } from '../../commands/catalogue'
import { Key, Keys } from '../../components/Key'
import { Section } from '../../components/Section'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { useShortcutsOn } from '../../hooks/useShortcutsOn'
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
        <Keys of={COMMANDS.newGame} /> adds a game, or a new entry on the pages of genres, developers, publishers
        and platforms.
      </>
    ),
    shortcut: true,
  },
  {
    on: 'pointer',
    text: (
      <>
        <Keys of={COMMANDS.search} /> goes to the global search box from anywhere,{' '}
        <Keys of={COMMANDS.searchGames} /> to the page's own search.
      </>
    ),
    shortcut: true,
  },
  {
    on: 'pointer',
    text: (
      <>
        <Keys of={COMMANDS.goGames} prefix /> marks each section of the sidebar with a key that goes to it.
      </>
    ),
    more: 'shortcuts',
    shortcut: true,
  },
  {
    on: 'pointer',
    text: (
      <>
        <Keys of={COMMANDS.palette} /> lists what can be done on the page, with the keys for each.
      </>
    ),
    more: 'shortcuts',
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
    text: 'A right-click on a game anywhere opens its menu; on a link, a menu to open it in a new tab or copy it.',
  },
  { on: 'pointer', text: 'In a date field, the numbers can be typed straight through.', more: 'shortcuts' },
  { on: 'pointer', text: 'On the board, a game dragged to another column changes status.', more: 'statuses' },
  { on: 'pointer', text: 'On Stats, pointing at a count or a bar previews its games.' },
  { on: 'pointer', text: 'A collapsed sidebar opens while pointed at.' },
  { on: 'pointer', text: 'An image file dropped onto the cover becomes the cover.' },
  { on: 'pointer', text: 'A right-click puts away the notice a delete leaves.' },

  { on: 'touch', text: 'Holding a game anywhere opens its menu.' },
  { on: 'touch', text: 'Holding anything with a tooltip shows it.' },
  { on: 'touch', text: 'A swipe moves between the Library tabs.' },
  { on: 'touch', text: 'On Stats, holding a bar or a row previews its games.' },
  {
    on: 'touch',
    text: 'The ⋯ of a row on the pages of genres, developers, publishers and platforms brings out its actions.',
  },
  { on: 'touch', text: 'A calendar day with several games lists them on a tap.' },
  { on: 'touch', text: 'A swipe to the side puts away the notice a delete leaves.' },

  { on: 'both', text: "Identify fills in a game's details from IGDB.", more: 'identify' },
  { on: 'both', text: 'Search image finds a cover on IGDB and SteamGridDB, then it can be moved and zoomed.' },
  { on: 'both', text: 'A played game needs a logged date to count in Stats.', more: 'details' },
  { on: 'both', text: 'Anything deleted can be restored from Account → Deleted for a while.', more: 'deleted' },
  { on: 'both', text: 'Without a connection, the app still opens, read-only.', more: 'app' },
]

/** The tips for this device and those for every device, then the way to
 * the whole guide. Those about single-key shortcuts only while they are on. */
export function TipsGroup() {
  const touch = useMediaQuery('(pointer: coarse)')
  const shortcutsOn = useShortcutsOn()
  const shown = TIPS.filter(
    (tip) => (tip.on === 'both' || tip.on === (touch ? 'touch' : 'pointer')) && (shortcutsOn || !tip.shortcut),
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
