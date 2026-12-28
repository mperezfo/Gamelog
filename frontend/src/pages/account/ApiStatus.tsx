import { useHealth, useOfflineSimulated } from '../../queries/useOffline'
import { StatusBadge } from '../../components/StatusBadge'

/** The API's own health, kept where it does not interrupt anything. */
export function ApiStatus() {
  const { error, isPending } = useHealth()
  const simulated = useOfflineSimulated()

  if (isPending) return <StatusBadge tone="pending">Checking…</StatusBadge>
  if (error) {
    return <StatusBadge tone="error">{simulated ? 'Unreachable (simulated)' : 'Unreachable'}</StatusBadge>
  }
  return <StatusBadge tone="ok">Reachable</StatusBadge>
}
