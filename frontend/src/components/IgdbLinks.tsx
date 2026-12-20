import { useRef, useState } from 'react'

import { igdbPage } from '../api/metadata'
import { useIgdbNames, useMetadataCapabilities } from '../queries/useMetadata'
import type { Lookup, LookupKind } from '../types/lookup'
import type { IgdbNamed } from '../types/metadata'
import { ExternalLinkIcon } from './icons'
import { IgdbLink } from './IgdbLink'
import { Popover } from './Popover'

/** The IGDB records a developer, publisher or platform is linked to, what
 * kind they are, and the names the server has for them. Genres have none. */
export function igdbLinksOf(kind: LookupKind, item: Lookup): IgdbLinkSet {
  const names = item.igdb_names ?? []
  if (kind === 'platforms') return { kind: 'platforms', ids: item.igdb_platform_ids ?? [], names }
  if (kind === 'genres') return NO_IGDB_LINKS
  return { kind: 'companies', ids: item.igdb_company_ids ?? [], names }
}

type IgdbLinkKind = 'companies' | 'platforms'

export interface IgdbLinkSet {
  kind: IgdbLinkKind
  ids: number[]
  names: IgdbNamed[]
}

export const NO_IGDB_LINKS: IgdbLinkSet = { kind: 'companies', ids: [], names: [] }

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

/** One IGDB record of a kind, for the copy around the links. */
export const IGDB_NOUN: Record<IgdbLinkKind, { one: string; many: string }> = {
  companies: { one: 'company', many: 'companies' },
  platforms: { one: 'platform', many: 'platforms' },
}

/**
 * The IGDB link of a row in the list. It opens a small menu naming the IGDB
 * records the row is linked to as IGDB does, even when there is only one:
 * the name says which record the link goes to before it is followed. One
 * standing for several (Nintendo and its EPD groups, say, or a "VR"
 * platform) says how many next to its glyph, so that it shows in the list at
 * a glance.
 */
export function IgdbLinks({ links }: { links: IgdbLinkSet }) {
  const { kind, ids } = links
  const capabilities = useMetadataCapabilities()
  const [open, setOpen] = useState(false)
  // Checked against IGDB as soon as the pointer or the focus reaches the
  // glyph, so that a name IGDB has changed is usually corrected before the
  // menu opens.
  const [wanted, setWanted] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const names = useIgdbLinkNames(links, wanted || open)
  const count = ids.length > 1 && (
    <span aria-hidden="true" className="-mt-0.5 ml-px text-[9px] leading-none font-medium tabular-nums">
      {ids.length}
    </span>
  )

  if (!capabilities.data?.identify) {
    return (
      <span className="inline-flex shrink-0 items-start text-ink-faint">
        <IgdbLink kind={kind} id={ids[0]} name={ids.length === 1 ? names.get(ids[0]) : undefined} />
        {count}
      </span>
    )
  }

  // One link is named, as everywhere else an IGDB link shows; several are
  // counted, and named in the menu.
  const name = ids.length === 1 ? names.get(ids[0]) : undefined
  const label = name
    ? `${name} on IGDB`
    : ids.length === 1
      ? 'Linked to IGDB'
      : `Linked to ${ids.length} IGDB ${IGDB_NOUN[kind].many}`

  return (
    <span className="inline-flex shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        onPointerEnter={() => setWanted(true)}
        onFocus={() => setWanted(true)}
        data-tooltip={label}
        aria-label={label}
        aria-expanded={open}
        className="inline-flex items-start text-ink-faint transition-colors duration-75 hover:text-ink"
      >
        <ExternalLinkIcon className="size-3" />
        {count}
      </button>
      <Popover
        anchorRef={triggerRef}
        open={open}
        onClose={() => setOpen(false)}
        aria-label={`IGDB ${IGDB_NOUN[kind].many}`}
        className="flex w-max max-w-[min(20rem,70vw)] flex-col p-1"
      >
        {ids.map((id) => (
          <a
            key={id}
            href={igdbPage(kind, id)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="flex items-center justify-between gap-3 rounded-control px-2 py-1.5 text-sm text-ink-muted transition-colors duration-75 hover:bg-hover hover:text-ink"
          >
            <span className="truncate">
              {names.get(id) ?? `${IGDB_NOUN[kind].one} ${id}`}
            </span>
            <ExternalLinkIcon className="size-3 shrink-0 text-ink-faint" />
          </a>
        ))}
      </Popover>
    </span>
  )
}
