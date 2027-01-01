import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { DndContext, DragOverlay, useDraggable } from '@dnd-kit/core'

import { foldCase } from '../lib/fuzzy'
import { useChipOrder } from '../hooks/useChipOrder'
import { useContextMenu } from '../hooks/useContextMenu'
import { useFocusReturn } from '../hooks/useFocusReturn'
import { useGamesLink } from '../hooks/useGamesLink'
import { usePressToChoose } from '../hooks/usePressToChoose'
import { idsOf, sameChoice, toggleChoice } from '../lib/lookupChoice'
import { EASE_MOVE, MOVE_MS } from '../lib/motion'
import type { NotLoaded } from '../lib/notLoaded'
import { handleOptionKeys } from '../lib/optionKeys'
import { useOffline } from '../queries/useOffline'
import type { CompanyChoice, CompanyLink } from '../types/game'
import { MAX_LOOKUP_NAME, type CompanyKind, type Lookup } from '../types/lookup'
import { MoveFirstIcon, XIcon } from './icons'
import { ContextMenu, MenuItem } from './ContextMenu'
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
  /** Why the options are not there yet, if so: until they are, nothing is
   * offered as new. */
  notLoaded?: NotLoaded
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
  notLoaded,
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
  const companies = new Map(
    chosen.flatMap((choice): [string, ChosenCompany][] => {
      if (!('id' in choice)) return [[`new-${choice.name}`, { choice, name: choice.name, country: choice.country }]]
      const record = options.find(({ id }) => id === choice.id)
      // Not in the list, which may be on its way.
      if (!record) return []
      // The record's own country always wins: saving never replaces it.
      const country = record.country || links.find((link) => link.id === choice.id)?.country
      return [[String(choice.id), { choice, record, name: record.name, country }]]
    }),
  )
  const keys = [...companies.keys()]
  const order = useChipOrder({
    boxRef: triggerRef,
    keys,
    onOrder: (ordered) => {
      const shown = ordered.map((key) => companies.get(key)!.choice)
      onChange([...shown, ...chosen.filter((choice) => !shown.includes(choice))])
    },
  })
  const movable = useOffline() ? false : keys.length > 1
  const held = order.held !== null && companies.get(order.held)
  const marked = order.marked !== null && companies.get(order.marked)
  const trimmedQuery = query.trim()
  const foldedQuery = foldCase(trimmedQuery)
  const filtered = options.filter((o) => foldCase(o.name).includes(foldedQuery))
  // Compared the way the database compares names, ignoring case and accents:
  // a name it would take for an existing record is never offered as new.
  const exactMatch = [...options, ...chosen].some((o) => 'name' in o && foldCase(o.name) === foldedQuery)
  const canCreate = trimmedQuery !== '' && !exactMatch && !notLoaded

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

      <DndContext sensors={order.sensors} autoScroll={false} accessibility={{ announcements: SILENT }} {...order.dragProps}>
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          {...pressProps}
          {...order.keyProps}
          className="relative flex min-h-9 w-full flex-wrap items-center gap-1 rounded-control bg-field shadow-field px-2 py-1.5 text-left disabled:opacity-50"
        >
          {keys.length === 0 && <span className="px-0.5 text-sm text-ink-faint">{placeholder}</span>}
          {order.shown.map((key) => {
            const company = companies.get(key)!
            return (
              <Company
                key={key}
                id={key}
                kind={kind}
                company={company}
                appears={!chosenAtFirst.some((other) => sameChoice(other, company.choice))}
                movable={movable}
                held={key === order.held}
                marked={key === order.marked}
                onMoveFirst={movable && key !== keys[0] ? () => order.moveFirst(key) : undefined}
                onRemove={() => onChange(toggleChoice(chosen, company.choice))}
              />
            )
          })}
        </button>
        {createPortal(
          <DragOverlay dropAnimation={{ duration: MOVE_MS, easing: EASE_MOVE }}>
            {held && (
              // Over the field's own colour, as the chip's lets through what is under it.
              <span className="flex cursor-grabbing rounded-[4px] bg-field shadow-thumb *:pointer-events-none">
                <span className={CHIP}>
                  <CompanyName company={held} />
                  <XIcon className="size-3 text-ink-faint" />
                </span>
              </span>
            )}
          </DragOverlay>,
          document.body,
        )}
      </DndContext>
      <span role="status" className="sr-only">
        {marked && `${marked.name}, ${keys.indexOf(order.marked!) + 1} of ${keys.length}`}
      </span>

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
            {filtered.length === 0 && !canCreate && <NoMatches notLoaded={notLoaded} />}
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

