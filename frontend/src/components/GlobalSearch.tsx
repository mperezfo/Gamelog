import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'

import { useClosing } from '../hooks/useClosing'
import type { ContextMenuTriggerProps } from '../hooks/useContextMenu'
import { useLibrarySearch, type SearchResult } from '../hooks/useLibrarySearch'
import { COMMANDS } from '../commands/catalogue'
import { useCommand, useKeyHint } from '../commands/registry'
import { useShortcutsOn } from '../hooks/useShortcutsOn'
import { preloadImage } from '../lib/cover'
import { isGameMenuOpen } from '../lib/gameMenu'
import type { Game } from '../types/game'
import type { Lookup, LookupKind } from '../types/lookup'
import { EasedHeight } from './EasedHeight'
import { Empty } from './Empty'
import { Fade } from './Fade'
import { SearchIcon, XIcon } from './icons'
import { GameMenuTrigger } from './GameContextMenu'
import { SearchResultLabel } from './SearchResultLabel'

interface GlobalSearchProps {
  onSelect: (game: Game) => void
  /** A developer, publisher, platform or genre picked: the Games page
   * filtered to it. */
  onSelectLookup: (kind: LookupKind, item: Lookup) => void
  /** Grows by one each time the box should take focus, as for an address
   * that asks for it (see AppShell's `?focus=search`). */
  focusRequest?: number
}

/**
 * The search over the whole library (see useLibrarySearch), sitting at the
 * top of the sidebar so it is reachable from any page. A phone has a screen
 * of its own for it (see SearchScreen).
 */
export function GlobalSearch({ onSelect, onSelectLookup, focusRequest = 0 }: GlobalSearchProps) {
  const [query, setQuery] = useState('')
  const { results, notLoaded } = useLibrarySearch(query)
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

  const firstLookup = results.findIndex((result) => result.type === 'lookup')
  const safeIndex = Math.min(activeIndex, Math.max(results.length - 1, 0))
  // Announced as a list, the way the palette's is: focus stays in the box
  // and the arrows move the highlight, which a screen reader follows.
  const listId = useId()
  const listShown = open && query.trim() !== '' && results.length > 0

  // F anywhere on the page focuses the search box, and so does / on the
  // Dashboard, which has no search of its own for it (see GamesPage).
  const focusBox = () => inputRef.current?.focus()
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

  function select(result: SearchResult) {
    if (result.type === 'game') onSelect(result.game)
    else onSelectLookup(result.kind, result.item)
    dismiss()
  }

  /** One row of the results. A game's opens its menu when held or
   * right-clicked, as anywhere else it shows (see useGameMenu). */
  function option(result: SearchResult, index: number, triggerProps?: ContextMenuTriggerProps<HTMLButtonElement>) {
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
        <SearchResultLabel result={result} />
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
        aria-label={COMMANDS.search.label}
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
            <Empty search notLoaded={notLoaded}>
              Nothing matches &ldquo;{query}&rdquo;.
            </Empty>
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
