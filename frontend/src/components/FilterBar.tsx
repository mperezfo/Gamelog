import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

import { COMMANDS } from '../commands/catalogue'
import { useCommand } from '../commands/registry'
import { useFocusReturn } from '../hooks/useFocusReturn'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { usePressToChoose } from '../hooks/usePressToChoose'
import { foldCase } from '../lib/fuzzy'
import { formatRange, parseRange, type Bound } from '../lib/range'
import { Dropdown } from './Dropdown'
import { EasedHeight } from './EasedHeight'
import { Fade } from './Fade'
import { PlusIcon, XIcon } from './icons'
import { MenuStepBack, MenuStepRow, MenuSteps } from './MenuSteps'
import { NoMatches, OptionRow, OptionSearch } from './OptionList'
import { Popover } from './Popover'

export interface FilterOption {
  value: string
  label: string
  /** Shown after the label, in the list and on the pill (see OptionRow). */
  marker?: ReactNode
}

export interface FilterField {
  key: string
  label: string
  /** `single` replaces the current value and closes the popover; `multi`
   * toggles membership in a comma-joined list and stays open, so several
   * values can be picked in one go. `range` takes a lower bound, an upper
   * one or both, each an amount in one of `options` as units (see
   * lib/range for how it is written). */
  kind: 'single' | 'multi' | 'range'
  options: FilterOption[]
  /** How the value reads on the pill, in place of its option labels. */
  summary?: (value: string) => string
  /** For a range, which of two bounds is the larger (negative when `a` is
   * smaller), since only the field knows how its units relate. */
  compare?: (a: Bound, b: Bound) => number
}

interface FilterBarProps {
  fields: FilterField[]
  /** The full filters object a page keeps in the URL; only the keys named
   * in `fields` are read, so a page can pass its whole filter state as-is. */
  values: Record<string, string>
  onChange: (key: string, value: string) => void
}

const SEARCHABLE_THRESHOLD = 6

/** The same width whatever the field, wide enough for a search box. */
const POPOVER_CLASS = 'w-60 overflow-hidden'

/** Focuses each view of a popover as it is drawn: the "+ Filter" one swaps
 * its field list for a field's values, and the button that had focus goes
 * with it, which would leave keys such as Escape with nowhere to go. A
 * function of its own, so that React calls it once per element rather than
 * on every render. */
function focusOnMount(element: HTMLElement | null) {
  element?.focus({ preventScroll: true })
}

/**
 * The keys of a filter list, its search field and its rows (`data-row`):
 * the arrows move from the field down through the rows and back up. Enter
 * picks the row it is on, or in the field the first one, and is done
 * (`onDone`, which closes the menu), while Space picks and stays, for a
 * list that takes several. A row that opens a step (`data-opens`) opens it
 * on Enter or Right instead. Where there is a step to go back to
 * (`onBack`), Left or Backspace go there, from a row or from an empty field.
 */
function handleListKeys(event: KeyboardEvent<HTMLElement>, { onBack, onDone }: { onBack?: () => void; onDone?: () => void } = {}) {
  const root = event.currentTarget
  const rows = Array.from(root.querySelectorAll<HTMLElement>('[data-row]'))
  const search = root.querySelector<HTMLInputElement>('input')
  const inSearch = event.target === search
  const index = rows.indexOf(event.target as HTMLElement)
  const back = onBack && (!inSearch || search?.value === '')

  if (event.nativeEvent.isComposing) return
  switch (event.key) {
    case 'ArrowDown':
      event.preventDefault()
      rows[inSearch ? 0 : Math.min(rows.length - 1, index + 1)]?.focus()
      break
    case 'ArrowUp':
      event.preventDefault()
      if (index <= 0 && search) search.focus()
      else rows[Math.max(0, index - 1)]?.focus()
      break
    case 'Enter': {
      const row = inSearch ? rows[0] : rows[index]
      if (!row) return
      event.preventDefault()
      row.click()
      if (!row.hasAttribute('data-opens')) onDone?.()
      break
    }
    case 'ArrowRight':
      if (inSearch || !rows[index]?.hasAttribute('data-opens')) return
      event.preventDefault()
      rows[index].click()
      break
    case 'ArrowLeft':
    case 'Backspace':
      if (!back) return
      event.preventDefault()
      onBack()
      break
  }
}

