import { errorMessage } from '../api/client'
import type { NotLoaded } from '../lib/notLoaded'

/** In place of the rows of a list that is not there yet: that it is loading,
 * once the wait shows (see appear-late), or why it could not be loaded. */
export function NotLoadedText({ reason }: { reason: NotLoaded }) {
  if (reason === 'loading') return <span className="appear-late">Loading…</span>
  return <span className="text-danger">{errorMessage(reason)}</span>
}
