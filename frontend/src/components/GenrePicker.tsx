import { memo, useMemo, useRef, useState, type KeyboardEvent } from 'react'

import { useGamesLink } from '../hooks/useGamesLink'
import { foldCase } from '../lib/fuzzy'
import { compareNames } from '../lib/gameSort'
import { sameChoice, toggleChoice } from '../lib/lookupChoice'
import type { NotLoaded } from '../lib/notLoaded'
import { useGames } from '../queries/useGames'
import { useOffline } from '../queries/useOffline'
import type { Game, GenreChoice } from '../types/game'
import { MAX_LOOKUP_NAME, type Lookup } from '../types/lookup'
import { CHIP, ChipRows } from './ChipRows'
import { MenuItem } from './ContextMenu'
import { Emoji } from './Emoji'
import { PlusIcon, StarIcon } from './icons'
import { LookupIcon } from './LookupIcon'
import { NewMark } from './NewMark'
import { NotLoadedText } from './NotLoadedText'

interface GenrePickerProps {
  options: Lookup[]
  /** Why the options are not there yet, if so: until they are, nothing is
   * offered as new. */
  notLoaded?: NotLoaded
  /** The genres picked, the main one first. One the library does not have
   * comes from a name typed in the field, and shows marked "new". It is not
   * created until the form is saved, so a form abandoned midway leaves no
   * unused record behind. */
  chosen: GenreChoice[]
  onChange: (chosen: GenreChoice[]) => void
}

/** A genre as a chip: one of the library's, or one to create. */
interface Item {
  key: string
  name: string
  choice: GenreChoice
  genre?: Lookup
}

const FIND = 'Find or create a genre'
/** The + chip, and the field it grows into. */
const PLUS_WIDTH = 26
const FIELD_WIDTH = 136

/**
 * A game's genres, as chips to turn on and off: there are a few dozen at
 * most, short enough to scan in one go (see MultiSelectDropdown for the
 * longer lists). Two rows of them show, those the game has and then the most
 * used, and "Show all" has the rest.
 *
 * The first one picked is the main one, in solid blue. The star on any other
 * puts it in its place, and so does its menu.
 *
 * The + is a field to find one by its name, among the chips themselves. A
 * name the library does not have can be created; one it has, ignoring case
 * and accents, is never offered again as new. An icon and a colour are set
 * from the genre's own page.
 */
