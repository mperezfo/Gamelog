import { dayKey } from './calendar'
import { STATUS_LABELS, type Game } from '../types/game'

/** The columns of the Games table, named so that the import recognises each
 * one (see the aliases in the backend's service/decode.go). */
const COLUMNS: [header: string, cell: (game: Game) => string][] = [
  ['Title', (game) => game.title],
  ['Status', (game) => STATUS_LABELS[game.status]],
  ['Score', (game) => (game.score == null ? '' : String(game.score))],
  ['Platform', (game) => game.platform?.name ?? ''],
  ['Genres', (game) => (game.genres ?? []).map((genre) => genre.name).join(', ')],
  ['Developers', (game) => (game.developers ?? []).map((developer) => developer.name).join(', ')],
  ['Publishers', (game) => (game.publishers ?? []).map((publisher) => publisher.name).join(', ')],
  ['Release date', (game) => game.release_date?.slice(0, 10) ?? (game.release_date_tbd ? 'TBD' : '')],
  ['Logged date', (game) => game.logged_date?.slice(0, 10) ?? ''],
]

/** A cell, quoted when it holds what would otherwise end it. */
function quote(cell: string): string {
  return /[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell
}

/** The games as CSV (RFC 4180), in the order given. */
export function gamesCsv(games: Game[]): string {
  const lines = [COLUMNS.map(([header]) => header), ...games.map((game) => COLUMNS.map(([, cell]) => cell(game)))]
  return lines.map((cells) => cells.map(quote).join(',')).join('\r\n') + '\r\n'
}

/** Saves the games as `gamelog-games-YYYY-MM-DD.csv`. The mark at the start
 * tells a spreadsheet the file is UTF-8, so that accents survive. */
export function downloadGamesCsv(games: Game[]) {
  const blob = new Blob(['﻿', gamesCsv(games)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `gamelog-games-${dayKey(new Date())}.csv`
  document.body.append(link)
  link.click()
  link.remove()
  // Not at once: Firefox may not have started reading it yet.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
