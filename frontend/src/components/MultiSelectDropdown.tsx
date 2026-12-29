import { useRef, useState } from 'react'

import { foldCase } from '../lib/fuzzy'
import { useFocusReturn } from '../hooks/useFocusReturn'
import { useGamesLink } from '../hooks/useGamesLink'
import { usePressToChoose } from '../hooks/usePressToChoose'
import { handleOptionKeys } from '../lib/optionKeys'
import type { CompanyLink, NewLookup } from '../types/game'
import { MAX_LOOKUP_NAME, type CompanyKind, type Lookup } from '../types/lookup'
import { XIcon } from './icons'
import { CountryFlag } from './CountryFlag'
import { EasedHeight } from './EasedHeight'
import { Emoji } from './Emoji'
import { NewMark } from './NewMark'
import { CreateRow, NoMatches, OptionRow, OptionSearch } from './OptionList'
import { Popover } from './Popover'

interface MultiSelectDropdownProps {
  kind: CompanyKind
  label: string
  options: Lookup[]
  selectedIds: number[]
  onChange: (ids: number[]) => void
  placeholder: string
  /** Records to create when the form is saved, shown as chips marked "new"
   * next to the selected ones. */
  pending: NewLookup[]
  /** Lets the query itself become a new option when nothing matches it (a
   * developer or publisher that doesn't exist yet), added to `pending`.
   * Nothing is created until the form is saved, so a form abandoned midway
   * leaves no unused record behind. */
  onPendingChange: (pending: NewLookup[]) => void
  /** Links to IGDB companies to write when the form is saved, from
   * Identify. A selected record with no country yet shows the one its link
   * brings, as it will once saved. */
  links: CompanyLink[]
}

/**
 * A searchable dropdown rather than a wall of chips: developers and
 * publishers can run into the hundreds (an imported library easily does),
 * where every name shown at once stops being a picker and starts being a
 * list to scroll past. Genres stay chips (see ChipMultiSelect): there are a
 * few dozen of those at most, short enough to scan in one go.
 */