export const GenrePicker = memo(function GenrePicker({ options, notLoaded, chosen, onChange }: GenrePickerProps) {
  const games = useGames().data
  const offline = useOffline()
  // Null while the + is a button, what is typed while it is a field.
  const [draft, setDraft] = useState<string | null>(null)
  // Which of the chips found Enter picks, moved with the arrows.
  const [cursor, setCursor] = useState(0)
  const [open, setOpen] = useState(false)
  // What goes first: the genres the game had as the form opened, or as the
  // chips folded back. Picking one never moves the others.
  const [first, setFirst] = useState(chosen)
  const areaRef = useRef<HTMLDivElement>(null)
  // How tall the chips were before there was anything typed.
  const [height, setHeight] = useState<number>()

  const uses = useMemo(() => countUses(games ?? []), [games])
  const items = useMemo(() => {
    const isIn = (list: GenreChoice[], choice: GenreChoice) => list.some((other) => sameChoice(other, choice))
    const toItems = (choice: GenreChoice): Item[] => {
      if ('name' in choice) return [{ key: `new:${foldCase(choice.name)}`, name: choice.name, choice }]
      return options.filter(({ id }) => id === choice.id).map(itemOf)
    }
    const leading = first.filter((choice) => 'id' in choice || isIn(chosen, choice))
    const created = chosen.filter((choice) => 'name' in choice && !isIn(leading, choice))
    const rest = options.filter(({ id }) => !isIn(first, { id }))
    rest.sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0) || compareNames(a.name, b.name))
    return [...leading.flatMap(toItems), ...created.flatMap(toItems), ...rest.map(itemOf)]
  }, [options, chosen, first, uses])

  const typing = draft !== null
  const lead = typing ? FIELD_WIDTH : PLUS_WIDTH
  const name = (draft ?? '').trim()
  const found = useMemo(() => find(items, name), [items, name])
  const creates = name !== '' && !notLoaded && !found.some((item) => foldCase(item.name) === foldCase(name))
  const target = name ? found[cursor] : undefined
  const isChosen = (choice: GenreChoice) => chosen.some((other) => sameChoice(other, choice))

  function type(value: string) {
    // The chips keep their room, so that what is under them stays put.
    if (!name && value.trim()) setHeight(areaRef.current?.offsetHeight)
    setDraft(value)
    setCursor(0)
  }
  function close() {
    setDraft(null)
    setCursor(0)
  }
  function toggle(choice: GenreChoice) {
    onChange(toggleChoice(chosen, choice))
    // Open still, for the next one.
    if (name) type('')
  }
  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const results = found.length + (creates ? 1 : 0)
    // Ctrl+Enter is the form's, which saves it.
    if (event.key === 'Enter' && !(event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
      // Rather than submitting the form around the chips.
      event.preventDefault()
      if (target) toggle(target.choice)
      else if (creates) toggle({ name })
      // Nothing to pick: done with the field. Letting go of the focus closes
      // it, and Tab goes on from there. Not before the genres are there, as
      // what is typed may be one of them.
      else if (!notLoaded) event.currentTarget.blur()
    } else if (name && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      setCursor((cursor + (event.key === 'ArrowDown' ? 1 : -1) + results) % results)
    } else if (event.key === 'Escape') {
      // Closes the field alone, not the dialog the form is in.
      event.preventDefault()
      event.stopPropagation()
      event.currentTarget.blur()
    }
  }

  return (
    <div
      className="flex flex-col gap-1.5"
      // A press outside the field closes it, as it takes the focus. One on a
      // chip does so once it is done, for the chip not to move from under the
      // pointer, and not at all on one that was found by typing.
      onMouseDown={(event) => {
        const pressed = event.target as Element
        if (typing && pressed.tagName !== 'INPUT' && pressed.closest('[data-chip], [data-field]')) event.preventDefault()
      }}
      onClick={(event) => {
        const chip = (event.target as Element).closest<HTMLElement>('[data-chip]')
        if (typing && !name && chip) (chip.querySelector('button') ?? chip).focus({ preventScroll: true })
      }}
    >
      <span className="text-[13px] font-medium text-ink-muted">Genres</span>
      <div ref={areaRef} className="relative" style={name ? { minHeight: height } : undefined}>
        {/* One box that is the + and then the field, for one to grow into the
            other, over the room the chips leave for it. */}
        <span
          data-field=""
          className={[
            'absolute top-0 left-0 flex h-6 items-center gap-1 overflow-hidden rounded-control bg-sunken px-1.5 text-xs font-medium',
            'transition-[width,background-color] duration-200 ease-(--ease-move) motion-reduce:transition-none',
            typing
              ? 'text-ink-faint'
              : 'text-ink-muted has-disabled:opacity-50 has-enabled:hover:bg-hover has-enabled:hover:text-ink',
          ].join(' ')}
          style={{ width: lead }}
        >
          {typing ? (
            <>
              <PlusIcon className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1">
                <input
                  // Opened by a press on the +, to type in straight away.
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Find or create"
                  value={draft}
                  onChange={(event) => type(event.target.value)}
                  onKeyDown={handleKeyDown}
                  onBlur={close}
                  maxLength={MAX_LOOKUP_NAME}
                  aria-label={FIND}
                  // On a touch screen the text is 16px, below which Safari zooms
                  // in on focus, and shrunk to look like the 12px of the
                  // genres. The input is wider to make up for it.
                  className="block w-full bg-transparent text-xs font-medium text-ink outline-none placeholder:font-normal placeholder:text-ink-faint pointer-coarse:w-4/3 pointer-coarse:origin-left pointer-coarse:scale-75 pointer-coarse:text-base"
                />
              </span>
            </>
          ) : (
            <button
              type="button"
              onClick={() => type('')}
              aria-label={FIND}
              data-tooltip={FIND}
              // As large as the box, for its edges to be pressed too, and
              // with its focus ring inside, where the box does not cut it.
              className="-mx-1.5 flex h-full flex-1 items-center rounded-control px-1.5 focus-visible:-outline-offset-2"
            >
              <PlusIcon className="size-3.5 shrink-0" />
            </button>
          )}
        </span>
        <ChipRows
          items={name ? found : items}
          keeps={(item) => isChosen(item.choice)}
          folds={!name}
          open={open}
          onToggle={() => {
            if (open) setFirst(chosen)
            setOpen(!open)
          }}
          lead={lead}
          // Without chips, no room has to be kept for the field to grow.
          widestLead={notLoaded ? lead : FIELD_WIDTH}
          chip={(item, spare) => (
            <Chip
              key={item.key}
              item={item}
              spare={spare}
              on={isChosen(item.choice)}
              main={chosen.length > 0 && sameChoice(chosen[0], item.choice)}
              several={chosen.length > 1}
              locked={offline}
              target={item === target}
              onClick={() => toggle(item.choice)}
              onMakeMain={() => onChange([item.choice, ...chosen.filter((other) => !sameChoice(other, item.choice))])}
            />
          )}
        >
          {notLoaded && (
            <span role="status" className="py-1 text-xs text-ink-faint">
              <NotLoadedText reason={notLoaded} />
            </span>
          )}
          {creates && (
            <button
              type="button"
              data-chip="create"
              onClick={() => toggle({ name })}
              className={`${CHIP} transition-colors duration-75 ${target ? 'text-accent hover:bg-accent-soft' : MARKED.off}`}
            >
              <PlusIcon className="-ml-0.5 size-3.5" />
              <span>
                Create “<Emoji value={name} />”
              </span>
            </button>
          )}
        </ChipRows>
        {/* What Enter would do, for a screen reader: the chip is only
            darker. */}
        <span role="status" className="sr-only">
          {target ? `${isChosen(target.choice) ? 'Remove ' : ''}${target.name}` : creates ? `Create ${name}` : ''}
        </span>
      </div>
    </div>
  )
})

