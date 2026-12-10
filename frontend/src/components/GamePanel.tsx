import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useOffline } from '../hooks/useOffline'
import { useUnsavedChangesContext } from '../hooks/unsavedChanges'
import type { Game } from '../types/game'
import { Button } from './Button'
import { DiscardPrompt } from './DiscardPrompt'
import { GameForm } from './GameForm'
import { XIcon } from './icons'

interface GamePanelProps {
  /** Undefined means creating a new game. */
  game?: Game
  onClose: () => void
  /** Opens straight on Identify (see GameForm's `startIdentify`). */
  identify?: boolean
  onIdentifyStarted?: () => void
}

/** How long the slide takes, in ms, kept in one place since the exit timer
 * has to match the CSS transition duration below. */
const TRANSITION_MS = 200

/** What the "discard unsaved changes?" prompt is standing in the way of:
 * closing the panel, or leaving it for the game's full page. */
type PendingDiscard = 'close' | 'fullPage'

/**
 * The slide-over used to create or edit a game without leaving the dashboard
 * or the table underneath it. `/games/:id` renders the same `GameForm` full
 * page for a direct link or a search result; this is the quick path.
 *
 * `onClose` is expected to unmount this component: the slide-out only reads
 * as an animation if the panel is still there to animate while it plays, so
 * closing sets local state and calls `onClose` itself once the transition
 * has had time to finish, rather than unmounting immediately.
 */
export function GamePanel({ game, onClose, identify = false, onIdentifyStarted }: GamePanelProps) {
  const [visible, setVisible] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [pendingDiscard, setPendingDiscard] = useState<PendingDiscard | null>(null)
  const closeTimer = useRef<number | undefined>(undefined)
  const navigate = useNavigate()
  const offline = useOffline()
  const unsaved = useUnsavedChangesContext()
  useDocumentTitle(game ? game.title : 'New game')

  // Starts off-screen and slides in on the next frame: starting `visible`
  // true would skip the transition, since there would be nothing to animate
  // from.
  useEffect(() => {
    const frame = requestAnimationFrame(() => setVisible(true))
    return () => cancelAnimationFrame(frame)
  }, [])

  // The footer the form draws its action row into (see GameForm's
  // actionsTarget), and whether fields go on under it: more of the panel
  // than a pixel left to scroll, which fractional heights never reach.
  const [actionsEl, setActionsEl] = useState<HTMLDivElement | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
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

  // A close still waiting out its slide-out is dropped if the panel goes away
  // some other way first. `onClose` rewrites the query string against the
  // page the panel was opened on, so running it late (after "Open full page"
  // has already navigated to /games/:id, say) would send the user straight
  // back to that page.
  useEffect(() => () => clearTimeout(closeTimer.current), [])

  // Closes for good, skipping the confirmation, for the paths where there
  // is nothing left to lose: a successful save or delete.
  function closeNow() {
    setVisible(false)
    closeTimer.current = window.setTimeout(onClose, TRANSITION_MS)
  }

  // Confirming only when there is something to lose: a blank, untouched
  // "new game" form is exactly as disposable as no form at all.
  const needsConfirm = dirty

  function requestClose() {
    if (pendingDiscard) return
    if (needsConfirm) {
      setPendingDiscard('close')
      return
    }
    closeNow()
  }

  // Leaving for the full page needs no close of its own: its URL carries no
  // `?modal=`, so the panel unmounts as soon as the route changes. It only
  // has to wait for the same confirmation a close would, unless it opens in
  // another tab and leaves this one, edits included, where it is.
  function openFullPage(event: MouseEvent) {
    const newTab = event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
    if (!needsConfirm || newTab) return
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
      if (event.key === 'Escape') requestClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  })

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className={`absolute inset-0 bg-black/30 transition-opacity duration-200 ${visible ? 'opacity-100' : 'opacity-0'}`}
        onClick={requestClose}
        aria-hidden="true"
      />

      {/* A dialog, so that the page's own shortcuts (F, N) leave it alone
          while it covers the page (see useShortcut). */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={game ? game.title : 'New game'}
        className={[
          'relative flex h-full w-full flex-col bg-surface',
          'shadow-panel transition-transform duration-200 ease-out sm:w-[760px]',
          visible ? 'translate-x-0' : 'translate-x-full',
        ].join(' ')}
      >
        <div
          ref={scrollRef}
          className="min-h-0 flex-1 overflow-y-auto px-6 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-5"
        >
          <div ref={contentRef}>
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <h2 className="text-base font-semibold tracking-tight text-ink">
                  {game ? (offline ? 'Game' : 'Edit game') : 'New game'}
                </h2>
                {game && (
                  <Link
                    to={`/games/${game.slug}`}
                    onClick={openFullPage}
                    className="text-xs font-medium text-accent hover:underline"
                  >
                    Open full page
                  </Link>
                )}
              </div>
              <Button variant="ghost" className="px-2" onClick={requestClose} aria-label="Close">
                <XIcon />
              </Button>
            </div>

            <GameForm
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
              startIdentify={identify}
              onIdentifyStarted={onIdentifyStarted}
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
            fields go on under it. */}
        <div
          ref={setActionsEl}
          className={[
            'shrink-0 border-t px-6 pt-1 pb-[calc(1.5rem+env(safe-area-inset-bottom))] transition-colors duration-150',
            covering ? 'border-line' : 'border-transparent',
          ].join(' ')}
        />
      </div>
    </div>
  )
}
