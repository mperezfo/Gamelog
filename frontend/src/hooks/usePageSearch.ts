import { useEffect, useRef, useState } from 'react'

import { useCloseWatcher } from './useCloseWatcher'
import { useTopBar } from './useTopBar'

/** A page's own search on a phone, for its PhoneHeader to draw. */
export interface PageSearch {
  label: string
  text: string
  setText: (text: string) => void
  /** Whether the bar is the search's field: opened, or with a text that came
   * in the address. */
  active: boolean
  /** Opened here, so that its field takes the keyboard. */
  opened: boolean
  open: () => void
  close: () => void
}

interface PageSearchOptions extends Pick<PageSearch, 'label' | 'text' | 'setText'> {
  /** The search whose results are on screen, a moment behind `text`. */
  shown: string
  /** What scrolls them. */
  scroller: () => HTMLElement | null | undefined
}

/** The magnifier of a page that has a search: it turns the bar into a field,
 * and the page narrows as it is typed in. Back closes it. */
export function usePageSearch({ label, text, setText, shown, scroller }: PageSearchOptions): PageSearch {
  const bar = useTopBar()
  const [opened, setOpened] = useState(false)
  function close() {
    setOpened(false)
    setText('')
  }
  // What a search finds starts at the top.
  const lastShown = useRef(shown)
  useEffect(() => {
    if (shown === lastShown.current) return
    lastShown.current = shown
    if (bar) scroller()?.scrollTo(0, 0)
  })
  useCloseWatcher(opened && bar !== null && !bar.covered, close)
  return { label, text, setText, active: opened || text !== '', opened, open: () => setOpened(true), close }
}
