import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react'

import { useLibraryTab } from '../hooks/useLibraryTab'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { GAME_STATUSES, STATUS_LABELS, STATUS_PURPOSES, type Game, type GameStatus } from '../types/game'
import { Empty } from './Empty'
import { GameCard } from './GameCard'
import { ChevronRightIcon } from './icons'
import { SlidingThumb } from './SlidingThumb'
import { MenuLink } from './MenuLink'

/** How many games a tab lists before ending in "Show all", so that a long
 * Played list never pushes the rest of the Dashboard far down the page. */
const VISIBLE_GAMES = 10

/** Space between two lists on the track, wider than the viewport's 4px
 * bleed (see below), so that a neighbour never peeks in while at rest. */
const PANEL_GAP = 16

/** How long a slide takes when nothing sets its pace: a tap on a tab, or a
 * swipe let go of at rest. A quick release shortens it (see glide). */
const SLIDE_MS = 300

/** A tap's slide and the viewport's height: fast off the mark, then easing
 * in, so that it answers at once instead of winding up first. */
const TAP_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'

/** How far a touch has to travel before it counts as a swipe or a scroll,
 * whichever direction it went more. */
const SLOP = 10

/** A swipe changes tab once it has covered this share of the width, or on a
 * quick flick (in px per ms) however short. */
const COMMIT_SHARE = 0.25
const COMMIT_SPEED = 0.35

/** How much a swipe past the first or the last tab still moves the list, so
 * that it gives a little instead of feeling stuck. */
const EDGE_RESISTANCE = 0.3

/** A let-go list leaves a little faster than the finger was moving, and
 * then slows down, so that most of the way is covered at once: the way native
 * pagers feel. Leaving at the finger's speed exactly felt like a drag. */
const RELEASE_BOOST = 1.3

/** The longest and the shortest a let-go list takes to arrive. */
const RELEASE_MAX_MS = 240
const RELEASE_MIN_MS = 140

/** Only the finger's last moves tell its speed at release: a quick swipe
 * usually speeds up right to the end, which a longer average hides. */
const SPEED_WINDOW_MS = 50

/**
 * The transition that takes a let-go list the rest of the way, `distance`
 * px, leaving at RELEASE_BOOST times the speed the finger left it with (px
 * per ms, towards where it is going).
 *
 * `cubic-bezier(1/3, y1, 2/3, 1)` starts at a slope of 3 * y1 and comes to
 * rest smoothly, so y1 sets the starting speed. A fast release takes the
 * steepest start (y1 = 1) and a shorter slide; a slow one, the longest slide
 * and a gentler start.
 */
function glide(distance: number, speed: number): { duration: number; ease: string } {
  if (distance < 1) return { duration: SLIDE_MS, ease: TAP_EASE }
  const start = speed * RELEASE_BOOST
  const duration =
    start > 0 ? Math.min(RELEASE_MAX_MS, Math.max(RELEASE_MIN_MS, (3 * distance) / start)) : RELEASE_MAX_MS
  const y1 = Math.min(1, Math.max(1 / 3, (start * duration) / (3 * distance)))
  return { duration, ease: `cubic-bezier(0.333, ${y1.toFixed(3)}, 0.667, 1)` }
}

/** Where "Show all" leads: the Games page with the same status filtered.
 * Played carries on in the board's own order (most recently logged first).
 * The other three are ordered by hand on the board (`position`), which Games
 * cannot reproduce, so they keep its default title order. */
function showAllHref(status: GameStatus): string {
  return status === 'played' ? '/games?status=played&sort=logged_date&sortDir=desc' : `/games?status=${status}`
}

interface Box {
  left: number
  top: number
  width: number
}

