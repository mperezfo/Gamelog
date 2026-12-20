/** What Identify works with: what the form holds, what IGDB's game would
 * change in it, and the choices made on the way for its companies and
 * platform. The panels are IdentifyPanel and IdentifyConfirm. */

import { foldCase } from './fuzzy'
import type { CompanyLink, NewLookup, NewPlatform, PlatformLink } from '../types/game'
import { MAX_LOOKUP_NAME, type Lookup } from '../types/lookup'
import type { CompanyMatch, GameCandidate, PlatformMatch } from '../types/metadata'

/** What the form holds right now for the fields Identify can set. */
export interface IdentifyCurrent {
  title: string
  /** yyyy-mm-dd, or empty. */
  releaseDate: string
  /** Whether the release date is TBD, with releaseDate then empty. */
  releaseDateTBD: boolean
  /** The IGDB game the form is linked to, or null. */
  igdbId: number | null
  /** The platform the form holds, by id; null for none or a pending one. */
  platformId: number | null
  /** Its name, a pending one included; empty for none. */
  platform: string
  /** Names of the developers and publishers on the form, pending ones
   * included. */
  developers: string[]
  publishers: string[]
}

/** What one role (developers or publishers) resolves to: records the library
 * already has, links to write for them, and records to create on save. */
export interface CompanyResolution {
  ids: number[]
  links: CompanyLink[]
  pending: NewLookup[]
}

/** What Apply hands back to the form: every field present replaces what the
 * form holds, and every field left out is kept. */
export interface IdentifyResult {
  /** The IGDB game picked, when it is not the one the form is linked to,
   * and its name there. */
  igdbId?: number
  igdbName?: string
  title?: string
  /** yyyy-mm-dd, the form's own date shape. */
  releaseDate?: string
  /** Makes the release date TBD. */
  releaseDateTBD?: true
  developers?: CompanyResolution
  publishers?: CompanyResolution
  platform?: PlatformResolution
}

/** What the platform resolves to: a platform the library has, with a link
 * to write when it is not linked to the IGDB platform yet, or one to create
 * on save. */
export type PlatformResolution = { id: number; link: PlatformLink | null } | { pending: NewPlatform }

/** The year IGDB has a game coming out in, when it has a date. */
export function releaseYear(candidate: GameCandidate): string | null {
  return candidate.release_date ? candidate.release_date.slice(0, 4) : null
}

/** What to do with one company from IGDB. */
export type Choice = { kind: 'existing'; id: number } | { kind: 'create' } | { kind: 'skip' }

/** A company or platform matched to a record of the library is taken as
 * that record; with no match, it is created. */
export function defaultChoice(item: CompanyMatch | PlatformMatch | undefined): Choice {
  return item?.match ? { kind: 'existing', id: item.match.id } : { kind: 'create' }
}

/** Turns the choices for one role into what the form writes on save. */
export function resolve(companies: CompanyMatch[], choices: Choice[]): CompanyResolution {
  const resolution: CompanyResolution = { ids: [], links: [], pending: [] }

  companies.forEach((company, index) => {
    const choice = choices[index]
    if (choice.kind === 'existing') {
      if (!resolution.ids.includes(choice.id)) resolution.ids.push(choice.id)
      // Already linked to that very record: nothing new to remember.
      const alreadyLinked = company.match?.reason === 'linked' && company.match.id === choice.id
      if (!alreadyLinked)
        resolution.links.push({
          id: choice.id,
          igdb_company_id: company.igdb_company_id,
          ...(company.country ? { country: company.country } : {}),
        })
    } else if (choice.kind === 'create') {
      const name = recordName(company.name)
      if (!resolution.pending.some((p) => foldCase(p.name) === foldCase(name))) {
        resolution.pending.push({
          name,
          igdb_company_id: company.igdb_company_id,
          ...(company.country ? { country: company.country } : {}),
        })
      }
    }
  })

  return resolution
}

/** IGDB's name for a company, cut to what the API takes for a new record:
 * IGDB sets no such limit, and one longer name would fail the game's whole
 * save. Cut by character rather than by UTF-16 unit, so as not to split one. */
export function recordName(name: string): string {
  return Array.from(name.trim()).slice(0, MAX_LOOKUP_NAME).join('').trim()
}

/** IGDB's platforms, those matched to a platform of the library first, by
 * how many games the library has on it, and the rest in IGDB's order. */
export function orderPlatforms(platforms: PlatformMatch[], games: ReadonlyMap<number, number>): PlatformMatch[] {
  const count = (platform: PlatformMatch) => (platform.match ? (games.get(platform.match.id) ?? 0) : -1)
  // A stable sort, so that ties keep IGDB's order.
  return [...platforms].sort((a, b) => count(b) - count(a))
}

/** The name a platform is created with: IGDB's abbreviation ("PS5") when it
 * has one, which is what a library tends to call a platform, or its name. */
export function platformName(platform: PlatformMatch): string {
  return recordName(platform.abbreviation || platform.name)
}

export function isLinkedToPlatform(record: Lookup | undefined, platform: PlatformMatch): boolean {
  return Boolean(record?.igdb_platform_ids?.includes(platform.igdb_platform_id))
}

/** Turns the choice for IGDB's platform into what the form writes on save. */
export function resolvePlatform(platform: PlatformMatch, choice: Choice, records: Lookup[]): PlatformResolution | undefined {
  if (choice.kind === 'create') {
    return { pending: { name: platformName(platform), igdb_platform_id: platform.igdb_platform_id } }
  }
  if (choice.kind !== 'existing') return undefined
  const linked = isLinkedToPlatform(
    records.find((r) => r.id === choice.id),
    platform,
  )
  return { id: choice.id, link: linked ? null : { id: choice.id, igdb_platform_id: platform.igdb_platform_id } }
}

/** Whether a resolution changes the form's platform, or, unless `valueOnly`,
 * at least links it. */
export function changesPlatform(resolution: PlatformResolution, current: number | null, valueOnly = false): boolean {
  if ('pending' in resolution) return true
  return resolution.id !== current || (!valueOnly && resolution.link !== null)
}

export function isEmpty(resolution: CompanyResolution): boolean {
  return resolution.ids.length === 0 && resolution.pending.length === 0
}
