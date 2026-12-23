import { useEffect, useRef } from 'react'

import { info, type Fields } from '../lib/console'

/** How long a page has to stay the same before the console says what it
 * shows: a search typed letter by letter says only the last. */
const SETTLE_MS = 500

/**
 * Says in the console what a page shows, once its data is there: once per
 * visit, and again only when `key` changes, such as when a filter does. A
 * refetch that leaves the key as it was says nothing. Null while the page
 * is still loading.
 */
export function useConsoleSummary(key: string | null, message: string, fields: Fields) {
  const said = useRef<string | null>(null)
  const latest = useRef({ message, fields })

  useEffect(() => {
    latest.current = { message, fields }
  })

  useEffect(() => {
    if (key === null || key === said.current) return
    const timer = setTimeout(() => {
      said.current = key
      info(latest.current.message, latest.current.fields)
    }, SETTLE_MS)
    return () => clearTimeout(timer)
  }, [key])
}
