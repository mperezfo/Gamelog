import { useSyncExternalStore } from 'react'

import {
  getSimulatedBackups,
  setSimulatedBackups,
  SIMULATED_BACKUPS,
  subscribeSimulatedBackups,
} from '../lib/simulatedBackups'
import { Dropdown } from './Dropdown'

/** Development only: shows the scheduled backups in any state they can be
 * in (on the Backups page and in the Account list), without setting the
 * server up for each. */
export function SimulateScheduledBackups() {
  const simulated = useSyncExternalStore(subscribeSimulatedBackups, getSimulatedBackups)

  return (
    <div className="flex items-center gap-1 text-xs text-ink-muted">
      {/* A plain caption rather than a <label>: a label passes its hover
          and clicks on to the control it names. */}
      <span aria-hidden className="mr-1">
        Simulate scheduled backups:
      </span>
      <Dropdown
        aria-label="Simulate scheduled backups"
        value={simulated}
        onChange={setSimulatedBackups}
        options={SIMULATED_BACKUPS}
        className="h-7 rounded-control px-2 text-xs text-ink transition-colors duration-75 hover:bg-hover"
      />
    </div>
  )
}
