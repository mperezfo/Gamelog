/**
 * What the app writes to the browser's console, for whoever opens it: a
 * welcome when the app starts, and then what it does.
 *
 * Its colours are the app's own inks, warmed a touch, in three steps: the
 * logo, the strongest; the name and the labels beside it; and the quietest,
 * for what is only said in passing. The developer tools have a theme of
 * their own, so each comes in a dark and a light version, chosen by the
 * system's theme, the one they most likely follow.
 */

import { COMMANDS } from '../commands/catalogue'
import { keyText } from '../commands/keys'

/** A colour for dark developer tools and one for light ones. */
type Tone = readonly [dark: string, light: string]

const STRONG: Tone = ['#d6d4cf', '#37352f']
const MUTED: Tone = ['#b2b0ab', '#56534d']
const FAINT: Tone = ['#83817c', '#8c8984']

function colour(tone: Tone): string {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? tone[0] : tone[1]
}

/** Writes one line, after the app's name as a tag. */
export function info(message: string) {
  console.log(`%cGamelog%c ${message}`, `color: ${colour(MUTED)}; font-weight: 600`, '')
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
  const logo = colour(STRONG)
  const blocks = `color: ${logo}; font-size: 16px; line-height: 1; text-shadow: 0.5px 0 ${logo}, -0.5px 0 ${logo}`
  const name = `color: ${colour(MUTED)}; font: 700 34px/0 system-ui, sans-serif`
  const tagline = `color: ${colour(FAINT)}; font: 12px/0 system-ui, sans-serif`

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
    [label.padEnd(15), `color: ${colour(MUTED)}`],
    [target, `color: ${colour(STRONG)}`],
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
        `color: ${colour(FAINT)}`,
      ],
    ],
  ])
}
