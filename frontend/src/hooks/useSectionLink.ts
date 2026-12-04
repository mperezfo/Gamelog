import type { MouseEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

import { useUnsavedChangesContext } from './unsavedChanges'
import { requestScrollToTop } from './useScrollToTop'

/** What every link to a section of the app (the sidebar's rows, the logo)
 * does on top of navigating. */
export function useSectionLink() {
  const unsaved = useUnsavedChangesContext()
  const navigate = useNavigate()
  const { pathname } = useLocation()

  /** Leaving a section with unsaved changes in it asks first (see
   * unsavedChanges), the link's own navigation held back until the answer.
   * A link opened in another tab leaves this one, changes included, where
   * it is, and one back to the same page leaves nothing behind. */
  function guardLeave(event: MouseEvent<HTMLAnchorElement>, to: string) {
    const newTab = event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
    if (newTab || !unsaved.dirty || to === pathname) return
    event.preventDefault()
    unsaved.requestLeave(() => navigate(to))
  }

  /** A link to the page already open takes it back to its top, besides
   * whatever else the click does (a link to Games still clears its
   * filters). */
  function scrollIfCurrent(to: string) {
    if (to === pathname) requestScrollToTop()
  }

  return { guardLeave, scrollIfCurrent }
}