const itemOf = (genre: Lookup): Item => ({ key: String(genre.id), name: genre.name, choice: { id: genre.id }, genre })

/** Those with this in their name: the one named so, then those that start
 * so, and then the rest, each in the order they were. */
function find(items: Item[], name: string): Item[] {
  const typed = foldCase(name)
  if (!typed) return []
  const ranks: Item[][] = [[], [], []]
  for (const item of items) {
    const at = foldCase(item.name)
    if (at.includes(typed)) ranks[at === typed ? 0 : at.startsWith(typed) ? 1 : 2].push(item)
  }
  return ranks.flat()
}

/** In how many games each genre is. */
function countUses(games: Game[]): Map<number, number> {
  const uses = new Map<number, number>()
  for (const game of games) for (const { id } of game.genres ?? []) uses.set(id, (uses.get(id) ?? 0) + 1)
  return uses
}

interface ChipProps {
  item: Item
  /** Pixels left free after it. */
  spare: number
  on: boolean
  main: boolean
  /** Whether the game has several, for only then is one of them the main. */
  several: boolean
  /** Whether nothing can be changed, as offline. */
  locked: boolean
  /** Whether Enter picks it. */
  target: boolean
  onClick: () => void
  onMakeMain: () => void
}

const FADE = 'transition-opacity duration-160 ease-in-out'

/** A genre that is no longer the main one, and its star: the blue fades,
 * while the new one has it at once. The name changes colour with the chip half
 * way: were it to fade too, there is a moment when both are the same blue. */
const HANDS_OVER = '[transition:background-color_280ms_ease-in-out,color_0s_140ms]'

const COLOURS = {
  main: 'bg-accent text-accent-ink',
  on: 'bg-accent-soft text-accent',
  off: 'bg-sunken text-ink-muted enabled:hover:bg-hover enabled:hover:text-ink',
}

/** The one Enter picks: a step darker than it is, as blue is for those the
 * game has. */
const MARKED = {
  main: 'bg-[color-mix(in_oklab,var(--gl-accent)_72%,black)] text-accent-ink',
  on: 'bg-[color-mix(in_oklab,var(--gl-accent)_26%,transparent)] text-accent',
  off: 'bg-[color-mix(in_oklab,var(--gl-ink)_12%,var(--gl-sunken))] text-ink',
}

/** One genre to turn on or off, with the way to its games (see
 * useGamesLink), and the star that makes it the main one. */
