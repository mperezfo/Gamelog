import { Fragment, useSyncExternalStore, type ReactNode } from 'react'

import { simulationVersion, subscribeSimulation } from '../lib/simulation'

/** Development only: remounts everything inside it when a simulation starts or
 * stops. Many components only work out what depends on the day when they mount,
 * so re-rendering them is not enough. */
export function SimulationRoot({ children }: { children: ReactNode }) {
  const version = useSyncExternalStore(subscribeSimulation, simulationVersion)
  return <Fragment key={version}>{children}</Fragment>
}
