import { useRef, useState } from 'react'

import { foldCase } from '../lib/fuzzy'
import { useFocusReturn } from '../hooks/useFocusReturn'
import { useGamesLink } from '../hooks/useGamesLink'
import { usePressToChoose } from '../hooks/usePressToChoose'
import { idsOf, sameChoice, toggleChoice } from '../lib/lookupChoice'
import { handleOptionKeys } from '../lib/optionKeys'
import type { CompanyChoice, CompanyLink } from '../types/game'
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
  /** The ones picked, in the game's order. One the library does not have
   * comes from Identify or from a name typed in the list, and shows marked
   * "new". It is not created until the form is saved, so a form abandoned
   * midway leaves no unused record behind. */
  chosen: CompanyChoice[]
  onChange: (chosen: CompanyChoice[]) => void
  placeholder: string
  /** Links to IGDB companies to write when the form is saved, from
   * Identify. A selected record with no country yet shows the one its link
   * brings, as it will once saved. */
  links: CompanyLink[]
}

/**
 * A searchable dropdown rather than a wall of chips: developers and
 * publishers can run into the hundreds (an imported library easily does),
 * where every name shown at once stops being a picker and starts being a
 * list to scroll past. Genres stay chips (see GenrePicker): there are a
 * few dozen of those at most, short enough to scan in one go.
 */
export function MultiSelectDropdown({
  kind,
  label,
  options,
  chosen,
  onChange,
  placeholder,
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
  const [chosenAtFirst] = useState(chosen)

  const selectedIds = idsOf(chosen)
  // Without those of the library until its list is in.
  const companies = chosen
    .map((choice) => ({ choice, company: 'id' in choice ? options.find(({ id }) => id === choice.id) : undefined }))
    .filter(({ choice, company }) => company || 'name' in choice)
  const trimmedQuery = query.trim()
  const foldedQuery = foldCase(trimmedQuery)
  const filtered = options.filter((o) => foldCase(o.name).includes(foldedQuery))
  // Compared the way the database compares names, ignoring case and accents:
  // a name it would take for an existing record is never offered as new.
  const exactMatch = [...options, ...chosen].some((o) => 'name' in o && foldCase(o.name) === foldedQuery)
  const canCreate = trimmedQuery !== '' && !exactMatch

  // `byKeyboard` as in Dropdown: only then does focus go back.
  function select(choice: CompanyChoice, byKeyboard: boolean) {
    onChange(toggleChoice(chosen, choice))
    // Closes rather than staying open for another pick: picking one
    // developer or publisher is the common case, and reopening for a second
    // one is one click away.
    close(byKeyboard)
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
        {companies.length === 0 && <span className="px-0.5 text-sm text-ink-faint">{placeholder}</span>}
        {companies.map(({ choice, company }) => (
          <Company
            key={'id' in choice ? choice.id : `new-${choice.name}`}
            kind={kind}
            company={company}
            name={company?.name ?? ('name' in choice ? choice.name : '')}
            country={
              'id' in choice
                ? // The record's own country always wins: saving never replaces it.
                  company?.country || links.find((link) => link.id === choice.id)?.country
                : choice.country
            }
            appears={!chosenAtFirst.some((other) => sameChoice(other, choice))}
            onRemove={() => onChange(toggleChoice(chosen, choice))}
          />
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
                onClick={(event) => select({ id: option.id }, event.detail === 0)}
              />
            ))}
            {canCreate && (
              <CreateRow name={trimmedQuery} tabIndex={-1} onClick={(event) => select({ name: trimmedQuery }, event.detail === 0)} />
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
  company,
  name,
  country,
  appears,
  onRemove,
}: {
  kind: CompanyKind
  /** None for one to create. */
  company: Lookup | undefined
  name: string
  country: string | null | undefined
  /** Picked just now, so it fades in. */
  appears: boolean
  onRemove: () => void
}) {
  const { triggerProps, menu } = useGamesLink<HTMLSpanElement>(kind, company)
  return (
    <>
      <span
        {...triggerProps}
        data-tooltip={company ? undefined : 'Created when the game is saved'}
        className={`inline-flex items-center gap-1 rounded-[4px] bg-hover px-1.5 py-0.5 text-xs font-medium text-ink ${
          appears ? 'animate-appear' : ''
        }`}
      >
        {country && <CountryFlag code={country} />}
        {/* Baseline rather than centre: small capitals centred on a line of
            lower-case text sit visibly high, while on its baseline they line
            up with the name's x-height. */}
        <span className="inline-flex items-baseline gap-1">
          <Emoji value={name} />
          {!company && <NewMark />}
        </span>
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
