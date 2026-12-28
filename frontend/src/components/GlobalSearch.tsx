import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'

import { useClosing } from '../hooks/useClosing'
import type { ContextMenuTriggerProps } from '../hooks/useContextMenu'
import { useGames } from '../queries/useGames'
import { useLookups } from '../queries/useLookups'
import { usePreference } from '../queries/useSession'
import { COMMANDS } from '../commands/catalogue'
import { useCommand, useKeyHint } from '../commands/registry'
import { useShortcutsOn } from '../hooks/useShortcutsOn'
import { coverFocalStyle, preloadImage } from '../lib/cover'
import { isGameMenuOpen } from '../lib/gameMenu'
import { fuzzySearch, type FuzzyMatch } from '../lib/fuzzy'
import type { SearchKind } from '../types/auth'
import { STATUS_DOT, STATUS_LABELS, type Game } from '../types/game'
import type { Lookup, LookupKind } from '../types/lookup'
import { CountryFlag } from './CountryFlag'
import { EasedHeight } from './EasedHeight'
import { Empty } from './Empty'
import { Fade } from './Fade'
import { HighlightMatch } from './HighlightMatch'
import { SearchIcon, XIcon } from './icons'
import { LookupIcon } from './LookupIcon'
import { CoverImage } from './CoverImage'
import { GameMenuTrigger } from './GameContextMenu'
import { PlatformBadge } from './PlatformBadge'

interface GlobalSearchProps {
  onSelect: (game: Game) => void
  /** A developer, publisher, platform or genre picked: the Games page
   * filtered to it. */
  onSelectLookup: (kind: LookupKind, item: Lookup) => void
  /** Grows by one each time the box should take focus, as for an address
   * that asks for it (see AppShell's `?focus=search`). */
  focusRequest?: number
  /** Brings the box into view where it is out of reach: in the closed
   * drawer, on a narrow screen. */
  onReveal?: () => void
}

/** How many games, and how many of the rest, the results list at most:
 * games come first, and the rest is a short group after them. */
const GAME_LIMIT = 8
const LOOKUP_LIMIT = 4

/** What a lookup row says it is. */
const KIND_LABEL: Record<LookupKind, string> = {
  developers: 'Developer',
  publishers: 'Publisher',
  platforms: 'Platform',
  genres: 'Genre',
}

/** One row of the results, a game or one of the four lists' records. */
type Result =
  | { type: 'game'; game: Game; match: FuzzyMatch }
  | { type: 'lookup'; kind: LookupKind; item: Lookup; match: FuzzyMatch }

/**
 * Fuzzy search over the whole library, sitting at the top of the sidebar so
 * it is reachable from any page. Shares the library query (useGames) with every
 * other view that lists the full library, so it costs nothing extra once
 * anything else has loaded it.
 */
