import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { useNavigate } from 'react-router-dom'

import { useCommands } from '../commands/registry'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useGameActions } from '../hooks/useGameActions'
import { usePhone } from '../hooks/usePhone'
import { useScrollbarWidth } from '../hooks/useScrollbarWidth'
import { useOffline } from '../queries/useOffline'
import { useUnsavedChangesContext } from '../hooks/unsavedChanges'
import { useSwipeToClose } from '../hooks/useSwipeToClose'
import { MOVE_MS } from '../lib/motion'
import type { Game } from '../types/game'
import { Button } from './Button'
import { DiscardPrompt } from './DiscardPrompt'
import { GameForm } from './GameForm'
import { XIcon } from './icons'
import { MenuLink } from './MenuLink'

interface GamePanelProps {
  /** Undefined means creating a new game. */
  game?: Game
  /** Takes the panel's `?modal=` out of the address, which closes it. */
  onClose: () => void
  /** Whether it is on its way out: its `?modal=` has gone, and it slides out
   * before AppShell takes it off screen. */
  closing: boolean
  /** Called once the slide-out is over. */
  onExited: () => void
}

/** What the "discard unsaved changes?" prompt is standing in the way of:
 * closing the panel, or leaving it for the game's full page. */
type PendingDiscard = 'close' | 'fullPage'

/**
 * The slide-over used to create or edit a game without leaving the dashboard
 * or the table underneath it. `/games/:id` renders the same `GameForm` full
 * page for a direct link or a search result; this is the quick path.
 *
 * Every close goes through the address, whether from the panel (its ×, a
 * save) or from the browser's Back: the panel is open while `?modal=` is
 * there. Once it is gone, AppShell keeps the panel on screen with `closing`
 * for as long as it takes to slide out.
 */
