import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'

import { COMMANDS } from '../commands/catalogue'
import { useUnsavedChangesContext } from '../hooks/unsavedChanges'
import { useClosing } from '../hooks/useClosing'
import { useBackCloses } from '../hooks/useHistoryLayer'
import { useLibrarySearch, type SearchResult } from '../hooks/useLibrarySearch'
import { fuzzyMatch } from '../lib/fuzzy'
import { onKeyboardDismissed } from '../lib/phoneKeyboard'
import { useGames } from '../queries/useGames'
import type { Game } from '../types/game'
import { lookupGamesPath } from '../types/lookup'
import { BarSearchField } from './BarSearchField'
import { Empty } from './Empty'
import { GameMenuTrigger } from './GameContextMenu'
import { GridIcon } from './icons'
import { SearchResultLabel } from './SearchResultLabel'

const ROW = 'flex min-h-13 w-full items-center gap-3 px-4 py-2 text-left text-[15px] text-ink'

const OPENING = {
  tapped: 'animate-screen-in *:animate-screen-content-in',
  // Its field is there already, and stays.
  pulled: 'animate-screen-in *:not-first:animate-screen-content-in',
}
const CLOSING = {
  uncovered: 'animate-screen-out *:animate-screen-content-out',
  // Once the panel has slid all the way over it.
  covered: 'animate-layer-out [animation-delay:300ms]',
}

interface SearchScreenProps {
  open: boolean
  /** Whether it was opened by pulling the page down (see PullToSearch). */
  pulled: boolean
  /** Whether the game panel is over it. */
  covered: boolean
  onClose: () => void
  onSelectGame: (game: Game) => void
}

/** The search over the whole library on a phone: a screen of its own, over
 * the bars, which one Back closes, the keyboard up or not. Before anything is
 * typed it lists the games being played. */
export function SearchScreen({ open, pulled, covered, onClose, onSelectGame }: SearchScreenProps) {
  const [closing, closed] = useClosing(open)
  useBackCloses(open, onClose)
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const unsaved = useUnsavedChangesContext()
  if (!open && !closing) return null

  /** On to another page, which closes the search once it is there (see
   * useBackCloses): closed any sooner, the page it was opened on would show
   * for a moment. That page has to be seen when it asks about its changes. */
  function leave(to: string) {
    if (unsaved.dirty) onClose()
    unsaved.requestLeave(() => navigate(to))
  }

  /** Every game found, on the Games page, shown as it was last. */
  function showInGames(query: string) {
    const params = new URLSearchParams()
    if (pathname === '/games') {
      const current = new URLSearchParams(search)
      for (const key of ['view', 'sort', 'sortDir']) if (current.has(key)) params.set(key, current.get(key)!)
    }
    params.set('q', query)
    leave(`/games?${params}`)
  }

  function select(result: SearchResult) {
    if (result.type === 'game') onSelectGame(result.game)
    else leave(lookupGamesPath(result.kind, result.item))
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={COMMANDS.search.label}
      inert={closing}
      onKeyDown={(event) => event.key === 'Escape' && onClose()}
      onAnimationEnd={(event) => closing && event.target === event.currentTarget && closed()}
      className={[
        'pad-top-safe fixed inset-0 z-40 flex flex-col bg-canvas',
        closing ? CLOSING[covered ? 'covered' : 'uncovered'] : OPENING[pulled ? 'pulled' : 'tapped'],
      ].join(' ')}
    >
      <Search onClose={onClose} onSelect={select} onShowInGames={showInGames} />
    </div>,
    document.body,
  )
}

function Search({
  onClose,
  onSelect,
  onShowInGames,
}: {
  onClose: () => void
  onSelect: (result: SearchResult) => void
  onShowInGames: (query: string) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const text = query.trim()
  const { results, notLoaded } = useLibrarySearch(query)
  const { data: games } = useGames()
  const playing = useMemo(
    () =>
      (games ?? [])
        .filter((game) => game.status === 'playing')
        .map((game): SearchResult => ({ type: 'game', game, match: { indices: [], score: 0 } })),
    [games],
  )
  // As many as the Games page will show for the same text.
  const inGames = useMemo(
    () => (text ? (games ?? []).filter((game) => fuzzyMatch(text, game.title)).length : 0),
    [games, text],
  )

  // As it is drawn, in the tap's own event: an iPhone keeps its keyboard
  // down for a field that takes focus any later.
  useLayoutEffect(() => inputRef.current?.focus({ preventScroll: true }), [])
  // While the keyboard is up, a phone's Back only puts it away: it closes the
  // search too. Dragging the results puts the keyboard away alone.
  useEffect(() => onKeyboardDismissed(inputRef.current!, onClose), [onClose])

  return (
    <>
      <div className="flex h-13 shrink-0 items-center border-b border-line pr-2 pl-1.5">
        <BarSearchField
          ref={inputRef}
          label={COMMANDS.search.label}
          value={query}
          onChange={setQuery}
          onBack={onClose}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && results[0]) onSelect(results[0])
          }}
        />
      </div>

      <div onTouchMove={() => inputRef.current?.blur()} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="pad-bottom-safe py-1.5">
          {text && results.length === 0 && (
            <div className="px-4">
              <Empty search centred notLoaded={notLoaded}>
                Nothing matches &ldquo;{query}&rdquo;.
              </Empty>
            </div>
          )}
          {!text && playing.length > 0 && <p className="px-4 pt-2 pb-1 text-xs font-medium text-ink-faint">Playing now</p>}
          {inGames > 1 && (
            <button type="button" onClick={() => onShowInGames(text)} className={ROW}>
              <span className="flex w-6 shrink-0 justify-center text-ink-faint">
                <GridIcon className="size-5" />
              </span>
              Show all {inGames} in Games
            </button>
          )}
          {(text ? results : playing).map((result) =>
            result.type === 'game' ? (
              <GameMenuTrigger<HTMLButtonElement> key={`game-${result.game.id}`} game={result.game}>
                {(triggerProps) => (
                  <button type="button" {...triggerProps} onClick={() => onSelect(result)} className={ROW}>
                    <SearchResultLabel result={result} />
                  </button>
                )}
              </GameMenuTrigger>
            ) : (
              <button key={`${result.kind}-${result.item.id}`} type="button" onClick={() => onSelect(result)} className={ROW}>
                <SearchResultLabel result={result} />
              </button>
            ),
          )}
        </div>
      </div>
    </>
  )
}
