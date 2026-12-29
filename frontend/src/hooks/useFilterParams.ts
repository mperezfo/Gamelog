import { useMemo } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'

/**
 * Keeps a flat set of string filters/settings in sync with the URL's query
 * string, alongside whatever else lives there (like GamePanel's `?modal=`).
 *
 * `defaults` doubles as the shape of the returned object and as what a key
 * reads as once removed from the URL entirely: a value equal to its
 * default is dropped rather than written out, so a page's URL stays as
 * plain as what is actually non-default about it.
 *
 * The keys in the URL come last in the returned object, in the order they
 * were set, which is the order the page shows its filters in.
 *
 * Writes replace history instead of pushing it: a filter changes on every
 * keystroke or select, and none of those deserve their own Back-button stop.
 * They keep the entry's state, which says what it opened (see
 * useHistoryParam): a page writing its filters as it mounts, coming back
 * from another, would otherwise make the open game panel forget it can go
 * back to the page without it.
 */
export function useFilterParams<T extends Record<string, string>>(
  defaults: T,
): [T, (key: keyof T, value: string, inEffect?: boolean) => void, (patch: Partial<T>, inEffect?: boolean) => void] {
  const [searchParams, setSearchParams] = useSearchParams()
  const { state } = useLocation()

  const values = useMemo(() => {
    const out = { ...defaults }
    for (const [key, raw] of searchParams) {
      if (!(key in defaults)) continue
      delete out[key]
      out[key as keyof T] = raw as T[keyof T]
    }
    return out
    // `defaults` is deliberately left out: it is a fresh object every render
    // (an inline literal at the call site) but the same content every time,
    // so depending on it would only ever recompute this for free.
  }, [searchParams]) // eslint-disable-line react-hooks/exhaustive-deps

  // Two keys set back to back (see GamesPage's sort/sortDir) would otherwise
  // race: each `setSearchParams` call schedules its own navigation off
  // whatever `prev` it closed over, so the second call can clobber the
  // first instead of building on it. Folding a whole patch into one
  // `setSearchParams` call keeps that atomic.
  //
  // Shown at once, where the router would draw the whole page again first:
  // what is pressed answers right away. Except from an effect, where React
  // cannot.
  function setFilters(patch: Partial<T>, inEffect = false) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        for (const key of Object.keys(patch) as (keyof T)[]) {
          const value = patch[key] as string
          if (value === defaults[key]) {
            next.delete(key as string)
          } else {
            next.set(key as string, value)
          }
        }
        return next
      },
      { replace: true, state, flushSync: !inEffect },
    )
  }

  function setFilter(key: keyof T, value: string, inEffect = false) {
    setFilters({ [key]: value } as Partial<T>, inEffect)
  }

  return [values, setFilter, setFilters]
}
