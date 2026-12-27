import { useEffect, useState } from 'react'
import { useNavigationType } from 'react-router-dom'

import { useDebouncedValue } from './useDebouncedValue'

/**
 * The text of a page's search box, kept in the URL's `q`.
 *
 * Typed into local state, not bound to `q` directly: a value bound straight
 * to the URL snaps back to it on every re-render, and a fast typist outruns
 * how quickly a search-param update round-trips through the router,
 * dropping characters. `q` only seeds it (so a reload or a hand-built link
 * still works), and again when Back, Forward or a link changes it, and is
 * written back debounced, which is also what the page filters by.
 */
export function useSearchText(q: string, writeQ: (q: string) => void) {
  const [text, setText] = useState(q)
  const settled = useDebouncedValue(text, 150)
  // Emptied, there is nothing left to wait for.
  const debounced = text && settled

  const navigationType = useNavigationType()
  const [seen, setSeen] = useState(q)
  if (q !== seen) {
    setSeen(q)
    if (navigationType !== 'REPLACE') setText(q)
  }

  useEffect(() => {
    writeQ(debounced)
    // Only a new debounced value is written: `writeQ` changes with every
    // other filter, which would write `q` again as what it already is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced])

  return { text, setText, debounced }
}