export function GamePanel({ game, onClose, closing, onExited }: GamePanelProps) {
  const [visible, setVisible] = useState(false)
  // Confirming only when there is something to lose: a blank, untouched
  // "new game" form is exactly as disposable as no form at all.
  const [dirty, setDirty] = useState(false)
  const [pendingDiscard, setPendingDiscard] = useState<PendingDiscard | null>(null)
  const navigate = useNavigate()
  const offline = useOffline()
  const unsaved = useUnsavedChangesContext()
  const phone = usePhone()
  useDocumentTitle(game ? game.title : 'New game')

  // Starts off-screen and slides in on the next frame: starting `visible`
  // true would skip the transition, since there would be nothing to animate
  // from.
  useEffect(() => {
    const frame = requestAnimationFrame(() => setVisible(true))
    return () => cancelAnimationFrame(frame)
  }, [])
  const shown = visible && !closing

  // Focus moves in, as into any dialog (see Dialog): to the panel itself
  // for a game, which raises no keyboard on a phone, or to the title for a
  // new one (see GameForm's focusTitle). It goes back to where it was, such
  // as the card that opened it, as the panel starts to slide out.
  const panelRef = useRef<HTMLDivElement>(null)
  // Read as the panel first renders, before any effect moves focus in.
  const [returnFocus] = useState(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement : null,
  )
  const [opensGame] = useState(Boolean(game))
  useEffect(() => {
    if (opensGame) panelRef.current?.focus({ preventScroll: true })
  }, [opensGame])
  useEffect(() => {
    if (closing) returnFocus?.focus({ preventScroll: true })
  }, [closing, returnFocus])

  // Read through a ref, so that a new function from AppShell does not
  // start the wait again.
  const onExitedRef = useRef(onExited)
  useEffect(() => {
    onExitedRef.current = onExited
  })
  useEffect(() => {
    if (!closing) return
    const timer = window.setTimeout(() => onExitedRef.current(), MOVE_MS)
    return () => clearTimeout(timer)
  }, [closing])

  // The footer the form draws its action row into (see GameForm's
  // actionsTarget), and whether fields go on under it: more of the panel
  // than a pixel left to scroll, which fractional heights never reach.
  const [actionsEl, setActionsEl] = useState<HTMLDivElement | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  useScrollbarWidth(scrollRef)
  const contentRef = useRef<HTMLDivElement>(null)
  const [covering, setCovering] = useState(false)

  useEffect(() => {
    const scroller = scrollRef.current
    const content = contentRef.current
    if (!scroller || !content) return
    const update = () => setCovering(scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight > 1)
    const observer = new ResizeObserver(update)
    observer.observe(scroller)
    observer.observe(content)
    scroller.addEventListener('scroll', update, { passive: true })
    return () => {
      observer.disconnect()
      scroller.removeEventListener('scroll', update)
    }
  }, [])

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [])

  // Closes for good, skipping the confirmation, for the paths where there
  // is nothing left to lose: a successful save or delete, or changes the
  // user chose to discard. Back's own question is skipped too: the panel
  // has asked already where it had to.
  function closeNow() {
    if (closing) return
    unsaved.leaveUnasked(onClose)
  }

  // A finger swipes it to the right to close it, as the ×, asking first
  // when changes would be lost.
  const backdropRef = useRef<HTMLDivElement>(null)
  useSwipeToClose(panelRef, backdropRef, {
    closing,
    mayClose: () => {
      if (pendingDiscard) return false
      if (dirty) {
        setPendingDiscard('close')
        return false
      }
      return true
    },
    onClose: closeNow,
  })

  function requestClose() {
    if (pendingDiscard) return
    if (dirty) {
      setPendingDiscard('close')
      return
    }
    closeNow()
  }

  // Leaving for the full page needs no close of its own: its URL carries no
  // `?modal=`, so the panel unmounts as soon as the route changes. It only
  // has to wait for the same confirmation a close would, also for changes in
  // the page under the panel, unless it opens in another tab and leaves this
  // one, edits included, where it is.
  function openFullPage(event: MouseEvent) {
    const newTab = event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
    if (!unsaved.dirty || newTab) return
    event.preventDefault()
    setPendingDiscard('fullPage')
  }

  function discard() {
    if (pendingDiscard === 'fullPage' && game) {
      navigate(`/games/${game.slug}`)
      return
    }
    closeNow()
  }

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      // Not one that puts back what is being dragged (see useChipOrder).
      if (event.key === 'Escape' && !event.defaultPrevented) requestClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  })

  return (
    // Out of reach while it slides out, so that a tap goes to the page.
    <div className="fixed inset-0 z-50 flex justify-end" inert={closing}>
      <div
        ref={backdropRef}
        className={`absolute inset-0 bg-black/30 transition-opacity duration-200 motion-reduce:transition-none ${shown ? 'opacity-100' : 'opacity-0'}`}
        // On a phone it only shows as the panel slides in, where a second tap
        // on the game would close it again.
        onClick={phone ? undefined : requestClose}
        aria-hidden="true"
      />

      {/* A dialog, so that the page's own keys (F, N) leave it alone while
          it covers the page (see commands/catalogue); one the palette still
          opens over, for the game's own commands (see CommandPalette). */}
      {game && !closing && (
        <GameCommands
          game={game}
          openFullPage={() => {
            if (unsaved.dirty) setPendingDiscard('fullPage')
            else navigate(`/games/${game.slug}`)
          }}
          onDeleted={closeNow}
        />
      )}
      <div
        ref={panelRef}
        role="dialog"
        data-game-panel=""
        aria-modal="true"
        aria-label={game ? game.title : 'New game'}
        tabIndex={-1}
        className={[
          'relative flex h-full w-full flex-col bg-canvas outline-none sm:bg-surface',
          'shadow-panel transition-transform duration-200 ease-out sm:w-[760px]',
          // With reduced motion it fades in place rather than sliding.
          'motion-reduce:translate-x-0 motion-reduce:transition-opacity',
          shown ? 'translate-x-0' : 'translate-x-full motion-reduce:opacity-0',
        ].join(' ')}
      >
        <div
          ref={scrollRef}
          className="min-h-0 flex-1 overflow-y-auto pt-[calc(0.5rem+env(safe-area-inset-top))] pb-5 sm:pt-[calc(1.5rem+env(safe-area-inset-top))]"
        >
          <div ref={contentRef} className="pr-[max(0px,calc(1.5rem-var(--scrollbar,0px)))] pl-6">
            <div className="mb-2 flex h-10 items-center justify-between gap-2 sm:mb-4 sm:h-auto">
              <div className="flex items-baseline gap-2">
                <h2 className="text-lg font-semibold tracking-tight text-ink sm:text-base">
                  {game ? (offline ? 'Game' : 'Edit game') : 'New game'}
                </h2>
                {/* On a phone this is as large as the page. */}
                {game && !phone && (
                  <MenuLink
                    to={`/games/${game.slug}`}
                    label={game.title}
                    onClick={openFullPage}
                    className="text-xs font-medium text-accent hover:underline"
                  >
                    Open full page
                  </MenuLink>
                )}
              </div>
              <Button
                variant="ghost"
                className="px-2 max-sm:-mr-3 max-sm:size-10 max-sm:rounded-full"
                onClick={requestClose}
                aria-label="Close"
              >
                <XIcon />
              </Button>
            </div>

            <GameForm
              inPanel
              // Keyed by which game this is: GameForm seeds its fields from
              // `game` only once, via useState, so swapping to a different game
              // (or from the blank "new game" form to an existing one, as the
              // duplicate-title notice's "Open it" link does) has to remount it
              // rather than leave it showing the previous game's stale fields.
              key={game?.slug ?? 'new'}
              game={game}
              onSaved={closeNow}
              onDeleted={closeNow}
              onCancel={requestClose}
              onDirtyChange={setDirty}
              focusTitle={!game}
              actionsTarget={actionsEl}
              actionsNotice={
                pendingDiscard ? (
                  <DiscardPrompt onDiscard={discard} onKeep={() => setPendingDiscard(null)} />
                ) : (
                  // The browser's Back, held back by the shell, asks here while
                  // the panel covers the page (see AppShell).
                  unsaved.leaving && <DiscardPrompt onDiscard={unsaved.discard} onKeep={unsaved.keep} />
                )
              }
            />
          </div>
        </div>

        {/* The form's action row, below what scrolls rather than pinned
            inside it, so that it never moves: a line along its top while
            fields go on under it. Out of the way on a phone on its side
            while the keyboard is up, which leaves room for a field alone. */}
        <div
          ref={setActionsEl}
          className={[
            'shrink-0 border-t px-6 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] transition-colors duration-150',
            '[@media(max-height:12rem)]:hidden',
            covering ? 'border-line' : 'border-transparent',
          ].join(' ')}
        />
      </div>
    </div>
  )
}

/** The game's menu, as commands for the palette while the panel shows it,
 * going to its full page the panel's way, asking first when changes would
 * be lost. */
function GameCommands({ game, openFullPage, onDeleted }: { game: Game; openFullPage: () => void; onDeleted: () => void }) {
  const actions = useGameActions(game, { openFullPage, onDeleted })
  useCommands(actions.map(({ command, run, disabled }) => ({ command, run, enabled: !disabled })))
  return null
}
