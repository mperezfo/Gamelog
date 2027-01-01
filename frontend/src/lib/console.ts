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

import { LOGO_PATH } from './logoPath'
import type { RequestRecord } from './requestLog'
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
 * tinted rows. Notes and details go through console.info and
 * console.debug for the same reason; Chromium's developer tools hide debug
 * lines until their Verbose level is on. A failure comes last, on a line of
 * its own, for the console to unfold with its stack.
 *
 * The colours are charmbracelet/log's (ANSI 204, 192, 86 and 63), darker on
 * light developer tools to stay readable.
 */
const LEVELS = {
  ERRO: { method: 'error', colour: 'light-dark(#d1245a, #ff5f87)' },
  WARN: { method: 'warn', colour: 'light-dark(#6a8a00, #d7ff87)' },
  INFO: { method: 'info', colour: 'light-dark(#008a6c, #5fffd7)' },
  DEBU: { method: 'debug', colour: 'light-dark(#4545d0, #8787ff)' },
} as const

/** What a line is about, as key=value after its message. */
export type Fields = Record<string, string | number>

/** The time of day, as 15:04:05. */
function timeOf(date: Date): string {
  return date.toTimeString().slice(0, 8)
}

function log(level: keyof typeof LEVELS, message: string, fields?: Fields, failure?: unknown) {
  const { method } = LEVELS[level]
  const [format, ...styles] = line(level, message, fields)
  if (failure === undefined) console[method](format, ...styles)
  else console[method](`${format}\n`, ...styles, failure)
}

/** The arguments with which a console method writes a log line. */
function line(level: keyof typeof LEVELS, message: string, fields: Fields = {}): string[] {
  const { colour } = LEVELS[level]
  let format = `%c${timeOf(new Date())} %c${level}%c ${message}`
  const styles = [`color: ${FAINT}`, `color: ${colour}; font-weight: 700`, `color: ${STRONG}`]
  for (const [key, value] of Object.entries(fields)) {
    format += `%c ${key}=%c${quoted(value)}`
    styles.push(`color: ${FAINT}`, `color: ${STRONG}`)
  }
  return [format, ...styles]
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

/**
 * The logo, with the name in large type beside it and a welcome under the
 * name, drawn as one SVG image behind an empty line: the console keeps
 * text on lines of its own height, and Chromium's cuts off whatever
 * spills over them, but an image fills the box it is given. Its colours
 * follow the developer tools' theme, which the image takes on as its
 * colour scheme.
 *
 * The box is the padding around a character of no size. Chromium makes
 * each styled part a block of its own, as tall as its line height plus its
 * padding; Firefox lays it out in the line, which only its line height
 * makes taller.
 */
function printBanner() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="150" viewBox="0 0 420 150">
<style>
.logo { fill: #37352f } .name { fill: #56534d } .tagline { fill: #8c8984 }
@media (prefers-color-scheme: dark) { .logo { fill: #d6d4cf } .name { fill: #b2b0ab } .tagline { fill: #83817c } }
text { font-family: system-ui, sans-serif }
</style>
<g transform="translate(0,150) scale(0.0146484,-0.0146484)"><path class="logo" d="${LOGO_PATH}"/></g>
<text class="name" x="160" y="76" font-size="34"><tspan font-weight="700">Game</tspan><tspan font-weight="400">log</tspan></text>
<text class="tagline" x="161" y="102" font-size="12">Welcome to the Gamelog console.</text>
</svg>`
  const image = `url("data:image/svg+xml,${encodeURIComponent(svg)}") no-repeat center / 420px 150px`
  const height = chromium() ? 'line-height: 0' : 'line-height: 150px'
  console.log('%c ', `background: ${image}; padding: 75px 210px; font-size: 0; ${height}`)
}

type Part = [text: string, style: string]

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

/** One row of a two-column table: a muted label and what it stands for. */
function row(label: string, value: string, width = 15): Part[] {
  return [
    [label.padEnd(width), `color: ${MUTED}`],
    [value, `color: ${STRONG}`],
  ]
}

/** Writes a two-column table, as the welcome does. */
export function printRows(rows: [label: string, value: string][], width?: number) {
  printParts(rows.map(([label, value]) => row(label, value, width)))
}

/** A label followed by text or by elements of the page. When the pointer is over
 * an element in the console, the browser highlights it on the page. */
type Row = [label: string, ...values: (Element | string)[]]

/** An info line that opens to show rows. */
export function infoWithRows(message: string, fields: Fields, rows: Row[]) {
  if (rows.length === 0) info(message, fields)
  else printGroup(line('INFO', message, fields), rows)
}

/** A title that opens to show rows, to go under a line that cannot be opened,
 * such as a warning: browsers do not count a group as a warning, so a warning
 * has to be a line of its own. */
export function printRowsUnder(title: string, rows: Row[]) {
  printGroup([`%c${title}`, `color: ${STRONG}`], rows)
}

/** The group starts closed, because there can be many rows. */
function printGroup([format, ...styles]: string[], rows: Row[]) {
  // Chromium shows the header of a group in bold.
  console.groupCollapsed(format, ...styles.map((style) => `font-weight: 400; ${style}`))
  // With %s, a label such as "100% Orange Juice" is not taken for a format.
  for (const [label, ...values] of rows) console.log('%c%s', `color: ${MUTED}`, label, ...values)
  console.groupEnd()
}

/** Prints rows with `console.table`, which can sort by any column. The first
 * column is the name of the row, and names have to be unique: a repeated one
 * gets a trailing space, which is not visible. */
export function printTable(rows: [name: string, columns: Record<string, string | number>][]) {
  const table: Record<string, Record<string, string | number>> = {}
  for (const [name, columns] of rows) {
    let key = name
    while (key in table) key += ' '
    table[key] = columns
  }
  console.table(table)
}

/** Prints a table of requests. The name of each row is the time when the
 * request was sent. Paths are shown without `/api`, which they all start
 * with, so that they fit in a narrow console. */
export function printRequests(records: readonly RequestRecord[]) {
  printTable(
    records.map(({ at, method, path, status, duration, code }) => [
      timeOf(new Date(at)),
      { request: `${method} ${path}`, status, ms: duration, ...(code ? { code } : {}) },
    ]),
  )
}

/** Says hello in the console, once, as the app starts: the banner, where to
 * go from here, and a warning against pasting code. */
export function welcome() {
  printBanner()

  printParts([
    row('Guide', address('/account/guide')),
    row('Commands', keyText(COMMANDS.palette.keys)),
    row('API reference', address('/api/docs')),
    row('Source code', 'https://github.com/mperezfo/Gamelog'),
    row('Helpers', 'gamelog.help()'),
    ...(chromium() ? [row('Debug lines', 'Turn on Verbose in the Default levels menu')] : []),
    [['', '']],
    [
      [
        'Code pasted here runs with the session of the signed-in account. Paste only code that is understood and trusted.',
        `color: ${FAINT}`,
      ],
    ],
  ])
}