/** How a field's current value(s) read on its pill: up to two option
 * labels, then a "+N" for the rest, rather than every one spelled out. */
function valueSummary(field: FilterField, raw: string): string {
  if (field.summary) return field.summary(raw)
  const values = raw ? raw.split(',') : []
  const labels = values.map((v) => field.options.find((o) => o.value === v)?.label ?? v)
  if (labels.length <= 2) return labels.join(', ')
  return `${labels.slice(0, 2).join(', ')} +${labels.length - 2}`
}

/** The search box + scrollable option list shared by the "+ Filter" add flow
 * and an existing pill's edit popover. */
function FilterOptionList({
  field,
  value,
  onChange,
  onBack,
  onDone,
}: {
  field: FilterField
  value: string
  onChange: (value: string) => void
  /** Back to the list of fields, in the "+ Filter" menu. */
  onBack?: () => void
  /** After a pick by Enter: closes the menu. */
  onDone: () => void
}) {
  const [query, setQuery] = useState('')
  const touch = useMediaQuery('(pointer: coarse)')
  const searchable = field.options.length > SEARCHABLE_THRESHOLD
  // Not the search on a touch screen (see OptionSearch).
  const focusSearch = searchable && !touch
  const selected = field.kind === 'multi' ? (value ? value.split(',') : []) : value ? [value] : []
  const folded = foldCase(query.trim())
  const filtered = folded ? field.options.filter((o) => foldCase(o.label).includes(folded)) : field.options

  function pick(optionValue: string) {
    if (field.kind === 'single') {
      onChange(optionValue)
      return
    }
    onChange(
      selected.includes(optionValue) ? selected.filter((v) => v !== optionValue).join(',') : [...selected, optionValue].join(','),
    )
  }

  return (
    <div onKeyDown={(event) => handleListKeys(event, { onBack, onDone })}>
      {searchable && (
        <OptionSearch
          ref={focusSearch ? focusOnMount : undefined}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={`Search ${field.label.toLowerCase()}…`}
        />
      )}
      <div
        ref={focusSearch ? undefined : focusOnMount}
        tabIndex={-1}
        className="max-h-[40vh] overflow-y-auto p-1 outline-none in-data-sheet:max-h-sheet-list"
      >
        {filtered.length === 0 && <NoMatches />}
        {filtered.map((option) => {
          const active = selected.includes(option.value)
          return (
            <OptionRow
              key={option.value}
              data-row=""
              label={option.label}
              marker={option.marker}
              active={active}
              onClick={(event) => {
                pick(option.value)
                // Picked with Space, a single value is done too.
                if (field.kind === 'single' && event.detail === 0) onDone()
              }}
            />
          )
        })}
      </div>
    </div>
  )
}

/** A range field's two bounds, each an amount and a unit, either of them
 * left empty for an open end. Every change that makes a range is applied as
 * it is typed, like a pick from a list; clearing both drops the filter, the
 * way unpicking every value of a list does. Enter closes it. */
