/**
 * What the app writes to the browser's console, for whoever opens it: a
 * welcome when the app starts, and then what it does.
 *
 * Its colours are the app's own inks, warmed a touch, in three steps: the
 * logo, the strongest; the name and the labels beside it; and the quietest,
 * for what is only said in passing. Each comes in a light and a dark
 * version through CSS's light-dark(), which the console resolves in its
 * own page, so that they follow the developer tools' theme rather than the
 * app's or the system's. A browser that does not know light-dark() drops
 * the colour, and the console's own text colour stands in.
 */

import { COMMANDS } from '../commands/catalogue'
import { keyText } from '../commands/keys'

const STRONG = 'light-dark(#37352f, #d6d4cf)'
const MUTED = 'light-dark(#56534d, #b2b0ab)'
const FAINT = 'light-dark(#8c8984, #83817c)'

const TAG = `color: ${MUTED}; font-weight: 600`

/** Writes one line, after the app's name as a tag. */
export function info(message: string) {
  console.log(`%cGamelog%c ${message}`, TAG, '')
}

/** Writes a line about something that went wrong but is handled, as a
 * warning. `details`, such as an Error, follow it, to be unfolded. */
export function warn(message: string, ...details: unknown[]) {
  console.warn(`%cGamelog%c ${message}`, TAG, '', ...details)
}

/** Writes a line about something that failed, as an error. `details`,
 * such as an Error, follow it, to be unfolded. */
export function error(message: string, ...details: unknown[]) {
  console.error(`%cGamelog%c ${message}`, TAG, '', ...details)
}

/** The address of a page of this deployment, written out in full so that
 * the console makes a link of it. */
function address(path: string) {
  return `${window.location.origin}${path}`
}

/** The logo (see components/Logo.tsx) in half blocks. A character is about
 * 0.6 times as wide as a line is tall, so a square logo takes fewer columns
 * than it takes half lines. */
const LOGO = [
  '████████████████',
  '████████████████',
  '████▀▀▀▀▀██████▀',
  '████    █████▀  ',
  '████    ███▀    ',
  '████    █▀  ████',
  '████        ████',
  '████▄▄▄▄▄▄▄▄████',
  '████████████████',
  '████████████████',
]

/** One piece of a line, in its own style. */
type Part = [text: string, style: string]

/** Writes lines made of pieces in different styles as one message. */
function printParts(lines: Part[][]) {
  const styles: string[] = []
  const format = lines
    .map((parts) =>
      parts
        .map(([text, style]) => {
          styles.push(style)
          return `%c${text}`
        })
        .join(''),
    )
    .join('\n')
  console.log(format, ...styles)
}

/**
 * The logo, with the name in large type beside it and a welcome under the
 * name.
 *
 * The logo's lines are exactly as tall as its blocks, which leaves no gap
 * between its rows: the console's own lines are taller than their letters,
 * and would. A shadow either side of each block fills the hairline a
 * browser leaves between two characters. The name and the welcome have a
 * line-height of 0, which keeps them from making their line taller than
 * the logo's: they spill over the line above instead.
 */
function printBanner() {
  const blocks = `color: ${STRONG}; font-size: 16px; line-height: 1; text-shadow: 0.5px 0 currentColor, -0.5px 0 currentColor`
  const name = `color: ${MUTED}; font: 700 34px/0 system-ui, sans-serif`
  const tagline = `color: ${FAINT}; font: 12px/0 system-ui, sans-serif`

  const lines = LOGO.map((row): Part[] => [[row, blocks]])
  lines[4].push(['   ', blocks], ['Game', name], ['log', `${name}; font-weight: 400`])
  lines[6].push(['   ', blocks], ['Welcome to the Gamelog console.', tagline])
  printParts(lines)
}

/** Says hello in the console, once, as the app starts: the banner, where to
 * go from here, and a warning against pasting code. */
export function welcome() {
  printBanner()

  const link = (label: string, target: string): Part[] => [
    [label.padEnd(15), `color: ${MUTED}`],
    [target, `color: ${STRONG}`],
  ]
  printParts([
    link('Guide', address('/guide')),
    link('Commands', keyText(COMMANDS.palette.keys)),
    link('API reference', address('/api/docs')),
    link('Source code', 'https://github.com/mperezfo/Gamelog'),
    [['', '']],
    [
      [
        'Code pasted here runs with the session of the account signed in. Paste only code that is understood and trusted.',
        `color: ${FAINT}`,
      ],
    ],
  ])
}
