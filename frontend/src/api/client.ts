/**
 * Typed HTTP client for the API.
 *
 * Every path is relative to `/api`: in development the Vite proxy forwards it
 * to the Go backend (see vite.config.ts), and in production the frontend is
 * served from the same origin as the API.
 *
 * The session is an `HttpOnly` cookie the backend sets, so there is no token
 * to attach here and nothing to keep in storage. Being the same origin is what
 * makes that work, and is why it is a rule of the project rather than a
 * convenience.
 *
 * Every request also reports whether it reached the server, which is what
 * switches the app to its read-only offline mode (see lib/connectivity.ts).
 */

import { isOfflineSimulated, setServerReachable } from '../lib/connectivity'
import { error, warn } from '../lib/console'
import { waitRequestDelay } from '../lib/requestDelay'
import { recordRequest, type RequestRecord } from '../lib/requestLog'

/** Error for a response with an HTTP status outside the 2xx range. */
export class ApiError extends Error {
  readonly status: number
  /** For a failure of the server, what finds its cause in the server's log. */
  readonly code?: string

  constructor(status: number, detail: string, code?: string) {
    super(detail)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }

  /** Whether the request failed for want of a session. */
  get unauthorised(): boolean {
    return this.status === 401
  }
}

/** Whether a request failed because what it asked for does not exist. */
export function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404
}

/** Whether a request failed because nobody is signed in, or no longer. */
export function isUnauthorised(error: unknown): boolean {
  return error instanceof ApiError && error.unauthorised
}

/** Error for a request the API never answered: no network, the server
 * down, or the backend behind it down (the proxy then answers 502). */
export class UnreachableError extends Error {
  constructor() {
    super('The server cannot be reached.')
    this.name = 'UnreachableError'
  }
}

/** What a proxy answers when what it fronts is not there, and what the API
 * itself answers when its database is not: nothing can be read or saved
 * either way. */
const UNAVAILABLE_STATUSES = new Set([502, 503, 504])

/** How long a request waits for the server to start answering. An
 * unreachable host often does not fail outright, it just never answers, and
 * the app should switch to offline before the person gives up on it. */
export const RESPONSE_TIMEOUT_MS = 10_000

/** The same wait for a request that moves a file: an upload, a backup either
 * way, or an image the server fetches. Its answer cannot start before the
 * whole file is sent, fetched or put together, which for a backup of every
 * cover, or an image on a phone's upload speed, takes far longer than any
 * other request. */
export const TRANSFER_TIMEOUT_MS = 10 * 60_000

/** How long a request may take before the console mentions it. */
const SLOW_MS = 2_000

/** When the server last answered. */
let answeredAt = 0

/** Performs a request, telling an unreachable server apart from any answer
 * it gave, and throws an ApiError for an answer outside the 2xx range. */
async function send(path: string, init: RequestInit, timeoutMs = RESPONSE_TIMEOUT_MS): Promise<Response> {
  if (import.meta.env.DEV && isOfflineSimulated()) {
    throw new UnreachableError()
  }
  // Before the clock starts. Otherwise, the default delay would make the app log
  // every request as slow, and a long delay would switch it to offline mode.
  if (import.meta.env.DEV) await waitRequestDelay()

  const method = init.method ?? 'GET'
  const request = `${method} /api${path}`
  const at = Date.now()
  const started = performance.now()
  const record = (status: RequestRecord['status'], duration: number, code?: string) =>
    recordRequest({ at, method, path, status, duration: Math.round(duration), code })

  // A timer cleared once the server answers, rather than
  // AbortSignal.timeout: aborting after that would cut off a long download.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let response: Response
  try {
    response = await fetch(`/api${path}`, {
      ...init,
      // The default for a same-origin request, spelled out because the whole
      // session depends on it.
      credentials: 'same-origin',
      signal: controller.signal,
    })
  } catch {
    record(controller.signal.aborted ? 'timed out' : 'no response', performance.now() - started)
    // Unless it has answered since: this one was left waiting on a network
    // the phone is no longer on.
    if (started > answeredAt) setServerReachable(false)
    throw new UnreachableError()
  } finally {
    clearTimeout(timer)
  }

  const elapsed = Math.round(performance.now() - started)
  if (UNAVAILABLE_STATUSES.has(response.status)) {
    record(response.status, elapsed)
    setServerReachable(false)
    throw new UnreachableError()
  }
  answeredAt = performance.now()
  setServerReachable(true)

  if (!response.ok) {
    const error = await readError(response)
    record(response.status, elapsed, error.code)
    reportFailure(request, error, elapsed)
    throw error
  }
  record(response.status, elapsed)
  // A transfer is expected to take its time (see TRANSFER_TIMEOUT_MS), and
  // so is a search on IGDB or for images, which waits on a service outside
  // and says its own time when it is done (see useMetadata).
  if (elapsed > SLOW_MS && timeoutMs === RESPONSE_TIMEOUT_MS && !path.startsWith('/metadata/')) {
    warn('A request was slow', { request, duration: `${(elapsed / 1000).toFixed(1)}s` })
  }
  return response
}