function Chip({ item, spare, on, main, several, locked, target, onClick, onMakeMain }: ChipProps) {
  const { genre, name } = item
  const starred = on && !main && several && !locked
  const { triggerProps, menu } = useGamesLink('genres', genre, {
    extra: starred && (
      <MenuItem icon={<StarIcon />} onSelect={onMakeMain}>
        Make main genre
      </MenuItem>
    ),
  })
  const icon = genre?.icon
  const state = main ? 'main' : on ? 'on' : 'off'
  // Only from one to the other: picking a genre is as quick as ever.
  const [last, setLast] = useState(state)
  const [handsOver, setHandsOver] = useState(false)
  if (state !== last) {
    setLast(state)
    setHandsOver(last === 'main' && state === 'on')
  }
  // The main one has a star too, for the one pressed to fade out. Under a
  // mouse it takes the icon's place. On a touch screen, or with no icon, it
  // has room of its own, and always shows: filled on the main one, so that
  // no chip changes size.
  const hasStar = on && several && !locked
  const room = hasStar ? (icon ? 'pointer-coarse:pr-7' : 'pr-7') : ''

  return (
    <span
      data-chip={item.key}
      className={`group/chip relative inline-flex ${genre ? '' : 'animate-appear'}`}
      style={spare ? { marginRight: spare } : undefined}
    >
      <button
        {...triggerProps}
        type="button"
        aria-pressed={on}
        data-tooltip={genre ? undefined : 'Created when the game is saved'}
        onClick={onClick}
        className={[
          CHIP,
          handsOver ? HANDS_OVER : main ? '' : 'transition-colors duration-75',
          (target ? MARKED : COLOURS)[state],
          room,
        ].join(' ')}
      >
        {icon && (
          <span
            aria-hidden="true"
            className={[
              'flex',
              FADE,
              // A little late, for a pointer only passing over.
              starred
                ? 'pointer-fine:group-hover/chip:opacity-0 pointer-fine:group-hover/chip:delay-40 pointer-fine:group-has-[[data-star]:focus-visible]/chip:opacity-0'
                : '',
            ].join(' ')}
          >
            <LookupIcon value={icon} color={on ? null : genre.color} />
          </span>
        )}
        <Emoji value={name} />
        {!genre && <NewMark onAccent={main} />}
        {main && several && <span className="sr-only">, main genre</span>}
      </button>
      {hasStar && (
        <button
          type="button"
          data-star=""
          onClick={(event) => {
            if (!starred) return
            // It is about to go, and the focus with it.
            const star = event.currentTarget
            if (document.activeElement === star) star.parentElement?.querySelector('button')?.focus()
            onMakeMain()
          }}
          tabIndex={starred ? undefined : -1}
          aria-hidden={!starred}
          aria-label={`Make ${name} the main genre`}
          data-tooltip={starred ? 'Make main genre' : undefined}
          className={[
            'group/star absolute inset-y-0 flex items-center justify-center rounded-control text-xs pointer-coarse:-inset-y-[3px]',
            handsOver ? HANDS_OVER : '',
            starred ? 'text-accent' : 'pointer-events-none text-accent-ink',
            // Up to the name, with the star right over the icon.
            icon
              ? 'left-0 w-[calc(0.75rem+1.15em)] pl-1 pointer-coarse:right-0 pointer-coarse:left-auto pointer-coarse:w-7 pointer-coarse:pl-0'
              : 'right-0 w-7',
          ].join(' ')}
        >
          <span
            className={[
              'flex',
              FADE,
              icon ? 'pointer-fine:opacity-0' : '',
              icon && starred
                ? 'pointer-fine:group-hover/chip:opacity-100 pointer-fine:group-hover/chip:delay-40 pointer-fine:group-focus-visible/star:opacity-100'
                : '',
            ].join(' ')}
          >
            <StarIcon
              className={[
                'size-[1.15em] transition-[fill,scale] duration-150 ease-out group-active/star:scale-85 motion-reduce:transition-none',
                starred ? 'fill-accent/0 group-hover/star:fill-accent/30 group-active/star:fill-accent' : 'fill-current',
              ].join(' ')}
            />
          </span>
        </button>
      )}
      {menu}
    </span>
  )
}
