/** What this browser keeps across visits, outside the account: choices about
 * this screen (the sidebar, the covers' size), the theme to paint before the
 * account is read, and development switches.
 *
 * Storage can be blocked entirely. Reading then gives the default, and
 * storing keeps nothing, so a choice lasts for the page only: better than
 * failing. */

/** The value kept under `key`, when it is one of `allowed`; `fallback`
 * otherwise. */
export function readStored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const stored = localStorage.getItem(key)
    if (allowed.includes(stored as T)) return stored as T
  } catch {
    // Blocked: the default it is.
  }
  return fallback
}

/** The app's own keys: in development, other apps can be served from the same
 * address. */
function ownKeys(storage: Storage): string[] {
  return Object.keys(storage).filter((key) => /^gamelog[.:]/.test(key))
}

/** Every stored setting, for `gamelog.storage()`. */
export function readAllStored(): [key: string, value: string][] {
  try {
    return ownKeys(localStorage).map((key) => [key, localStorage.getItem(key) ?? ''])
  } catch {
    // Storage is blocked, so nothing is stored.
    return []
  }
}

/** Deletes everything the app keeps in `localStorage` and `sessionStorage`
 * (useReloadScroll and requestDelay.ts use `sessionStorage`). */
export function forgetStored(): void {
  try {
    for (const storage of [localStorage, sessionStorage]) {
      for (const key of ownKeys(storage)) storage.removeItem(key)
    }
  } catch {
    // Blocked: there is nothing to forget.
  }
}

/** Keeps `value` under `key`, or forgets the key for null. */
export function store(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // Blocked: kept for this page only.
  }
}