export function GlobalSearch({ onSelect, onSelectLookup, focusRequest = 0, onReveal }: GlobalSearchProps) {
  const games = useGames()
  const developers = useLookups('developers')
  const publishers = useLookups('publishers')
  const platforms = useLookups('platforms')
  const genres = useLookups('genres')
  const hidden = usePreference('search_hidden')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  // Open, but no longer focused: a game's menu took the focus (a sheet on a
  // phone does), and the results stay until a press somewhere else, once
  // the menu is gone.
  useEffect(() => {
    if (!open) return
    function handlePress(event: PointerEvent) {
      if (document.activeElement === inputRef.current || isGameMenuOpen()) return
      if (rootRef.current?.contains(event.target as Node)) return
      setOpen(false)
      setQuery('')
    }
    document.addEventListener('pointerdown', handlePress, true)
    return () => document.removeEventListener('pointerdown', handlePress, true)
  }, [open])
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([])

  // One list for the keyboard to move through: the games, then the rest,
  // leaving out the kinds the account chose not to search (see Account).
  // Without games, the rest has the room they would have taken.
  const results = useMemo((): Result[] => {
    const shown = (kind: SearchKind) => !hidden.includes(kind)
    const lookups = (
      [
        ['developers', developers.data],
        ['publishers', publishers.data],
        ['platforms', platforms.data],
        ['genres', genres.data],
      ] as const
    ).flatMap(([kind, items]) => (shown(kind) ? (items ?? []).map((item) => ({ kind, item })) : []))
    return [
      ...(shown('games') ? fuzzySearch(query, games.data ?? [], (game) => game.title, GAME_LIMIT) : []).map(
        ({ item, match }): Result => ({ type: 'game', game: item, match }),
      ),
      ...fuzzySearch(query, lookups, ({ item }) => item.name, shown('games') ? LOOKUP_LIMIT : GAME_LIMIT).map(
        ({ item, match }): Result => ({ type: 'lookup', ...item, match }),
      ),
    ]
  }, [query, hidden, games.data, developers.data, publishers.data, platforms.data, genres.data])
  const firstLookup = results.findIndex((result) => result.type === 'lookup')
  const safeIndex = Math.min(activeIndex, Math.max(results.length - 1, 0))
  // Announced as a list, the way the palette's is: focus stays in the box
  // and the arrows move the highlight, which a screen reader follows.
  const listId = useId()
  const listShown = open && query.trim() !== '' && results.length > 0

  // F anywhere on the page focuses the search box, and so does / on the
  // Dashboard, which has no search of its own for it (see GamesPage). In
  // the closed drawer, it cannot take focus: the drawer opens first, and
  // the box takes it once it is in reach.
  const [revealed, setRevealed] = useState(0)
  function focusBox() {
    if (onReveal && inputRef.current?.closest('[inert]')) {
      onReveal()
      setRevealed((count) => count + 1)
    } else {
      inputRef.current?.focus()
    }
  }
  useEffect(() => {
    if (revealed) inputRef.current?.focus({ preventScroll: true })
  }, [revealed])
  useCommand(COMMANDS.search, { run: focusBox })
  useCommand(COMMANDS.searchFromDashboard, { run: focusBox, enabled: useLocation().pathname === '/' })
  const shortcutsOn = useShortcutsOn()
  const keyHint = useKeyHint(COMMANDS.search)

  useEffect(() => {
    if (focusRequest) inputRef.current?.focus({ preventScroll: true })
  }, [focusRequest])

  function moveActiveIndex(index: number) {
    setActiveIndex(index)
    optionRefs.current[index]?.scrollIntoView({ block: 'nearest' })
  }

  /** Closes the results and lets go of focus: after choosing one, or as a
   * game's menu leaves for the game. */
  function dismiss() {
    setQuery('')
    setOpen(false)
    // The option's onMouseDown preempts the default focus move (so a click
    // doesn't blur the input mid-selection), which otherwise leaves the box
    // looking selected (ring and all) under the modal it just opened.
    inputRef.current?.blur()
  }

  function select(result: Result) {
    if (result.type === 'game') onSelect(result.game)
    else onSelectLookup(result.kind, result.item)
    dismiss()
  }

  /** One row of the results. A game's opens its menu when held or
   * right-clicked, as anywhere else it shows (see useGameMenu). */
  function option(result: Result, index: number, triggerProps?: ContextMenuTriggerProps<HTMLButtonElement>) {
    return (
      <button
        {...triggerProps}
        ref={(el) => {
          optionRefs.current[index] = el
          triggerProps?.ref(el)
        }}
        type="button"
        id={`${listId}-${index}`}
        role="option"
        aria-selected={index === safeIndex}
        tabIndex={-1}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => select(result)}
        onMouseEnter={() => setActiveIndex(index)}
        onPointerEnter={() => result.type === 'game' && preloadImage(result.game.cover_image_url)}
        className={[
          'flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm fade-after',
          index === safeIndex ? 'bg-hover text-ink' : 'text-ink-muted',
        ].join(' ')}
      >
        {result.type === 'game' ? (
          <GameResult game={result.game} match={result.match} />
        ) : (
          <LookupResult kind={result.kind} item={result.item} match={result.match} />
        )}
      </button>
    )
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      setOpen(false)
      event.currentTarget.blur()
      return
    }
    if (results.length === 0) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      moveActiveIndex((safeIndex + 1) % results.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      moveActiveIndex((safeIndex - 1 + results.length) % results.length)
    } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      select(results[safeIndex])
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-faint" />
      <input
        autoComplete="off"
        spellCheck={false}
        ref={inputRef}
        type="text"
        value={query}
        placeholder="Search…"
        aria-label="Search the library"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={listShown}
        aria-controls={listShown ? listId : undefined}
        aria-activedescendant={listShown ? `${listId}-${safeIndex}` : undefined}
        aria-keyshortcuts={keyHint['aria-keyshortcuts']}
        onChange={(event) => {
          setQuery(event.target.value)
          setActiveIndex(0)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          // Not for a game's menu opened from the results, which they stay
          // under (see the press listener above).
          if (isGameMenuOpen()) return
          setOpen(false)
          setQuery('')
        }}
        onKeyDown={handleKeyDown}
        className={[
          'peer h-8 w-full rounded-control bg-field shadow-field pl-7 text-sm text-ink pointer-coarse:text-base',
          query ? 'pr-7' : shortcutsOn ? 'pr-2.5 sm:pr-8' : 'pr-2.5',
          'placeholder:text-ink-faint outline-none transition-colors duration-75',
          'focus-visible:ring-2 focus-visible:ring-accent/40',
        ].join(' ')}
      />

      {/* Advertises its key on desktop, where there is a keyboard to press
          it with, and steps aside once the box has focus or the clear button
          needs the spot. It sits 7px from the top so that, counting its 1px
          bottom edge, it is centred on whole pixels. */}
      {!query && shortcutsOn && (
        <kbd
          aria-hidden="true"
          className="pointer-events-none absolute top-[7px] right-2 hidden h-[17px] min-w-[17px] items-center justify-center rounded-control border border-line px-1 font-sans text-[10.5px] leading-none font-normal text-ink-faint shadow-[0_1px_0_var(--color-line)] transition-opacity duration-100 peer-focus:opacity-0 sm:flex"
        >
          {keyHint['data-tooltip-kbd']}
        </kbd>
      )}

      <Fade className="absolute top-1/2 right-1.5 -translate-y-1/2">
        {query && (
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setQuery('')
              inputRef.current?.focus()
            }}
            aria-label="Clear search"
            // The pseudo-element stretches it to a 44px touch target.
            className="relative flex size-5 items-center justify-center rounded-full text-ink-faint transition-colors duration-75 before:absolute before:-inset-3 hover:bg-hover hover:text-ink"
          >
            <XIcon className="size-3.5" />
          </button>
        )}
      </Fade>

      <ResultsBox open={open && query.trim() !== ''}>
        {results.length === 0 ? (
          <div className="px-3">
            <Empty search>Nothing matches &ldquo;{query}&rdquo;.</Empty>
          </div>
        ) : (
          <div id={listId} role="listbox" aria-label="Results">
            {results.map((result, index) => (
              <div
                key={result.type === 'game' ? `game-${result.game.id}` : `${result.kind}-${result.item.id}`}
                role="none"
              >
                {/* The rest come as a group of their own after the games. */}
                {index === firstLookup && index > 0 && <div role="separator" className="mx-3 my-1 border-t border-line" />}
                {result.type === 'game' ? (
                  <GameMenuTrigger game={result.game} keepFocus onLeave={dismiss}>
                    {(triggerProps) => option(result, index, triggerProps)}
                  </GameMenuTrigger>
                ) : (
                  option(result, index)
                )}
              </div>
            ))}
          </div>
        )}
      </ResultsBox>
    </div>
  )
}

