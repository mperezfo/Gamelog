import { useRef, useState } from 'react'

import { igdbPage } from '../api/metadata'
import { useMetadataCapabilities } from '../queries/useMetadata'
import { useOffline } from '../queries/useOffline'
import { ChevronDownIcon, ExternalLinkIcon, SearchIcon, UnlinkIcon } from './icons'
import { Popover } from './Popover'
import { SheetAction } from './SheetAction'

interface IgdbGameMenuProps {
  /** The IGDB game. */
  id: number
  /** What IGDB calls it, when it is known. */
  name: string | null
  /** The title in the form, which Identify looks up. */
  title: string
  /** Just unlinked, and not saved yet. */
  unlinked: boolean
  onIdentify: () => void
  onUnlink: () => void
  onUndo: () => void
}

/**
 * The game's link to IGDB on a phone, under its title: a quiet line that
 * opens a sheet with everything the link is for. A linked game rarely needs
 * any of it, so none of it takes room in the form.
 *
 * Once unlinked, the line reads struck through until the game is saved, with
 * Undo beside it.
 */
export function IgdbGameMenu({ id, name, title, unlinked, onIdentify, onUnlink, onUndo }: IgdbGameMenuProps) {
  const capabilities = useMetadataCapabilities()
  const offline = useOffline()
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)

  const available = Boolean(capabilities.data?.identify)
  const noCredentials = capabilities.data && !available ? 'No credentials' : null

  function leave(run?: () => void) {
    setOpen(false)
    run?.()
  }

  return (
    <>
      {unlinked ? (
        <p className="flex h-8 items-center gap-1.5 text-[13px] text-ink-faint">
          <span className="line-through">Linked to IGDB</span>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={onUndo} className="-mx-1.5 h-full rounded-control px-1.5 text-ink-muted">
            Undo
          </button>
        </p>
      ) : (
        <button
          ref={buttonRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
          // Its text lines up with the title, and the room for a finger goes
          // around it.
          className="-mx-2 flex h-8 items-center gap-0.5 self-start rounded-control px-2 text-[13px] text-ink-faint"
        >
          Linked to IGDB
          <ChevronDownIcon className="size-3.5" />
        </button>
      )}

      <Popover
        anchorRef={buttonRef}
        open={open}
        onClose={() => setOpen(false)}
        aria-label="Link to IGDB"
        title={name ? `${name} on IGDB` : 'Linked to IGDB'}
        className="p-1 pt-0"
      >
        <SheetAction
          icon={<ExternalLinkIcon />}
          // The server finds the page, so it takes one that answers.
          href={available && !offline ? igdbPage('games', id) : undefined}
          disabled={!available || offline}
          note={noCredentials}
          onClick={() => leave()}
        >
          View on IGDB
        </SheetAction>
        <SheetAction
          icon={<SearchIcon />}
          disabled={!available || !title.trim() || offline}
          note={noCredentials ?? (title.trim() ? null : 'Needs a title')}
          onClick={() => leave(onIdentify)}
        >
          Identify again
        </SheetAction>
        <SheetAction icon={<UnlinkIcon />} disabled={offline} onClick={() => leave(onUnlink)}>
          Unlink
        </SheetAction>
      </Popover>
    </>
  )
}
