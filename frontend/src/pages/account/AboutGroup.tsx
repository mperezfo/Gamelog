import { Link } from 'react-router-dom'

import { Section } from '../../components/Section'
import { SimulateCrash } from '../../components/SimulateCrash'
import { SimulateOffline } from '../../components/SimulateOffline'
import { SimulateScheduledBackups } from '../../components/SimulateScheduledBackups'
import { useHealth } from '../../queries/useOffline'
import { ApiStatus } from './ApiStatus'

/** What the application runs on (its version and its API), and the guide
 * to it. */
export function AboutGroup() {
  const { data: health } = useHealth()
  const version = health?.version === 'dev' ? 'Development' : health?.version

  return (
    <Section title="About">
      <dl className="grid w-fit grid-cols-[auto_auto] items-center gap-x-6 gap-y-3 text-sm">
        <dt className="text-ink-muted">Version</dt>
        <dd className="text-ink">{version ?? '…'}</dd>
        <dt className="text-ink-muted">API</dt>
        <dd className="flex items-center gap-4">
          <ApiStatus />
          <a href="/api/docs" target="_blank" rel="noopener noreferrer" className="text-xs text-accent hover:underline">
            API docs
          </a>
        </dd>
        <dt className="text-ink-muted">Help</dt>
        <dd>
          <Link to="/guide" className="text-accent hover:underline">
            User guide
          </Link>
        </dd>
      </dl>
      {import.meta.env.DEV && (
        <div className="flex flex-col items-start gap-3 border-t border-line pt-4">
          <SimulateOffline />
          <SimulateCrash />
          <SimulateScheduledBackups />
        </div>
      )}
    </Section>
  )
}