interface Swipe {
  pointerId: number
  startX: number
  startY: number
  /** How far off its rest position the list already was when the finger
   * landed: not 0 when it caught a list still sliding. */
  base: number
  /** Caught mid-slide: the finger holds the list from the start, rather than
   * after the slop, and a vertical move does not let go of it. */
  caught: boolean
  /** Past the slop horizontally (or caught): the list follows the finger. */
  dragging: boolean
  /** The width of one list, and the tabs' boxes, measured once when the
   * finger lands rather than on every move. */
  width: number
  tabs: Box[]
  /** The last few positions, for the speed at release. */
  samples: { x: number; t: number }[]
}

interface LibraryTabsProps {
  /** Each status's games, already in board order (see compareForBoard). */
  byStatus: Record<GameStatus, Game[]>
  onOpenGame: (game: Game) => void
}

/**
 * The Dashboard's Library below `lg`, in place of the four-column board:
 * one status at a time, picked from tabs, in a list that grows with the page
 * rather than scrolling inside it. Stacked columns that each scrolled on
 * their own took the page's scroll gesture whenever it started on one of
 * them.
 *
 * The four lists sit side by side on a track that slides from one to the
 * next, whether a tab is tapped or the list is swiped. A swipe moves the
 * list and the tabs' thumb with the finger; only a touch that goes sideways
 * more than down becomes one, so scrolling the page is left alone.
 *
 * Nothing here is draggable: dragging is off on touch screens anyway, and a
 * game's status is still changed from its panel.
 */