function FilterRangeEditor({
  field,
  value,
  onChange,
  onDone,
  onBack,
}: {
  field: FilterField
  value: string
  onChange: (value: string) => void
  onDone: () => void
  /** Back to the list of fields, in the "+ Filter" menu: Backspace in an
   * empty "From". */
  onBack?: () => void
}) {
  const current = parseRange(value)
  const fallbackUnit = field.options[field.options.length - 1]?.value ?? ''
  const [draft, setDraft] = useState(() => ({
    from: { amount: current?.from ? String(current.from.amount) : '', unit: current?.from?.unit ?? fallbackUnit },
    to: { amount: current?.to ? String(current.to.amount) : '', unit: current?.to?.unit ?? fallbackUnit },
  }))

  const bound = (side: { amount: string; unit: string }): Bound | null =>
    side.amount === '' ? null : { amount: Number(side.amount), unit: side.unit }
  const from = bound(draft.from)
  const to = bound(draft.to)
  // Left unapplied until it is put right.
  const backwards = Boolean(from && to && field.compare && field.compare(from, to) >= 0)

  function update(side: 'from' | 'to', patch: Partial<{ amount: string; unit: string }>) {
    const next = { ...draft, [side]: { ...draft[side], ...patch } }
    setDraft(next)
    const nextFrom = bound(next.from)
    const nextTo = bound(next.to)
    if (!nextFrom && !nextTo) {
      onChange('')
      return
    }
    if (nextFrom && nextTo && field.compare && field.compare(nextFrom, nextTo) >= 0) return
    onChange(formatRange({ from: nextFrom, to: nextTo }))
  }

  return (
    <div className="flex flex-col gap-2 p-2.5">
      {(['from', 'to'] as const).map((side) => (
        <div key={side} className="flex items-center gap-1.5">
          <span className="w-12 shrink-0 text-xs text-ink-faint">{side === 'from' ? 'From' : 'Under'}</span>
          <input
            ref={side === 'from' ? focusOnMount : undefined}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            aria-label={`${field.label}, ${side === 'from' ? 'from' : 'under'}`}
            value={draft[side].amount}
            onChange={(event) => update(side, { amount: event.target.value.replace(/\D/g, '').slice(0, 4) })}
            onKeyDown={(event) => {
              if (event.key === 'Enter') onDone()
              else if (event.key === 'Backspace' && side === 'from' && onBack && !draft.from.amount && !draft.to.amount) {
                event.preventDefault()
                onBack()
              }
            }}
            placeholder="Any"
            className="h-8 w-14 min-w-0 rounded-control bg-field px-2 text-sm text-ink tabular-nums shadow-field outline-none placeholder:text-ink-faint pointer-coarse:text-base"
          />
          <Dropdown
            aria-label={`${field.label}, ${side === 'from' ? 'from' : 'under'}, unit`}
            value={draft[side].unit}
            onChange={(unit) => update(side, { unit })}
            options={field.options}
            className="h-8 min-w-0 flex-1 rounded-control px-2 text-sm text-ink transition-colors duration-75 enabled:hover:bg-hover"
          />
        </div>
      ))}
      {backwards && <p className="text-xs text-danger">"Under" must be more than "From".</p>}
    </div>
  )
}

/** The first step of "+ Filter": the fields not in use yet, with a search
 * to narrow them, so that a filter is a few letters and Enter away. */
function FieldList({
  fields,
  focusKey,
  onPick,
}: {
  fields: FilterField[]
  /** The field just come back from, which takes focus rather than the
   * search, so that the arrows carry on from where they were. */
  focusKey: string | null
  onPick: (key: string) => void
}) {
  const [query, setQuery] = useState('')
  const touch = useMediaQuery('(pointer: coarse)')
  const folded = foldCase(query.trim())
  const shown = folded ? fields.filter((f) => foldCase(f.label).includes(folded)) : fields

  return (
    <div onKeyDown={(event) => handleListKeys(event)}>
      <OptionSearch
        ref={focusKey || touch ? undefined : focusOnMount}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search filters…"
      />
      <div className="max-h-[40vh] overflow-y-auto p-1 in-data-sheet:max-h-sheet-list">
        {shown.length === 0 && <NoMatches />}
        {shown.map((f) => (
          <MenuStepRow
            key={f.key}
            ref={f.key === focusKey ? focusOnMount : undefined}
            data-row=""
            data-opens=""
            onClick={() => onPick(f.key)}
          >
            {f.label}
          </MenuStepRow>
        ))}
      </div>
    </div>
  )
}

/** The "+ Filter" trigger: picks a not-yet-active field, then immediately
 * shows that field's value list in the same popover (a small back arrow
 * returns to the field list), Notion's own add-filter flow. The two are
 * steps of one menu (see MenuSteps): the field list is the step with no
 * key. */
