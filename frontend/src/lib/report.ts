/**
 * The text of `gamelog.report()`: what an issue needs to say about this
 * browser and its latest errors. Issues are public, so the text leaves out
 * what could identify the user or the server: titles, user names and the
 * address of the server.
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

/** How many errors the report lists, and how many lines of each stack trace. */
const ERRORS = 10
const STACK_LINES = 3

/** An instant as "2026-12-30 14:02:11", in UTC. */
function utc(instant: number): string {
  return new Date(instant).toISOString().slice(0, 19).replace('T', ' ')
}

/** Removes from a path or a message what could identify the user or the
 * server: the address of the server, the search and the filters of a page, the
 * title in the path of a game, and any text in double quotes. The quoted text
 * can contain quotes, so everything from the first quote to the last is
 * removed.
 *
 * Only the pages of games have a title or a name in their path. If another
 * page ever has one, it must be removed here too, or it would end up in a
 * public issue. */
function anonymous(text: string): string {
  return text
    .replaceAll(window.location.origin, '')
    .replace(/(\/[^\s?#()]*)[?#][^\s:()]*/g, '$1')
    .replace(/\/games\/[^/\s:()]+/g, '/games/:id')
    .replace(/".*"/gs, '"…"')
}

/** The path of a request, made anonymous and with the ids of records replaced
 * by `:id`. */
function pattern(path: string): string {
  return anonymous(path).replace(/\/\d+(?=\/|$)/g, '/:id')
}

/** Whether a request failed. A GET that gets a 401 does not count: it is how
 * the app finds out that nobody is signed in. */
function hasFailed({ method, status }: RequestRecord): boolean {
  return typeof status === 'string' || (status >= 400 && !(status === 401 && method === 'GET'))
}

function describeError(failure: unknown): string {
  if (!(failure instanceof Error)) return `A value that is not an Error was thrown (${typeof failure})`
  // Only the lines that point to the code. In Chromium the stack starts with
  // the message, and in Firefox it does not.
  const stack = (failure.stack ?? '').split('\n').filter((line) => /:\d+:\d+\)?$/.test(line))
  return [
    anonymous(`${failure.name}: ${failure.message}`),
    ...stack.slice(0, STACK_LINES).map((line) => `    ${anonymous(line.trim())}`),
  ].join('\n')
}

/** The latest errors, oldest first: the requests that failed, and the errors
 * in the app itself. An error that happens several times, such as a request
 * that is retried, is only listed once, with the time of its last occurrence. */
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
    // Deleted first, so that it moves to the end of the map.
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
    `On this device: ${navigator.serviceWorker?.controller ? 'a copy of the app' : 'no copy of the app'}, ${library?.data ? `${pluralize(library.data.length, 'game')} fetched ${ago(library.dataUpdatedAt)}` : 'no library'}`,
    '',
    ...(errors.length > 0 ? ['Latest errors (times are in UTC):', ...errors] : ['No errors since the page loaded.']),
  ].join('\n')
}