/**
 * Writes a failed request to the console: a refusal (4xx) as a warning,
 * since what was sent is what needs changing, and a failure of the server
 * (5xx) as an error, with the code its cause has in the server's log.
 *
 * A 401 to a read is left out. It is how the app learns that nobody is
 * signed in (see getCurrentUser), not a failure.
 */
function reportFailure(request: string, failure: ApiError, elapsed: number) {
  if (failure.unauthorised && request.startsWith('GET ')) return
  const fields = {
    status: failure.status,
    request,
    duration: `${elapsed}ms`,
    detail: errorMessage(failure),
    ...(failure.code ? { code: failure.code } : {}),
  }
  if (failure.status >= 500) error('The server failed', fields)
  else warn('The server refused a request', fields)
}

/**
 * Reads the explanation out of a failed response.
 *
 * The API answers errors as RFC 9457 problem details, whose `detail` is a
 * sentence written for a person. A request the schema refuses only says
 * "validation failed" there, and lists what failed in `errors`: the first of
 * those is said instead, with the field it is about. An answer with neither
 * (a proxy's HTML error page, say) falls back to naming the status, which is
 * at least true. A failure of the server has its code in `instance`.
 */
async function readError(response: Response): Promise<ApiError> {
  let detail = `The server answered with an error (${response.status})`
  let code: string | undefined
  try {
    const body = (await response.json()) as {
      detail?: string
      instance?: string
      errors?: { message?: string; location?: string }[]
    }
    detail = validationMessage(body.errors?.[0]) || body.detail || detail
    code = body.instance
  } catch {
    // Not JSON. The status is all there is to say.
  }
  return new ApiError(response.status, detail, code)
}

/** One schema error as a sentence: "Release date: expected string to be
 * RFC 3339 date-time." from `body.release_date`. */
function validationMessage(error?: { message?: string; location?: string }): string | undefined {
  if (!error?.message) return undefined
  const field = error.location?.split('.').pop()?.replace(/\[\d+\]$/, '').replaceAll('_', ' ')
  const sentence = `${error.message.replace(/\.$/, '')}.`
  if (!field || field === 'body') return sentence.charAt(0).toUpperCase() + sentence.slice(1)
  return `${field.charAt(0).toUpperCase()}${field.slice(1)}: ${sentence}`
}

/** Performs a request and returns the typed JSON body. `timeoutMs` is how
 * long to wait for the answer to start: see TRANSFER_TIMEOUT_MS. */
export async function apiFetch<T>(path: string, init?: RequestInit, timeoutMs?: number): Promise<T> {
  const response = await send(
    path,
    {
      ...init,
      headers: { Accept: 'application/json', ...init?.headers },
    },
    timeoutMs,
  )

  // Logging out and deleting answer 204, which has no body to parse.
  if (response.status === 204) {
    return undefined as T
  }

  return (await response.json()) as T
}

/** How much of a download has arrived: `total` is what the response said it
 * would be, or null when it did not say. */
export type DownloadProgress = (received: number, total: number | null) => void

/** Performs a request and returns the raw response body, for a binary
 * download such as a backup .zip. `onProgress`, when given, hears once the
 * server starts answering and again as each piece of the body arrives. */
export async function apiBlob(path: string, timeoutMs?: number, onProgress?: DownloadProgress): Promise<Blob> {
  const response = await send(path, {}, timeoutMs)

  if (!onProgress || !response.body) {
    return response.blob()
  }

  const length = Number(response.headers.get('Content-Length'))
  const total = length > 0 ? length : null
  const type = response.headers.get('Content-Type') ?? ''
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let received = 0
  onProgress(received, total)

  const reader = response.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    received += value.byteLength
    onProgress(received, total)
  }
  return new Blob(chunks, { type })
}

/** Performs a request carrying a JSON body. */
export function apiSend<T>(path: string, method: string, body: unknown, timeoutMs?: number): Promise<T> {
  return apiFetch<T>(
    path,
    {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    timeoutMs,
  )
}

/** The sentence to show a person for a failed request. The API writes its
 * messages in lower case with no full stop, as Go errors are. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return sentence(error.message)
  return 'Something went wrong.'
}

function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1) + (/[.!?]$/.test(text) ? '' : '.')
}
