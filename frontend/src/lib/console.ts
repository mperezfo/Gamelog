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

/**
 * The log lines, after charmbracelet/log: the time, faint, the level, short
 * and in its own colour, the message, and then what it is about as
 * key=value, the keys faint. Errors and warnings go through the console's
 * own methods, so that they count, and can be filtered, as the console's
 * own do; the message and the values stay in the ordinary ink on their
 * tinted rows. A note goes through console.log rather than console.info,
 * which Firefox marks with an icon. A detail goes through console.debug,
 * which Chromium's developer tools hide until their Verbose level is on. A
 * failure comes last, on a line of its own, for the console to unfold with
 * its stack.
 *
 * The colours are charmbracelet/log's (ANSI 204, 192, 86 and 63), darker on
 * light developer tools to stay readable.
 */
const LEVELS = {
  ERRO: { method: 'error', colour: 'light-dark(#d1245a, #ff5f87)' },
  WARN: { method: 'warn', colour: 'light-dark(#6a8a00, #d7ff87)' },
  INFO: { method: 'log', colour: 'light-dark(#008a6c, #5fffd7)' },
  DEBU: { method: 'debug', colour: 'light-dark(#4545d0, #8787ff)' },
} as const

/** What a line is about, as key=value after its message. */
export type Fields = Record<string, string | number>

/** The time of day, as 15:04:05. */
function now(): string {
  return new Date().toTimeString().slice(0, 8)
}

function log(level: keyof typeof LEVELS, message: string, fields: Fields = {}, failure?: unknown) {
  const { method, colour } = LEVELS[level]
  let format = `%c${now()} %c${level}%c ${message}`
  const styles = [`color: ${FAINT}`, `color: ${colour}; font-weight: 700`, `color: ${STRONG}`]
  for (const [key, value] of Object.entries(fields)) {
    format += `%c ${key}=%c${quoted(value)}`
    styles.push(`color: ${FAINT}`, `color: ${STRONG}`)
  }
  if (failure === undefined) console[method](format, ...styles)
  else console[method](`${format}\n`, ...styles, failure)
}

/** A value as charmbracelet/log writes it: quoted when it has a space, a
 * quote or an equals sign in it. */
function quoted(value: string | number): string {
  const text = String(value)
  return /[\s"=]/.test(text) ? JSON.stringify(text) : text
}

/** Something that failed. `failure`, such as an Error, follows the line. */
export function error(message: string, fields?: Fields, failure?: unknown) {
  log('ERRO', message, fields, failure)
}

/** Something that went wrong but is handled. */
export function warn(message: string, fields?: Fields) {
  log('WARN', message, fields)
}

/** Something worth knowing. */
export function info(message: string, fields?: Fields) {
  log('INFO', message, fields)
}

/** Detail, such as what a page shows: what a change happened on, rather
 * than a change. */
export function debug(message: string, fields?: Fields) {
  log('DEBU', message, fields)
}

/** Whether the developer tools are Chromium's (Chrome, Edge, Brave...),
 * which hide debug lines until their Verbose level is on. Firefox's and
 * Safari's show them. */
function chromium(): boolean {
  const brands = (navigator as Navigator & { userAgentData?: { brands: { brand: string }[] } }).userAgentData?.brands
  return brands ? brands.some(({ brand }) => brand === 'Chromium') : /Chrome\//.test(navigator.userAgent)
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
    ...(chromium() ? [link('Debug lines', 'Verbose, in the log levels menu')] : []),
    [['', '']],
    [
      [
        'Code pasted here runs with the session of the account signed in. Paste only code that is understood and trusted.',
        `color: ${FAINT}`,
      ],
    ],
  ])
}