/** What the results drop down in. It fades in and out as every popover does,
 * and as it goes it shows what it showed last (see Popover). With a
 * transition rather than an animation, so that typing again while it goes
 * brings it back from there, without a blink. */
function ResultsBox({ open, children }: { open: boolean; children: ReactNode }) {
  const [closing, closed] = useClosing(open)
  const [shown, setShown] = useState(children)
  if (open && shown !== children) setShown(children)
  if (!open && !closing) return null

  return (
    <div
      inert={closing}
      onTransitionEnd={(event) => {
        if (closing && event.target === event.currentTarget) closed()
      }}
      className={`absolute inset-x-0 top-full z-50 mt-1 overflow-hidden rounded-control border border-line bg-surface shadow-popover transition-opacity duration-100 motion-reduce:transition-none starting:opacity-0 ${
        closing ? 'opacity-0 ease-[ease-in]' : 'ease-[ease-out]'
      }`}
    >
      <EasedHeight>
        <div className="max-h-[min(30rem,calc(100dvh-6rem))] overflow-y-auto">{shown}</div>
      </EasedHeight>
    </div>
  )
}

function GameResult({ game, match }: { game: Game; match: FuzzyMatch }) {
  return (
    <>
      <CoverImage
        url={game.cover_image_url}
        game={game}
        size="sm"
        className="h-8 w-6 rounded-[3px] bg-sunken"
        style={coverFocalStyle(game)}
        iconClassName="size-3.5"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate">
          <HighlightMatch text={game.title} indices={match.indices} />
        </span>
        <span className="flex items-center gap-1.5 text-xs text-ink-faint">
          <span className={`size-1.5 shrink-0 rounded-full ${STATUS_DOT[game.status]}`} aria-hidden="true" />
          {STATUS_LABELS[game.status]}
        </span>
      </span>
    </>
  )
}

/** A developer, publisher, platform or genre, drawn the way its own page
 * lists it (a platform as its badge, a genre with its icon, a company with
 * its flag), and what kind of record it is. */
function LookupResult({ kind, item, match }: { kind: LookupKind; item: Lookup; match: FuzzyMatch }) {
  return (
    <>
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        {kind === 'platforms' ? (
          <PlatformBadge platform={item} highlight={match.indices} />
        ) : (
          <>
            {item.country && <CountryFlag code={item.country} />}
            {item.icon && (
              <span aria-hidden="true" className="shrink-0">
                <LookupIcon value={item.icon} color={item.color} />
              </span>
            )}
            <span className="truncate">
              <HighlightMatch text={item.name} indices={match.indices} />
            </span>
          </>
        )}
      </span>
      <span className="shrink-0 text-xs text-ink-faint">{KIND_LABEL[kind]}</span>
    </>
  )
}
