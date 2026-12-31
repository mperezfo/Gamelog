/** `gamelog.storage()`: lists everything the app stores on this device, with
 * its size and when it was saved. */

import type { PersistedClient } from '@tanstack/react-query-persist-client'

import { queryKeys } from '../queries/queryKeys'
import type { Game } from '../types/game'
import { printRows, printTable } from './console'
import { imageUrl } from './cover'
import { ago, formatSize, pluralize } from './format'
import { readOfflineCache } from './offlineCache'
import { readAllStored } from './storage'

/** The service worker's caches (see sw.js): the prefix of each name, and the
 * label of its row. */
const CACHES = [
  ['gamelog-images-', 'Images'],
  ['gamelog-shell-', 'App files'],
  ['gamelog-genre-icons-', 'Genre icons'],
  ['gamelog-emoji-', 'Emoji'],
  ['gamelog-fonts-', 'Fonts'],
] as const

/** The size is rounded up, so that a tiny one does not show as 0. */
function columns(items: number, bytes: number, saved?: number) {
  return { items, MB: Math.ceil((bytes / 1024 ** 2) * 100) / 100, ...(saved ? { saved: ago(saved) } : {}) }
}

const bytesOf = (text: string) => new Blob([text]).size

/** The games in the stored copy of the library, and when they were fetched.
 * The copy's own timestamp does not say that: it is rewritten every few
 * seconds, even if nothing was fetched. */
function readLibrary(copy: string | undefined): { games: Game[]; saved: number } {
  const queries = copy ? (JSON.parse(copy) as PersistedClient).clientState.queries : []
  const library = queries.find(({ queryKey }) => String(queryKey) === String(queryKeys.library))
  return { games: (library?.state.data as Game[] | undefined) ?? [], saved: library?.state.dataUpdatedAt ?? 0 }
}

async function readCache(name: string) {
  const cache = await caches.open(name)
  const [requests, responses] = await Promise.all([cache.keys(), cache.matchAll()])
  const sizes = await Promise.all(responses.map(async (response) => (await response.blob()).size))
  return {
    urls: requests.map(({ url }) => url),
    bytes: sizes.reduce((sum, size) => sum + size, 0),
    saved: Math.max(0, ...responses.map(({ headers }) => Date.parse(headers.get('Date') ?? '') || 0)),
  }
}

/** Says how many covers of `games` are missing from `images`, the URLs of the
 * images stored on this device. */
function describeCovers(games: Game[], images: Set<string>): string {
  if (import.meta.env.DEV) return 'Only stored by the production build'
  if (!('caches' in window)) return 'Only stored over HTTPS'
  const isStored = (url: string) => images.has(new URL(url, window.location.origin).href)
  const covers = games.flatMap((game) => game.cover_image_url ?? [])
  const missing = covers.filter((cover) => !isStored(imageUrl(cover, 'sm')) || !isStored(imageUrl(cover, 'md'))).length
  if (covers.length === 0) return 'No game has a cover'
  if (missing === 0) return 'All stored on this device'
  return `${pluralize(missing, 'cover')} not stored on this device`
}

export async function printStorage() {
  const copy = await readOfflineCache()
  const { games, saved } = readLibrary(copy)
  const rows: Parameters<typeof printTable>[0] = [['Library', columns(games.length, bytesOf(copy ?? ''), saved)]]

  const images = new Set<string>()
  const names = 'caches' in window ? await caches.keys() : []
  for (const [prefix, label] of CACHES) {
    for (const name of names.filter((name) => name.startsWith(prefix))) {
      const { urls, bytes, saved } = await readCache(name)
      rows.push([label, columns(urls.length, bytes, saved)])
      if (label === 'Images') urls.forEach((url) => images.add(url))
    }
  }

  const settings = readAllStored()
  rows.push(['Settings', columns(settings.length, bytesOf(settings.flat().join('')))])
  printTable(rows)

  const lines: Parameters<typeof printRows>[0] = [['Covers', describeCovers(games, images)]]
  const { usage, quota } = (await navigator.storage?.estimate()) ?? {}
  if (usage && quota) lines.unshift(['Total', `${formatSize(usage)} used of ${formatSize(quota)} available`])
  printRows(lines)
}
