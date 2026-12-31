import { useSyncExternalStore } from 'react'

import { areMarksOn, setMarks, subscribeMarks } from '../lib/pageMarks'
import { Switch } from './Switch'

/** Development only: does the same as `gamelog.hitboxes()`, for phones, which
 * have no console. */
export function ShowHitboxes() {
  const shown = useSyncExternalStore(subscribeMarks, () => areMarksOn('hitboxes'))

  return (
    <Switch checked={shown} onChange={(checked) => void setMarks('hitboxes', checked)}>
      Show the click areas
    </Switch>
  )
}