function AddFilterButton({ fields, values, onChange }: FilterBarProps) {
  const [open, setOpen] = useState(false)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  // The field last gone back from, to put focus on in the list of fields.
  const [cameFrom, setCameFrom] = useState<string | null>(null)
  const anchorRef = useRef<HTMLButtonElement>(null)
  const returnFocus = useFocusReturn(open)

  // The fields not in use as the menu opens, kept while it is open: one
  // given a value on the way stays in the list, where it was, rather than
  // leaving a step that has just been gone back from.
  const inactiveKeys = fields.filter((f) => !values[f.key]).map((f) => f.key)
  const [listed, setListed] = useState({ open, keys: inactiveKeys })
  if (open !== listed.open) setListed({ open, keys: inactiveKeys })
  const inactiveFields = fields.filter((f) => listed.keys.includes(f.key))

  useCommand(COMMANDS.addFilter, { run: () => setOpen(true) })

  function close() {
    setOpen(false)
    setSelectedKey(null)
    setCameFrom(null)
  }

  /** Closes after a pick from the keyboard, focus going back to where it
   * came from (see useFocusReturn). */
  function done() {
    close()
    returnFocus(anchorRef.current)
  }

  function renderStep(key: string) {
    // Looked up from the full field list, not `inactiveFields`: picking a
    // value can make the field active mid-interaction (a single-select
    // commits immediately, a multi-select as soon as the first option is
    // toggled), which would otherwise drop it out of `inactiveFields` and
    // strand the popover with no field definition to keep rendering.
    const field = key ? fields.find((f) => f.key === key) : undefined
    if (!field) {
      if (inactiveFields.length === 0) {
        return (
          <p ref={focusOnMount} tabIndex={-1} className="px-3 py-3 text-xs text-ink-faint outline-none">
            All filters added.
          </p>
        )
      }
      return <FieldList fields={inactiveFields} focusKey={cameFrom} onPick={setSelectedKey} />
    }
    const back = () => {
      setCameFrom(field.key)
      setSelectedKey(null)
    }
    return (
      <>
        <MenuStepBack onClick={back}>{field.label}</MenuStepBack>
        {field.kind === 'range' ? (
          <FilterRangeEditor
            field={field}
            value={values[field.key] ?? ''}
            onChange={(value) => onChange(field.key, value)}
            onDone={done}
            onBack={back}
          />
        ) : (
          <FilterOptionList
            field={field}
            value={values[field.key] ?? ''}
            onChange={(value) => {
              onChange(field.key, value)
              if (field.kind === 'single') close()
            }}
            onBack={back}
            onDone={done}
          />
        )}
      </>
    )
  }

  return (
    <div className="order-2 shrink-0 sm:order-none">
      <button
        ref={anchorRef}
        type="button"
        // Closing through close(), as a click outside does, so that the
        // menu opens again on the list of fields rather than on the step it
        // was left at.
        onClick={() => (open ? close() : setOpen(true))}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="inline-flex h-9 items-center gap-1.5 rounded-control bg-sunken px-2.5 text-[13px] font-medium text-ink-muted transition-colors duration-75 hover:bg-hover hover:text-ink"
      >
        <PlusIcon className="-ml-0.5 size-3.5" />
        Filter
      </button>

      <Popover anchorRef={anchorRef} open={open} onClose={close} aria-label="Add a filter" className={POPOVER_CLASS}>
        <MenuSteps step={selectedKey ?? ''} renderStep={renderStep} />
      </Popover>
    </div>
  )
}

/** One active filter, shown as a pill: click its label to change the
 * value(s), click the × to drop the filter entirely. */
