import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'

import { useUnsavedChanges } from '../hooks/unsavedChanges'
import { useCreateLookup, useUpdateLookup } from '../queries/useLookups'
import { useOffline } from '../queries/useOffline'
import { isCompanyKind, MAX_LOOKUP_NAME, type Lookup, type LookupKind } from '../types/lookup'
import { Button } from './Button'
import { ColorField } from './ColorField'
import { CountryField } from './CountryField'
import { Field } from './Field'
import { IconField } from './IconField'
import { IgdbLink } from './IgdbLink'
import { useIgdbLinkNames } from '../hooks/useIgdbLinkNames'
import { IGDB_NOUN, NO_IGDB_LINKS, igdbLinksOf } from '../lib/igdbLinks'
import { XIcon } from './icons'
import { ErrorNotice } from './Notice'

export function LookupForm({
  kind,
  item,
  onDone,
  onCancel,
  onDirtyChange,
  prompt,
  inSheet = false,
}: {
  kind: LookupKind
  item?: Lookup
  /** Saved: the form closes. */
  onDone: () => void
  /** Cancel or Escape: the page closes the form, or asks first (see
   * LookupPage's switchTo). */
  onCancel: () => void
  /** Reports whether the form holds changes, and that it holds none once it
   * is gone. */
  onDirtyChange: (dirty: boolean) => void
  /** The page's question before discarding the changes, in place of the
   * action row. */
  prompt: ReactNode
  /** In a phone's sheet, which has its own ways to close it. */
  inSheet?: boolean
}) {
  const [name, setName] = useState(item?.name ?? '')
  const [icon, setIcon] = useState(item?.icon ?? '')
  const [country, setCountry] = useState(item?.country ?? '')
  // A platform or a genre's icon with none is drawn in the theme's own grey.
  const savedColor = item?.color ?? ''
  const [color, setColor] = useState(savedColor)
  const links = item ? igdbLinksOf(kind, item) : NO_IGDB_LINKS
  // IGDB links to forget on Save, struck through until then.
  const [unlinking, setUnlinking] = useState<number[]>([])
  const actionsRef = useRef<HTMLDivElement>(null)

  // A form opened and left as it was is as disposable as no form at all.
  const dirty =
    name !== (item?.name ?? '') ||
    icon !== (item?.icon ?? '') ||
    country !== (item?.country ?? '') ||
    color !== savedColor ||
    unlinking.length > 0
  useUnsavedChanges(dirty, onDirtyChange)

  // The question can come from a button far from the form (New, at the top
  // of a long list), so it is brought into view.
  const asking = Boolean(prompt)
  useEffect(() => {
    if (asking) actionsRef.current?.scrollIntoView({ block: 'nearest' })
  }, [asking])

  const create = useCreateLookup(kind)
  const update = useUpdateLookup(kind)
  const saving = create.isPending || update.isPending
  const error = create.error ?? update.error
  const offline = useOffline()

  // What IGDB calls each linked record, for the tooltip of its id, since
  // the id alone says nothing about which record it is. Checked against
  // IGDB as the form opens.
  const igdbNames = useIgdbLinkNames(links, true)

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    const input = isCompanyKind(kind)
      ? { name: name.trim(), country: country || null }
      : kind === 'platforms'
        ? { name: name.trim(), color: color || null }
        : { name: name.trim(), icon: icon.trim() || null, color: color || null }

    if (item) {
      update.mutate({ id: item.id, input, unlink: unlinking }, { onSuccess: onDone })
    } else {
      create.mutate(input, { onSuccess: onDone })
    }
  }

  return (
    <form
      onSubmit={submit}
      // An Escape in one of the form's own popovers (country, emoji, colour)
      // closes that popover alone, and never gets here.
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
        event.preventDefault()
        onCancel()
      }}
      className={inSheet ? 'flex flex-col gap-5 px-4 pt-1 pb-4' : 'flex flex-col gap-3 sm:max-w-[360px]'}
    >
      <div className="flex gap-3">
        <Field
          label="Name"
          value={name}
          spellCheck={false}
          onChange={(event) => setName(event.target.value)}
          // An existing one may be opened for its icon or its country, which
          // the keyboard would only be in the way of.
          autoFocus={!inSheet || !item}
          required
          maxLength={MAX_LOOKUP_NAME}
          className="flex-1"
        />
        {kind === 'platforms' ? (
          <ColorField label="Colour" value={color} onChange={setColor} name={name} />
        ) : isCompanyKind(kind) ? (
          <CountryField label="Country" value={country} onChange={setCountry} />
        ) : (
          // Only one of the app's icons takes a colour: an emoji has its own. The
          // colour picked stays in the form while an emoji is chosen, and
          // comes back with an icon.
          <IconField label="Icon" value={icon} color={color} onChange={setIcon} onColorChange={setColor} />
        )}
      </div>
      {item && kind !== 'genres' && (
        // A link is made, or moved, from a game's Identify: here it can only
        // be dropped, on Save like the rest of the form.
        //
        // Inline rather than a flex row, so that the ids read as part of the
        // sentence. Each id is a small pill, like the filter pills on Games,
        // so that its × plainly belongs to it.
        <p className="text-xs leading-relaxed text-ink-faint">
          {links.ids.length > 0 ? (
            <>
              Linked to IGDB as {links.ids.length === 1 ? IGDB_NOUN[links.kind].one : IGDB_NOUN[links.kind].many}
              {links.ids.map((id) => {
                const dropped = unlinking.includes(id)
                return (
                  <Fragment key={id}>
                    {' '}
                    <span className="inline-flex h-[18px] items-center rounded-control bg-sunken pr-px pl-1 leading-[14px]">
                      {dropped ? (
                        <s className="tabular-nums decoration-ink-faint">{id}</s>
                      ) : (
                        <IgdbLink
                          kind={links.kind}
                          id={id}
                          name={igdbNames.get(id)}
                          className="text-ink-muted tabular-nums [&_svg]:-translate-y-px"
                        >
                          {id}
                        </IgdbLink>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setUnlinking((current) => (dropped ? current.filter((x) => x !== id) : [...current, id]))
                        }
                        data-tooltip={dropped ? 'Keep this link' : 'Unlink when saved'}
                        aria-label={dropped ? `Keep the link to ${id}` : `Unlink from ${id}`}
                        className={`flex h-3.5 items-center justify-center rounded-full transition-colors duration-75 hover:bg-hover hover:text-ink ${dropped ? 'px-1' : 'w-3.5'}`}
                      >
                        {dropped ? 'Undo' : <XIcon className="size-2.5" />}
                      </button>
                    </span>
                  </Fragment>
                )
              })}
            </>
          ) : (
            'Not linked to IGDB'
          )}
        </p>
      )}
      <ErrorNotice error={error} />
      {/* Clear of the sticky search box when scrolled to. */}
      <div ref={actionsRef} className="scroll-mt-16">
        {prompt || (
          <div className="flex gap-2">
            <Button
              type="submit"
              variant="primary"
              pending={saving}
              disabled={offline || !name.trim() || (inSheet && !dirty)}
              className={inSheet ? 'h-11 flex-1 text-[15px]' : ''}
            >
              {item ? 'Save' : 'Create'}
            </Button>
            {!inSheet && <Button onClick={onCancel}>Cancel</Button>}
          </div>
        )}
      </div>
    </form>
  )
}
