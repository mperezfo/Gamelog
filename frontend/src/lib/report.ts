/**
 * What `gamelog.report()` says: what an issue needs to know about this
 * browser and what went wrong in it, to paste in a public one. So it leaves
 * out whatever could tell whose it is: titles, names and the address of the
 * server.
 */

import type { QueryClient } from '@tanstack/react-query'

import { isOffline, isOfflineSimulated } from './connectivity'
import { isInstalled } from './display'
import { recentErrors } from './errorReports'
import { ago, pluralize } from './format'
import { recentRequests, type RequestRecord } from './requestLog'
import { queryKeys } from '../queries/queryKeys'
import type { Game } from '../types/game'
import type { Health } from '../types/health'

/** How many errors it lists, and how many lines of where each came from. */
const ERRORS = 10
const STACK_LINES = 3

/** An instant as "2026-12-30 14:02:11", in UTC. */
function utc(instant: number): string {
  return new Date(instant).toISOString().slice(0, 19).replace('T', ' ')
}

/** A path or a message without what could tell whose it is: the address of
 * the server, what a page is searched for or filtered by, the title in a
 * game's address, and whatever a message quotes. From the first quote to the
 * last, since what is quoted can have quotes in it.
 *
 * Only a game has a name in its address. If another page ever does, it goes
 * here too, or the name would end up in a public issue. */
function anonymous(text: string): string {
  return text
    .replaceAll(window.location.origin, '')
    .replace(/(\/[^\s?#()]*)[?#][^\s:()]*/g, '$1')
    .replace(/\/games\/[^/\s:()]+/g, '/games/:id')
    .replace(/".*"/gs, '"…"')
}

/** A request's path, with no number of a record either. */
function pattern(path: string): string {
  return anonymous(path).replace(/\/\d+(?=\/|$)/g, '/:id')
}

/** Whether a request went wrong. A read that needs a session did not: it is
 * how the app learns that nobody is signed in. */
function hasFailed({ method, status }: RequestRecord): boolean {
  return typeof status === 'string' || (status >= 400 && !(status === 401 && method === 'GET'))
}

function describeError(failure: unknown): string {
  if (!(failure instanceof Error)) return `Something that is not an error was thrown (${typeof failure})`
  // Only the lines with a place in the code: Chromium's stack starts with
  // the message, and Firefox's does not.
  const stack = (failure.stack ?? '').split('\n').filter((line) => /:\d+:\d+\)?$/.test(line))
  return [
    anonymous(`${failure.name}: ${failure.message}`),
    ...stack.slice(0, STACK_LINES).map((line) => `    ${anonymous(line.trim())}`),
  ].join('\n')
}

/** The last errors, the oldest first: the requests that failed and what
 * failed in the app. One that repeats, as a request asked again does, is
 * said once, the last time. */
function lastErrors(): string[] {
  const requests = recentRequests()
    .filter(hasFailed)
    .map(({ at, method, path, status, duration, code }) => {
      const what = `${method} /api${pattern(path)}, ${status}`
      return { at, what, text: `${what} in ${duration} ms${code ? `, code ${code}` : ''}` }
    })
  const errors = recentErrors().map(({ at, failure }) => {
    const what = describeError(failure)
    return { at, what, text: what }
  })

  const last = new Map<string, { at: number; text: string; times: number }>()
  for (const { at, what, text } of [...requests, ...errors].sort((a, b) => a.at - b.at)) {
    const times = (last.get(what)?.times ?? 0) + 1
    // Taken out first, for it to go to the end.
    last.delete(what)
    last.set(what, { at, text, times })
  }
  return [...last.values()]
    .slice(-ERRORS)
    .map(({ at, text, times }) => `${utc(at)} ${times > 1 ? `(${times} times) ` : ''}${text}`)
}

export function report(queryClient: QueryClient): string {
  const version = queryClient.getQueryData<Health>(queryKeys.health)?.version ?? 'unknown'
  const built = import.meta.env.DEV ? 'in development' : `built ${utc(parseInt(__BUILD_ID__, 36)).slice(0, 16)}`
  const library = queryClient.getQueryState<Game[]>(queryKeys.library)
  const touch = window.matchMedia('(pointer: coarse)').matches
  const dark = document.documentElement.classList.contains('dark')
  const errors = lastErrors()

  return [
    `Gamelog: server ${version}, app ${built}`,
    `Page: ${anonymous(window.location.pathname)}, in ${isInstalled() ? 'the installed app' : 'a browser tab'}`,
    `Browser: ${navigator.userAgent}`,
    `Screen: ${window.innerWidth} × ${window.innerHeight} at ${window.devicePixelRatio}x, ${touch ? 'touch' : 'mouse'}, ${dark ? 'dark' : 'light'} theme`,
    `Connection: ${isOffline() ? 'offline' : 'online'}${isOfflineSimulated() ? ' (simulated)' : ''}, ${window.location.protocol === 'https:' ? 'HTTPS' : 'HTTP'}`,
    `On this device: ${navigator.serviceWorker?.controller ? 'the app, for offline use' : 'no copy of the app'}, ${library?.data ? `${pluralize(library.data.length, 'game')} read ${ago(library.dataUpdatedAt)}` : 'no library'}`,
    '',
    ...(errors.length > 0 ? ['Last errors (every time is in UTC):', ...errors] : ['No errors since the page loaded.']),
  ].join('\n')
}