function FilterPill({
  field,
  value,
  onChange,
  onRemove,
}: {
  field: FilterField
  value: string
  onChange: (value: string) => void
  onRemove: () => void
}) {
  const [open, setOpen] = useState(false)
  const anchorRef = useRef<HTMLButtonElement>(null)
  const returnFocus = useFocusReturn(open)
  const { panelRef, triggerProps: pressProps } = usePressToChoose({
    open,
    onOpen: () => setOpen(true),
    onClose: () => setOpen(false),
  })
  // A single value's marker goes along with it onto the pill.
  const marker = field.options.find((o) => o.value === value)?.marker

  /** Closes after a pick from the keyboard (see useFocusReturn). */
  function done() {
    setOpen(false)
    returnFocus(anchorRef.current)
  }

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        // A list that takes several values stays open, so there is no press
        // to choose with.
        {...(field.kind === 'single' ? pressProps : { onClick: () => setOpen((o) => !o) })}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="flex min-w-0 items-baseline gap-1 py-1.5 text-left"
      >
        {/* The summary truncates, and never the marker after it. */}
        <span className="max-w-[220px] truncate">
          <span className="text-ink-faint">{field.label}: </span>
          <span className="font-medium text-ink">{valueSummary(field, value)}</span>
        </span>
        {marker}
      </button>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${field.label} filter`}
        // The pseudo-element stretches it to a 44px touch target.
        className="relative flex size-5 items-center justify-center rounded-full text-ink-faint transition-colors duration-75 before:absolute before:-inset-3 hover:bg-hover hover:text-ink"
      >
        <XIcon className="size-3" />
      </button>

      <Popover
        ref={panelRef}
        anchorRef={anchorRef}
        open={open}
        onClose={() => setOpen(false)}
        aria-label={`${field.label} filter`}
        title={field.label}
        className={POPOVER_CLASS}
      >
        <EasedHeight>
          {field.kind === 'range' ? (
            <FilterRangeEditor field={field} value={value} onChange={onChange} onDone={done} />
          ) : (
            <FilterOptionList
              field={field}
              value={value}
              onChange={(next) => {
                onChange(next)
                // With nothing left picked, the pill goes, and this with it.
                if (field.kind === 'single' || !next) setOpen(false)
              }}
              onDone={done}
            />
          )}
        </EasedHeight>
      </Popover>
    </>
  )
}

/**
 * Notion-style filters: a "+ Filter" button to add one, each active filter
 * as a removable pill rather than every field shown as its own always-on
 * control. Keeps the filter bar to one line until it's actually holding
 * something, which is what makes it work on a phone: see GamesPage.
 */
export function FilterBar({ fields, values, onChange }: FilterBarProps) {
  // Filters that take the place of others do so at once: with a fade, the
  // old ones would still be there next to the new.
  const active = fields.filter((field) => values[field.key]).map((field) => `${field.key}=${values[field.key]}`)
  const [last, setLast] = useState({ active, replaced: false })
  if (active.join() !== last.active.join()) {
    const replaced = active.some((filter) => !last.active.includes(filter)) && last.active.some((filter) => !active.includes(filter))
    setLast({ active, replaced })
  }

  return (
    <>
      {fields.map((field) => (
        <Fade
          key={field.key}
          instant={last.replaced}
          className="order-4 inline-flex h-9 items-center gap-0.5 rounded-control bg-sunken pr-1 pl-2.5 text-[13px] sm:order-none"
        >
          {values[field.key] && (
            <FilterPill
              field={field}
              value={values[field.key]}
              onChange={(value) => onChange(field.key, value)}
              onRemove={() => onChange(field.key, '')}
            />
          )}
        </Fade>
      ))}
      <AddFilterButton fields={fields} values={values} onChange={onChange} />
      {/* Forces everything after it onto a new line, but only up to `sm`: on
       * a phone the search box and "+ Filter" share the top row edge to
       * edge, and active pills wrap below them instead of trailing off
       * after "+ Filter" on their own line. On a wider screen this is
       * `hidden`, and pills go back to sitting between the search box and
       * "+ Filter" on the same line, per their DOM order above. */}
      <div className="order-3 basis-full sm:hidden" aria-hidden="true" />
    </>
  )
}
