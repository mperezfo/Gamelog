import type { MouseEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

import { useUnsavedChangesContext } from './unsavedChanges'
import { requestScrollToTop } from './useScrollToTop'

/** What every link to a section of the app (the sidebar's rows, the logo)
 * does on top of navigating. */
export function useSectionLink() {
  const unsaved = useUnsavedChangesContext()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()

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

  /** A sidebar link's handlers: the two above, then `onNavigate` (which
   * closes the phone's drawer), and the link let go of. A click's focus
   * would otherwise linger on it and keep the rail open (by
   * `:focus-within`) until something else happened to be clicked, where
   * let go of, the rail retracts as soon as the pointer leaves it too. A
   * middle click, which opens the link in a new tab, fires `auxclick`
   * rather than `click`, and needs the same. */
  function linkHandlers(to: string, onNavigate: (stays: boolean) => void) {
    return {
      onClick: (event: MouseEvent<HTMLAnchorElement>) => {
        guardLeave(event, to)
        scrollIfCurrent(to)
        // A link to the very address open goes nowhere: it only takes the
        // page back to its top, and closes the drawer it is in by going
        // back over the drawer's entry in history (see Sidebar).
        const stays = !event.defaultPrevented && to === pathname && !search
        if (stays) event.preventDefault()
        onNavigate(stays)
        event.currentTarget.blur()
      },
      onAuxClick: (event: MouseEvent<HTMLAnchorElement>) => event.currentTarget.blur(),
    }
  }

  /** Goes to a section as a click on its link does, for its keys. */
  function go(to: string) {
    if (to === pathname) {
      requestScrollToTop()
      if (search) navigate(to)
    } else {
      unsaved.requestLeave(() => navigate(to))
    }
  }

  return { guardLeave, linkHandlers, go }
}
