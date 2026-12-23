import type { IgdbLinkSet } from '../lib/igdbLinks'
import { useIgdbNames, useMetadataCapabilities } from '../queries/useMetadata'

/**
 * What IGDB calls each record of links, by id: the server's copy, which
 * comes with the record and so is there at once, brought up to date by
 * asking IGDB itself once `check` is true (which also updates the copy for
 * next time). Only once per session, and only where IGDB is configured: an
 * answer that never comes, or a failure, leaves the copy as it is.
 */
export function useIgdbLinkNames(links: IgdbLinkSet, check: boolean): Map<number, string> {
  const capabilities = useMetadataCapabilities()
  const fresh = useIgdbNames(links.kind, links.ids, check && links.ids.length > 0 && Boolean(capabilities.data?.identify))
  return new Map([...links.names, ...(fresh.data ?? [])].map((record) => [record.id, record.name]))
}