export function LibraryTabs({ byStatus, onOpenGame }: LibraryTabsProps) {
  const [tab, setTab] = useLibraryTab({
    wishlist: byStatus.wishlist.length,
    pending: byStatus.pending.length,
    playing: byStatus.playing.length,
    played: byStatus.played.length,
  })
  const id = useId()
  const index = GAME_STATUSES.indexOf(tab)
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')

  const tabRefs = useRef<Partial<Record<GameStatus, HTMLButtonElement | null>>>({})
  const panelRefs = useRef<Partial<Record<GameStatus, HTMLDivElement | null>>>({})
  const viewportRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const thumbRef = useRef<HTMLSpanElement>(null)
  const indexRef = useRef(index)
  const settled = useRef(false)
  const viewportHeight = useRef<number | null>(null)
  const swipe = useRef<Swipe | null>(null)
  const swallowClick = useRef(false)
  /** The transition a swipe let go of picked for the slide to the new tab,
   * for the effect below to use in place of a tap's. */
  const releaseTransition = useRef<{ duration: number; ease: string } | null>(null)

  /** Puts the track on the current tab's list, shifted by `offset` px
   * while a finger drags it. */
  function moveTrack(offset: number, transition: { duration: number; ease: string } | null) {
    const track = trackRef.current
    if (!track) return
    track.style.transition =
      transition && !reducedMotion ? `transform ${transition.duration}ms ${transition.ease}` : 'none'
    track.style.transform = `translateX(calc(${-indexRef.current} * (100% + ${PANEL_GAP}px) + ${offset}px))`
  }

  /** Sizes the viewport to the current tab's list. It is otherwise as tall
   * as the tallest of the four, since all of them are on the track. */
  function fitViewport(transition: { duration: number; ease: string } | null) {
    const viewport = viewportRef.current
    const panel = panelRefs.current[GAME_STATUSES[indexRef.current]]
    if (!viewport || !panel) return
    // The viewport's own padding (p-1, on both sides) is inside its height.
    const height = panel.offsetHeight + 8
    if (height === viewportHeight.current) return
    viewportHeight.current = height
    viewport.style.transition =
      transition && !reducedMotion ? `height ${transition.duration}ms ${transition.ease}` : 'none'
    viewport.style.height = `${height}px`
  }

  /** Moves the thumb a share of the way (0 to 1) between two tabs' boxes,
   * in step with the list. */
  function leanThumb(from: Box, to: Box, share: number) {
    const thumb = thumbRef.current
    if (!thumb) return
    thumb.style.transition = 'none'
    thumb.style.width = `${from.width + (to.width - from.width) * share}px`
    thumb.style.transform = `translate(${from.left + (to.left - from.left) * share}px, ${from.top}px)`
  }

  /** Sends the thumb to a tab's box alongside the list's own slide. */
  function sendThumb(to: Box, transition: { duration: number; ease: string }) {
    const thumb = thumbRef.current
    if (!thumb) return
    const timing = `${transition.duration}ms ${transition.ease}`
    thumb.style.transition = reducedMotion ? 'none' : `transform ${timing}, width ${timing}`
    thumb.style.width = `${to.width}px`
    thumb.style.transform = `translate(${to.left}px, ${to.top}px)`
  }

  /** Sends the thumb back to the current tab after a swipe that did not
   * change it, the same way SlidingThumb would have placed it. */
  function settleThumb() {
    const thumb = thumbRef.current
    const current = tabRefs.current[GAME_STATUSES[indexRef.current]]
    if (!thumb || !current) return
    thumb.style.transition = ''
    thumb.style.width = `${current.offsetWidth}px`
    thumb.style.transform = `translate(${current.offsetLeft}px, ${current.offsetTop}px)`
  }

  // A new tab, from a tap, a key or a swipe, slides the track over and lets
  // the viewport's height follow. The very first placement is instant.
  useLayoutEffect(() => {
    indexRef.current = index
    const transition = settled.current
      ? (releaseTransition.current ?? { duration: SLIDE_MS, ease: TAP_EASE })
      : null
    releaseTransition.current = null
    moveTrack(0, transition)
    fitViewport(transition)
    settled.current = true
    // Only a change of tab should slide anything: the two helpers read refs
    // and reducedMotion, and are new functions on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index])

  // A list that changes length (a game added, or moved to another status)
  // resizes the viewport at once: only a change of tab animates it.
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => fitViewport(null))
    for (const panel of Object.values(panelRefs.current)) if (panel) observer.observe(panel)
    return () => observer.disconnect()
    // The panels are there from the first render and stay; fitViewport reads
    // refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Once a swipe has started, the page must not scroll under it. Touch
  // events are the only way to say so mid-gesture, and React only listens to
  // them passively. A swipe rarely goes perfectly flat, so without this the
  // page crept up or down along with it, and the little fling it left behind
  // took the next tap to stop, which then did nothing.
  useEffect(() => {
    const track = trackRef.current
    if (!track) return
    function handleTouchMove(event: TouchEvent) {
      if (swipe.current?.dragging && event.cancelable) event.preventDefault()
    }
    track.addEventListener('touchmove', handleTouchMove, { passive: false })
    return () => track.removeEventListener('touchmove', handleTouchMove)
  }, [])

  // The arrow keys move between the tabs, wrapping around, and Home and End
  // jump to the first and last: only the selected tab is in the Tab order.
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const last = GAME_STATUSES.length - 1
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % GAME_STATUSES.length
        : event.key === 'ArrowLeft'
          ? (index + last) % GAME_STATUSES.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null
    if (next === null) return
    event.preventDefault()
    const status = GAME_STATUSES[next]
    setTab(status)
    tabRefs.current[status]?.focus()
  }

  /** Drops the layer a touch promoted the track to, when it turned out to be
   * a tap or a scroll and nothing is left to animate. */
  function unpromote() {
    if (trackRef.current) trackRef.current.style.willChange = ''
  }

  /** The list's offset for a finger at `x`, and the tab it is heading for,
   * if there is one that way. */
  function dragOffset(current: Swipe, x: number): { offset: number; target: number | null } {
    const offset = current.base + x - current.startX
    const target = indexRef.current - Math.sign(offset)
    if (offset === 0 || !GAME_STATUSES[target]) return { offset: offset * EDGE_RESISTANCE, target: null }
    return { offset, target }
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    // Whatever the last swipe left behind, this is a new touch.
    swallowClick.current = false
    // A mouse keeps clicking the tabs: a drag with it would also fight
    // selecting text.
    if (event.pointerType === 'mouse' || !event.isPrimary) return
    const viewport = viewportRef.current
    const track = trackRef.current
    if (!viewport || !track) return

    const width = viewport.clientWidth - 8
    // A list still sliding is caught where it is, as in any app that pages
    // with a swipe, rather than jumping to where it was going.
    const rest = -indexRef.current * (width + PANEL_GAP)
    const at = new DOMMatrixReadOnly(getComputedStyle(track).transform).m41
    const base = Math.abs(at - rest) >= 1 ? at - rest : 0
    const caught = base !== 0
    if (caught) moveTrack(base, null)

    track.style.willChange = 'transform'
    swipe.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      base,
      caught,
      dragging: caught,
      width,
      tabs: GAME_STATUSES.map((status) => {
        const element = tabRefs.current[status]
        return { left: element?.offsetLeft ?? 0, top: element?.offsetTop ?? 0, width: element?.offsetWidth ?? 0 }
      }),
      samples: [{ x: event.clientX, t: event.timeStamp }],
    }
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const current = swipe.current
    if (!current || event.pointerId !== current.pointerId) return

    if (!current.dragging) {
      const dx = event.clientX - current.startX
      const dy = event.clientY - current.startY
      // Down first: the page scrolls, and the browser takes the touch over.
      if (Math.abs(dy) > SLOP && Math.abs(dy) >= Math.abs(dx)) {
        swipe.current = null
        unpromote()
        return
      }
      if (Math.abs(dx) <= SLOP) return
      // From here the list sits under the finger exactly: it jumps the slop
      // once, on the first move, instead of trailing by it all along.
      current.dragging = true
      try {
        event.currentTarget.setPointerCapture(event.pointerId)
      } catch {
        // A pointer that is already gone: the move still works without it.
      }
    }

    const { offset, target } = dragOffset(current, event.clientX)
    moveTrack(offset, null)
    if (target !== null) {
      leanThumb(current.tabs[indexRef.current], current.tabs[target], Math.min(Math.abs(offset) / current.width, 1))
    }

    current.samples.push({ x: event.clientX, t: event.timeStamp })
    while (current.samples.length > 2 && event.timeStamp - current.samples[0].t > SPEED_WINDOW_MS) {
      current.samples.shift()
    }
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    const current = swipe.current
    if (!current || event.pointerId !== current.pointerId) return
    swipe.current = null
    if (!current.dragging) {
      unpromote()
      return
    }

    // The finger leaving a card it dragged is not a tap on it, and neither
    // is one that only caught a sliding list.
    swallowClick.current = true

    const { offset, target } = dragOffset(current, event.clientX)
    const first = current.samples[0]
    const elapsed = event.timeStamp - first.t
    // Positive when moving the way the list is offset, away from its rest.
    const speed = elapsed > 0 ? ((event.clientX - first.x) / elapsed) * Math.sign(offset) : 0
    const moved = event.clientX !== current.startX
    const far = Math.abs(offset) > current.width * COMMIT_SHARE
    const flick = speed > COMMIT_SPEED

    if (target !== null && moved && (far || flick)) {
      // Everything starts moving here, on the finger lifting, rather than
      // once React has re-rendered the four lists for the new tab: that
      // took long enough on a phone for the list to visibly stop first. The
      // effect then finds it all already on its way and leaves it be.
      const transition = glide(current.width + PANEL_GAP - Math.abs(offset), Math.max(0, speed))
      releaseTransition.current = transition
      indexRef.current = target
      moveTrack(0, transition)
      fitViewport(transition)
      sendThumb(current.tabs[target], transition)
      setTab(GAME_STATUSES[target])
    } else {
      moveTrack(0, glide(Math.abs(offset), Math.max(0, -speed)))
      settleThumb()
    }
  }

  function handlePointerCancel(event: PointerEvent<HTMLDivElement>) {
    const current = swipe.current
    if (!current || event.pointerId !== current.pointerId) return
    swipe.current = null
    if (!current.dragging) {
      unpromote()
      return
    }
    moveTrack(0, { duration: SLIDE_MS, ease: TAP_EASE })
    settleThumb()
  }

  function handleClickCapture(event: MouseEvent<HTMLDivElement>) {
    if (!swallowClick.current) return
    swallowClick.current = false
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <div className="flex flex-col gap-3">
      <div
        role="tablist"
        aria-label="Status"
        onKeyDown={handleKeyDown}
        className="relative flex items-center gap-0.5 rounded-control bg-sunken p-0.5"
      >
        <SlidingThumb selected={tab} thumbRef={thumbRef} />
        {GAME_STATUSES.map((status) => {
          const selected = status === tab
          return (
            <button
              key={status}
              ref={(element) => {
                tabRefs.current[status] = element
              }}
              id={`${id}-${status}`}
              type="button"
              role="tab"
              aria-selected={selected}
              data-selected={selected}
              data-no-tap
              aria-controls={`${id}-panel-${status}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setTab(status)}
              className={[
                // Sized to their labels (flex-auto) rather than equal, so that
                // a long count takes room from the short labels and not from
                // its own. Whatever is left over is shared out evenly, so the
                // padding only shows once that runs out, on the narrowest
                // phones.
                // The pseudo-element stretches the 32px tab to a 44px touch
                // target without changing how it looks.
                'relative flex h-8 min-w-0 flex-auto items-center justify-center gap-1 rounded-[3px] px-0.5 text-xs font-medium transition-colors duration-75',
                'before:absolute before:inset-x-0 before:-inset-y-1.5',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                selected ? 'text-ink' : 'text-ink-faint hover:text-ink-muted',
              ].join(' ')}
            >
              <span className="truncate">{STATUS_LABELS[status]}</span>
              <span className={`tabular-nums ${selected ? 'text-ink-muted' : ''}`}>{byStatus[status].length}</span>
            </button>
          )
        })}
      </div>

      {/* Clips the lists beside the current one. The 4px of padding, taken
          back by the negative margin, keep the cards' shadows and focus
          rings from being clipped with them. */}
      <div ref={viewportRef} className="-m-1 overflow-clip p-1">
        <div
          ref={trackRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onClickCapture={handleClickCapture}
          // Promoted to its own layer from the moment a finger lands, and
          // back once it has come to rest.
          onTransitionEnd={(event) => {
            if (event.target === event.currentTarget && !swipe.current) event.currentTarget.style.willChange = ''
          }}
          className="flex touch-pan-y touch-pinch-zoom items-start"
          style={{ gap: PANEL_GAP }}
        >
          {GAME_STATUSES.map((status) => {
            const games = byStatus[status]
            return (
              <div
                key={status}
                ref={(element) => {
                  panelRefs.current[status] = element
                }}
                id={`${id}-panel-${status}`}
                role="tabpanel"
                aria-labelledby={`${id}-${status}`}
                // Only the current list can be reached; the others are on
                // screen only while a swipe or a slide shows them.
                inert={status !== tab}
                className="flex w-full shrink-0 flex-col gap-1.5"
              >
                {games.length === 0 ? (
                  <Empty>{STATUS_PURPOSES[status]}</Empty>
                ) : (
                  <div className="grid grid-cols-1 gap-1.5 min-[480px]:grid-cols-2">
                    {games.slice(0, VISIBLE_GAMES).map((game) => (
                      // Only Playing keeps its covers: it holds a few games,
                      // the ones being played now. A full-width cover per
                      // Played game made ten of them several screens long.
                      <GameCard
                        key={game.id}
                        game={game}
                        compact={status !== 'playing'}
                        onClick={() => onOpenGame(game)}
                      />
                    ))}
                  </div>
                )}
                {games.length > VISIBLE_GAMES && (
                  <MenuLink
                    to={showAllHref(status)}
                    label={`All ${STATUS_LABELS[status]} games`}
                    className="flex h-9 items-center justify-center gap-0.5 rounded-control text-[13px] font-medium text-ink-muted transition-colors duration-75 hover:bg-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                  >
                    Show all ({games.length})
                    <ChevronRightIcon className="size-4" />
                  </MenuLink>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
