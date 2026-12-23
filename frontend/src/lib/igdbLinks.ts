import type { Lookup, LookupKind } from '../types/lookup'
import type { IgdbNamed } from '../types/metadata'

/** The IGDB records a developer, publisher or platform is linked to, what
 * kind they are, and the names the server has for them. Genres have none. */
export function igdbLinksOf(kind: LookupKind, item: Lookup): IgdbLinkSet {
  const names = item.igdb_names ?? []
  if (kind === 'platforms') return { kind: 'platforms', ids: item.igdb_platform_ids ?? [], names }
  if (kind === 'genres') return NO_IGDB_LINKS
  return { kind: 'companies', ids: item.igdb_company_ids ?? [], names }
}

export type IgdbLinkKind = 'companies' | 'platforms'

export interface IgdbLinkSet {
  kind: IgdbLinkKind
  ids: number[]
  names: IgdbNamed[]
}

export const NO_IGDB_LINKS: IgdbLinkSet = { kind: 'companies', ids: [], names: [] }

/** One IGDB record of a kind, for the copy around the links. */
export const IGDB_NOUN: Record<IgdbLinkKind, { one: string; many: string }> = {
  companies: { one: 'company', many: 'companies' },
  platforms: { one: 'platform', many: 'platforms' },
}
