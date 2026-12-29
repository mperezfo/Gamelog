import { useRef, useState } from 'react'

import { igdbPage } from '../api/metadata'
import { useIgdbLinkNames } from '../hooks/useIgdbLinkNames'
import { IGDB_NOUN, type IgdbLinkSet } from '../lib/igdbLinks'
import { useMetadataCapabilities } from '../queries/useMetadata'
import { ExternalLinkIcon } from './icons'
import { IgdbLink } from './IgdbLink'
import { Popover } from './Popover'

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
        title={`IGDB ${IGDB_NOUN[kind].many}`}
        className="flex w-max max-w-[min(20rem,70vw)] flex-col p-1"
      >
        {ids.map((id) => (
          <a
            key={id}
            href={igdbPage(kind, id)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="flex items-center justify-between gap-3 rounded-control px-2 py-1.5 text-sm text-ink-muted fade-after hover:bg-hover hover:text-ink in-data-sheet:min-h-11 in-data-sheet:px-3 in-data-sheet:text-[15px]"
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