const CHIP = 'inline-flex items-center gap-1 rounded-[4px] bg-hover px-1.5 py-0.5 text-xs font-medium text-ink'

/** What dnd-kit would say of a drag, to a screen reader that cannot start
 * one: the arrow keys have a text of their own. */
const SILENT = {
  onDragStart: () => undefined,
  onDragOver: () => undefined,
  onDragEnd: () => undefined,
  onDragCancel: () => undefined,
}

/** One of the companies picked, as it shows. */
interface ChosenCompany {
  choice: CompanyChoice
  /** None for one to create. */
  record?: Lookup
  name: string
  country: string | null | undefined
}

function CompanyName({ company: { record, name, country } }: { company: ChosenCompany }) {
  return (
    <>
      {country && <CountryFlag code={country} />}
      {/* Baseline rather than centre: small capitals centred on a line of
          lower-case text sit visibly high, while on its baseline they line
          up with the name's x-height. */}
      <span className="inline-flex items-baseline gap-1">
        <Emoji value={name} />
        {!record && <NewMark />}
      </span>
    </>
  )
}

/** One of the companies picked, with what takes it out again, the way to its
 * games (see useGamesLink) and the ways to move it (see useChipOrder). */
function Company({
  id,
  kind,
  company,
  appears,
  movable,
  held,
  marked,
  onMoveFirst,
  onRemove,
}: {
  id: string
  kind: CompanyKind
  company: ChosenCompany
  /** Picked just now, so it fades in. */
  appears: boolean
  movable: boolean
  held: boolean
  marked: boolean
  /** None for the first. */
  onMoveFirst?: () => void
  onRemove: () => void
}) {
  const { record, name } = company
  const { setNodeRef, listeners } = useDraggable({ id, disabled: !movable })
  // Once: moving it would start the fade again.
  const [fades, setFades] = useState(appears)
  const moveFirst = onMoveFirst && (
    <MenuItem icon={<MoveFirstIcon />} onSelect={onMoveFirst}>
      Move to the front
    </MenuItem>
  )
  const link = useGamesLink<HTMLSpanElement>(kind, record, { extra: moveFirst })
  // One to create has no games to go to: only its place to change.
  const own = useContextMenu<HTMLSpanElement>()
  const { triggerProps, menu } = record
    ? link
    : {
        triggerProps: moveFirst ? own.triggerProps : {},
        menu: moveFirst && (
          <ContextMenu menu={own.menu} label={name}>
            {moveFirst}
          </ContextMenu>
        ),
      }

  return (
    <>
      <span
        ref={setNodeRef}
        data-chip={id}
        data-drag={movable ? '' : undefined}
        onMouseDown={(event) => {
          const removes = (event.target as Element).closest('[role="button"]')
          if (event.button === 0 && !removes) listeners?.onMouseDown(event)
        }}
        // The others make room for it.
        className={`inline-flex ${held ? 'invisible' : ''}`}
      >
        <span
          {...triggerProps}
          data-tooltip={record ? undefined : 'Created when the game is saved'}
          onAnimationEnd={() => setFades(false)}
          className={`${CHIP} ${fades ? 'animate-appear' : ''} ${marked ? 'ring-2 ring-accent' : ''}`}
        >
          <CompanyName company={company} />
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
      </span>
      {/* A click in the menu is not one on the field it is drawn in. */}
      <span className="contents" onClick={(event) => event.stopPropagation()}>
        {menu}
      </span>
    </>
  )
}
