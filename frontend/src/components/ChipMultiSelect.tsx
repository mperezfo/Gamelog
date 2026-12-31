import { useState, type KeyboardEvent } from 'react'

import { foldCase } from '../lib/fuzzy'
import { sameGenre, toggleGenre } from '../lib/genreChoice'
import { useGamesLink } from '../hooks/useGamesLink'
import type { GenreChoice } from '../types/game'
import { MAX_LOOKUP_NAME, type Lookup } from '../types/lookup'
import { Emoji } from './Emoji'
import { PlusIcon } from './icons'
import { LookupIcon } from './LookupIcon'
import { NewMark } from './NewMark'

interface ChipMultiSelectProps {
  label: string
  options: Lookup[]
  /** The genres picked, in the order they were. One the library does not have
   * comes from a name typed in the + chip, and shows marked "new" after the
   * others. It is not created until the form is saved, so a form abandoned
   * midway leaves no unused record behind. */
  chosen: GenreChoice[]
  onChange: (chosen: GenreChoice[]) => void
  /** What the + chip is for, as its tooltip ("New genre"). */
  newLabel: string
}

const CHIP = 'inline-flex items-center gap-1 rounded-control px-2 py-1 text-xs font-medium transition-colors duration-75 disabled:opacity-50'
const CHIP_ON = 'bg-accent text-accent-ink'
const CHIP_OFF = 'bg-sunken text-ink-muted enabled:hover:bg-hover enabled:hover:text-ink'

/**
 * Toggle chips for a game's genres: there are a few dozen at most, short
 * enough to scan in one go (see MultiSelectDropdown for the longer lists).
 *
 * A name typed in the + chip that the library already has, ignoring case and
 * accents, picks that record instead, so no near-duplicate is ever created
 * from here. Its icon and colour are set from the genre's own page.
 */
export function ChipMultiSelect({
  label,
  options,
  chosen,
  onChange,
  newLabel,
}: ChipMultiSelectProps) {
  // Null while the + chip is a button, the name typed while it is a field.
  const [draft, setDraft] = useState<string | null>(null)

  const isChosen = (choice: GenreChoice) => chosen.some((other) => sameGenre(other, choice))
  const toggle = (choice: GenreChoice) => onChange(toggleGenre(chosen, choice))

  function add() {
    const name = (draft ?? '').trim()
    setDraft(null)
    if (!name) return
    const folded = foldCase(name)
    const existing = options.find((option) => foldCase(option.name) === folded)
    const choice = existing ? { id: existing.id } : { name }
    if (!isChosen(choice)) toggle(choice)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Ctrl+Enter is the form's, which saves it.
    if (event.key === 'Enter' && !(event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
      // Adds the name rather than submitting the form around the chips.
      event.preventDefault()
      add()
    } else if (event.key === 'Escape') {
      // Drops the name alone, not the dialog the form is in.
      event.preventDefault()
      event.stopPropagation()
      setDraft(null)
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-medium text-ink-muted">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => (
          <Chip
            key={option.id}
            genre={option}
            active={isChosen({ id: option.id })}
            onClick={() => toggle({ id: option.id })}
          />
        ))}

        {chosen.map((item) => 'name' in item && (
          <button
            key={`new-${item.name}`}
            type="button"
            onClick={() => toggle(item)}
            data-tooltip="Created when the game is saved"
            className={[CHIP, CHIP_ON, 'animate-appear items-baseline'].join(' ')}
          >
            <Emoji value={item.name} />
            <NewMark onAccent />
          </button>
        ))}

        {draft === null ? (
          <button
            type="button"
            onClick={() => setDraft('')}
            aria-label={newLabel}
            data-tooltip={newLabel}
            className={[CHIP, CHIP_OFF, 'px-1.5'].join(' ')}
          >
            <PlusIcon className="size-3.5" />
          </button>
        ) : (
          <input
            // Opened by a press on the + chip, to type in straight away.
            autoFocus
            autoComplete="off"
            spellCheck={false}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleKeyDown}
            onBlur={add}
            maxLength={MAX_LOOKUP_NAME}
            aria-label={newLabel}
            className="w-32 rounded-control bg-field px-2 py-1 text-xs font-medium text-ink shadow-field outline-none pointer-coarse:w-40 pointer-coarse:text-base"
          />
        )}
      </div>
    </div>
  )
}

/** One genre to turn on or off, and the way to its games (see
 * useGamesLink). */
function Chip({ genre, active, onClick }: { genre: Lookup; active: boolean; onClick: () => void }) {
  const { triggerProps, menu } = useGamesLink('genres', genre)
  return (
    <>
      <button
        {...triggerProps}
        type="button"
        aria-pressed={active}
        onClick={onClick}
        className={[CHIP, active ? CHIP_ON : CHIP_OFF].join(' ')}
      >
        {genre.icon && <span aria-hidden="true"><LookupIcon value={genre.icon} color={active ? null : genre.color} /></span>}
        <Emoji value={genre.name} />
      </button>
      {menu}
    </>
  )
}