export function MultiSelectDropdown({
  kind,
  label,
  options,
  selectedIds,
  onChange,
  placeholder,
  pending,
  onPendingChange,
  links,
}: MultiSelectDropdownProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const triggerRef = useRef<HTMLButtonElement>(null)
  const returnFocus = useFocusReturn(open)

  function close(refocus = false) {
    setOpen(false)
    setQuery('')
    if (refocus) returnFocus(triggerRef.current)
  }

  const { panelRef, triggerProps: pressProps } = usePressToChoose({ open, onOpen: () => setOpen(true), onClose: close })
  // Only what is chosen since then fades in.
  const [chosenAtFirst] = useState(selectedIds)

  const selected = options.filter((o) => selectedIds.includes(o.id))
  const trimmedQuery = query.trim()
  const foldedQuery = foldCase(trimmedQuery)
  const filtered = options.filter((o) => foldCase(o.name).includes(foldedQuery))
  // Compared the way the database compares names, ignoring case and accents:
  // a name it would take for an existing record is never offered as new.
  const exactMatch = [...options, ...pending].some((o) => foldCase(o.name) === foldedQuery)
  const canCreate = trimmedQuery !== '' && !exactMatch

  // `byKeyboard` as in Dropdown: only then does focus go back.
  function select(id: number, byKeyboard: boolean) {
    onChange(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id])
    // Closes rather than staying open for another pick: picking one
    // developer or publisher is the common case, and reopening for a second
    // one is one click away.
    close(byKeyboard)
  }

  function remove(id: number) {
    onChange(selectedIds.filter((x) => x !== id))
  }

  function create(byKeyboard: boolean) {
    onPendingChange([...pending, { name: trimmedQuery }])
    close(byKeyboard)
  }

  function removePending(name: string) {
    onPendingChange(pending.filter((p) => p.name !== name))
  }

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-medium text-ink-muted">{label}</span>

      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        {...pressProps}
        className="flex min-h-9 w-full flex-wrap items-center gap-1 rounded-control bg-field shadow-field px-2 py-1.5 text-left disabled:opacity-50"
      >
        {selected.length === 0 && pending.length === 0 && (
          <span className="px-0.5 text-sm text-ink-faint">{placeholder}</span>
        )}
        {selected.map((option) => (
          <Company
            key={option.id}
            kind={kind}
            company={option}
            // The record's own country always wins: saving never replaces it.
            country={option.country || links.find((link) => link.id === option.id)?.country}
            appears={!chosenAtFirst.includes(option.id)}
            onRemove={() => remove(option.id)}
          />
        ))}
        {pending.map((item) => (
          <span
            key={`new-${item.name}`}
            data-tooltip="Created when the game is saved"
            className="inline-flex animate-appear items-center gap-1 rounded-[4px] bg-hover px-1.5 py-0.5 text-xs font-medium text-ink"
          >
            {item.country && <CountryFlag code={item.country} />}
            {/* Baseline rather than centre: small capitals centred on a line
                of lower-case text sit visibly high, while on its baseline
                they line up with the name's x-height. */}
            <span className="inline-flex items-baseline gap-1">
              <Emoji value={item.name} />
              <NewMark />
            </span>
            <span
              role="button"
              tabIndex={-1}
              onClick={(event) => {
                event.stopPropagation()
                removePending(item.name)
              }}
              className="text-ink-faint hover:text-ink"
            >
              <XIcon className="size-3" />
            </span>
          </span>
        ))}
      </button>

      <Popover
        ref={panelRef}
        anchorRef={triggerRef}
        open={open}
        onClose={close}
        onKeyDown={handleOptionKeys}
        aria-label={`Pick ${label.toLowerCase()}`}
        title={label}
        className="w-(--popover-anchor-width) overflow-hidden"
      >
        <OptionSearch
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // Enter picks the first one (see handleOptionKeys). Typing the
            // name of one the game already has does not take it out.
            const already = trimmedQuery !== '' && filtered[0] && selectedIds.includes(filtered[0].id)
            if (event.key !== 'Enter' || event.nativeEvent.isComposing || !already) return
            event.preventDefault()
            close(true)
          }}
          // What is typed here may become a new record's name.
          maxLength={MAX_LOOKUP_NAME}
        />
        <EasedHeight>
          <div className="max-h-52 overflow-y-auto p-1 in-data-sheet:max-h-sheet-list">
            {filtered.length === 0 && !canCreate && <NoMatches />}
            {filtered.map((option) => (
              <OptionRow
                key={option.id}
                tabIndex={-1}
                label={option.name}
                icon={option.country && <CountryFlag code={option.country} />}
                active={selectedIds.includes(option.id)}
                onClick={(event) => select(option.id, event.detail === 0)}
              />
            ))}
            {canCreate && (
              <CreateRow name={trimmedQuery} tabIndex={-1} onClick={(event) => create(event.detail === 0)} />
            )}
          </div>
        </EasedHeight>
      </Popover>
    </div>
  )
}

/** One of the companies picked, with what takes it out again, and the way to
 * its games (see useGamesLink). */
function Company({
  kind,
  appears,
  company,
  country,
  onRemove,
}: {
  kind: CompanyKind
  /** Picked just now, so it fades in. */
  appears: boolean
  company: Lookup
  country: string | null | undefined
  onRemove: () => void
}) {
  const { triggerProps, menu } = useGamesLink<HTMLSpanElement>(kind, company)
  return (
    <>
      <span
        {...triggerProps}
        className={`inline-flex items-center gap-1 rounded-[4px] bg-hover px-1.5 py-0.5 text-xs font-medium text-ink ${
          appears ? 'animate-appear' : ''
        }`}
      >
        {country && <CountryFlag code={country} />}
        <Emoji value={company.name} />
        <span
          role="button"
          tabIndex={-1}
          onClick={(event) => {
            event.stopPropagation()
            onRemove()
          }}
          className="text-ink-faint hover:text-ink"
        >
          <XIcon className="size-3" />
        </span>
      </span>
      {/* A click in the menu is not one on the field it is drawn in. */}
      <span className="contents" onClick={(event) => event.stopPropagation()}>
        {menu}
      </span>
    </>
  )
}
