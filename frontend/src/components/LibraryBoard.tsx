import { Fragment, memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'

import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { SortableContext, useSortable, type SortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'

import { useEdgeFade } from '../hooks/useEdgeFade'
import { errorMessage } from '../api/client'
import { useUpdateGame } from '../queries/useGames'
import { EASE_MOVE, MOVE_MS } from '../lib/motion'
import { showFailure } from '../lib/notice'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { useNearItems } from '../hooks/useNearItems'
import { useOffline } from '../queries/useOffline'
import { gameInput } from '../lib/gameInput'
import { compareForBoard, sameDateGroup } from '../lib/gameSort'
import { GAME_STATUSES, STATUS_DOT, STATUS_LABELS, STATUS_PURPOSES, type Game, type GameStatus } from '../types/game'
import { Empty } from './Empty'
import { GameCard } from './GameCard'

interface LibraryBoardProps {
  /** The library by status, each column in its board order. */
  byStatus: Record<GameStatus, Game[]>
  onOpenGame: (game: Game) => void
}

/**
 * The Library as four status columns side by side, the Dashboard's from
 * `lg` up: a card dragged to another column changes the game's status, and
 * one dragged among the cards of its own logged date reorders them. There
 * is no dragging on a touch screen or while offline.
 */
export function LibraryBoard({ byStatus: saved, onOpenGame }: LibraryBoardProps) {
  const updateGame = useUpdateGame()
  const offline = useOffline()
  const [moved, setMoved] = useState<Moved | null>(null)
  // The same function from one render to the next, so that a card whose
  // game has not changed does not render again (see BoardCard).
  const onOpenGameRef = useRef(onOpenGame)
  useLayoutEffect(() => {
    onOpenGameRef.current = onOpenGame
  })
  const openGame = useCallback((game: Game) => onOpenGameRef.current(game), [])
  const byStatus = useMemo(() => showMoves(saved, moved), [saved, moved])
  const all = useMemo(() => GAME_STATUSES.flatMap((status) => byStatus[status]), [byStatus])
  const [activeGame, setActiveGame] = useState<Game | undefined>(undefined)
  // Which column to highlight as the drop target. Tracked separately from
  // dnd-kit's own per-column isOver (which only lights up when the pointer
  // is over the column's own empty space, not over one of its cards) so the
  // whole column reads as the target regardless of where in it the pointer
  // is. This never touches a SortableContext's items, just a status value,
  // so it cannot fight dnd-kit's own transform bookkeeping.
  const [hoveredColumn, setHoveredColumn] = useState<GameStatus | null>(null)

  /** Where a same-column reorder would land, for the blue line drawn between
   * cards during a drag: `beforeId: null` means "at the end of the
   * column". Only ever set while hovering a valid reorder target (same
   * column, same tie group as the dragged card, see sameDateGroup); a drag
   * that would just change status, or that crosses into a different date
   * tie group, clears it instead; the whole column is already highlighted
   * for those via `hoveredColumn`. */
  const [dropIndicator, setDropIndicator] = useState<{ status: GameStatus; beforeId: number | null } | null>(null)

  // Drag-and-drop fights the browser's own touch scrolling on a coarse
  // (touch) pointer: the board ends up either impossible to scroll or
  // dragging cards by accident. Rather than tune activation constraints
  // around that, it is simplest to just not offer dragging at all when
  // there is no fine pointer to use it with.
  const isTouchDevice = useMediaQuery('(pointer: coarse)')

  // A small activation distance so a plain click still opens the panel: only
  // a real drag (pointer actually moving) starts one.
  const pointerSensor = useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  // Always this one: DndContext watches its sensors in a hook that must get
  // as many each time, so dragging is turned off on the cards instead (see
  // `draggable` below).
  const sensors = useSensors(pointerSensor)
  // Not on touch devices (see `isTouchDevice` above), nor while offline,
  // when a drop could not be saved.
  const draggable = !isTouchDevice && !offline

  // The card just dropped, until the board shows it in its new place (see
  // revealCard).
  const droppedRef = useRef<{ id: number; status: GameStatus } | null>(null)
  // A layout effect, so that it runs before dnd-kit's drop animation
  // measures the card: finding it on screen, that skips its own scroll,
  // which centres the card and moves the page along with the column.
  useLayoutEffect(() => {
    const dropped = droppedRef.current
    if (!dropped || !byStatus[dropped.status].some((g) => g.id === dropped.id)) return
    droppedRef.current = null
    const card = boardCard(dropped.id)
    if (card) revealCard(card)
  }, [byStatus])

  /** Which column an id (a card's, or a column's own drop-target id) belongs
   * to. */
  function containerOf(id: number | string): GameStatus | undefined {
    if (typeof id === 'string' && id.startsWith('column-')) {
      return id.slice('column-'.length) as GameStatus
    }
    return GAME_STATUSES.find((status) => byStatus[status].some((g) => g.id === id))
  }

  /** Saves a move. A failed one puts the card back and says why. Through
   * the promise rather than mutate's own onError, which only the last of
   * several saves in a row would reach. A `quiet` one, which only makes
   * room for another, is left out of the console. */
  function saveGame(game: Game, changes: Move, quiet = false) {
    setMoved((current) => {
      const moves = new Map(current?.on === saved ? current.moves : undefined)
      moves.set(game.id, { ...moves.get(game.id), ...changes })
      return { on: saved, moves }
    })
    updateGame
      .mutateAsync({ id: game.id, input: gameInput(game, changes), quiet })
      .catch((error: unknown) => showFailure(`Not moved. ${errorMessage(error)}`))
  }

  function handleDragStart(event: DragStartEvent) {
    setActiveGame(all.find((g) => g.id === event.active.id))
  }

  function handleDragOver(event: DragOverEvent) {
    const next = event.over ? (containerOf(event.over.id) ?? null) : null
    setHoveredColumn((current) => (current === next ? current : next))
  }

  /** The pointer's live vertical position, derived from where the drag
   * started (`activatorEvent`, a PointerEvent: the only sensor in use is
   * PointerSensor) plus how far it has moved since (`delta`).
   *
   * Used instead of the dragged card's own rect for above/below math: that
   * rect's height is the dragged card's (full cover art and all when it has
   * one), so comparing it against a target's midpoint made the threshold
   * swing with whichever card happened to be dragged, and made landing at
   * the very top of a column (where there is no card above to grab the
   * midpoint from) unreliable specifically for image cards. The pointer
   * itself has no height to distort the comparison. */
  function pointerY(event: DragMoveEvent | DragEndEvent): number | null {
    const activator = event.activatorEvent
    if (!(activator instanceof PointerEvent)) return null
    return activator.clientY + event.delta.y
  }

  /** Where a drop right now would insert `dragged`: the single source of
   * truth for both the live blue-line preview (handleDragMove) and the
   * actual commit (handleDragEnd). Deliberately not restricted to the
   * dragged card's own column: dragging straight into another column and
   * landing at a precise spot in one motion is the whole point; a second
   * drag, just to reorder within the column it just arrived in, is exactly
   * what this avoids.
   *
   * Taking `pointer` as a parameter rather than reading it off `active`
   * itself is what lets handleDragEnd reuse this: recomputing fresh from
   * the drop event's own final position, instead of trusting whatever the
   * last onDragMove call happened to leave in state, is what keeps a drop
   * accurate even on the rare pointer sequence that jumps straight to its
   * final position without a move event in between. */
  function resolveDropIndicator(
    dragged: Game,
    overId: number | string | undefined,
    pointer: number | null,
  ): { status: GameStatus; beforeId: number | null } | null {
    if (overId == null) return null

    const status = containerOf(overId)
    if (!status) return null

    const target = all.find((g) => g.id === overId)
    const column = byStatus[status]

    if (target && target.id === dragged.id) {
      // Hovering dragged's own placeholder: `SortableGameCard` keeps it in
      // the layout (just invisible) while dragging rather than removing it,
      // so dragging back over its own original spot collides with itself,
      // not a neighboring card. Treating that as "hovering empty space"
      // (below) would always resolve to "drop at the end", while landing there
      // should instead put it right back where it already is, before
      // whatever card originally followed it.
      const draggedIndex = column.findIndex((g) => g.id === dragged.id)
      const nextGame = column[draggedIndex + 1]
      return nextGame ? { status, beforeId: nextGame.id } : { status, beforeId: null }
    }

    if (!target) {
      // Hovering the column's own empty space rather than a card. Only
      // worth a "drop at the end" cue if dragged's tie group actually has
      // members here to land after; otherwise there is no reorder to
      // preview, just a plain status change once dropped.
      const hasGroupHere = column.some((g) => g.id !== dragged.id && sameDateGroup(g, dragged))
      return hasGroupHere ? { status, beforeId: null } : null
    }

    // Reordering only ever breaks a tie: a target already sitting on a
    // different logged date stays there no matter where the pointer lands.
    if (!sameDateGroup(dragged, target)) return null
    // Where the card is now, as collisionAtPointer measures it, rather than
    // where dnd-kit measured it when the drag began: the column may have
    // scrolled since.
    const rect = boardCard(target.id)?.getBoundingClientRect()
    if (pointer == null || !rect) return null

    const targetIndex = column.findIndex((g) => g.id === target.id)
    const pointerIsAboveTarget = pointer < rect.top + rect.height / 2
    const beforeId = pointerIsAboveTarget ? target.id : (column[targetIndex + 1]?.id ?? null)
    return { status, beforeId }
  }

  /** Recomputes the drop-line preview on every pointer move, not just when
   * `over` changes (onDragOver): the target card stays the same as the
   * pointer crosses its own vertical midpoint, but which side of it the
   * card would land on flips, and that has to track the pointer live. */
  function handleDragMove(event: DragMoveEvent) {
    const dragged = all.find((g) => g.id === event.active.id)
    const next = dragged ? resolveDropIndicator(dragged, event.over?.id, pointerY(event)) : null
    // Most moves leave the line where it is: the board renders only when
    // it moves.
    setDropIndicator((current) =>
      current?.status === next?.status && current?.beforeId === next?.beforeId ? current : next,
    )
  }

  function clearDrag() {
    setActiveGame(undefined)
    setHoveredColumn(null)
    setDropIndicator(null)
  }

  function handleDragEnd(event: DragEndEvent) {
    clearDrag()

    const { active, over } = event
    if (!over) return

    const dragged = all.find((g) => g.id === active.id)
    if (!dragged) return

    const destStatus = containerOf(over.id)
    if (!destStatus) return

    // Recomputed fresh from this event's own position rather than read back
    // from state: see resolveDropIndicator's doc comment.
    const indicator = resolveDropIndicator(dragged, over.id, pointerY(event))

    // No usable reorder cue for this drop (a different tie group, or an
    // empty column with no matching group to land among): status is the
    // only thing decided here; position settles on its own via the date
    // sort, same as dropping anywhere in a column normally would.
    if (!indicator) {
      if (destStatus !== dragged.status) {
        droppedRef.current = { id: dragged.id, status: destStatus }
        saveGame(dragged, { status: destStatus })
      }
      return
    }
    droppedRef.current = { id: dragged.id, status: destStatus }

    // The destination tie group with dragged inserted exactly where the
    // drop-line indicator showed it landing, the same computation whether
    // dragged already belonged here (an ordinary same-column reorder) or is
    // arriving fresh from another column, which is what lets one drag both
    // change status and land in the right spot at once.
    const group = byStatus[destStatus].filter((g) => g.id !== dragged.id && sameDateGroup(g, dragged))
    const insertAt = indicator.beforeId == null ? group.length : group.findIndex((g) => g.id === indicator.beforeId)
    const ordered = [...group.slice(0, insertAt), dragged, ...group.slice(insertAt)]

    const droppedAt = ordered.findIndex((g) => g.id === dragged.id)
    const prev = ordered[droppedAt - 1]
    const next = ordered[droppedAt + 1]
    const position =
      prev && next ? (prev.position + next.position) / 2 : prev ? prev.position + 1 : next ? next.position - 1 : 0

    // The midpoint must land strictly between the two neighbors. It does
    // not when they share a position (a bulk import leaves every game in a
    // group on the same one, most commonly 0), since averaging two equal
    // values gives the same value back, nor when a gap has been halved so
    // often that no number is left inside it. Then the whole group is
    // renumbered to plain 0..n-1 (the order this very drop produced), which
    // also clears every other shared position in it, so later drops there
    // are a single save again.
    const fits = (!prev || position > prev.position) && (!next || position < next.position)
    if (!fits) {
      // Only the card dropped is said in the console: the rest only make
      // room for it.
      ordered.forEach((g, index) => {
        if (g.id === dragged.id) saveGame(g, { status: destStatus, position: index })
        else if (g.position !== index) saveGame(g, { position: index }, true)
      })
      return
    }

    saveGame(dragged, { status: destStatus, position })
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionAtPointer}
      // dnd-kit's default auto-scroll hunts for the nearest scrollable
      // ancestor of whatever the pointer is over, which, mid-drag, is often
      // a column's own internal scroll area (`BoardColumn`'s
      // `overflow-y-auto`), not the page. That produced a disorienting,
      // hard-to-predict scroll jump during ordinary drags that had nothing
      // to do with reaching a viewport edge. Every column is already
      // height-capped to fit the calendar (see Dashboard), so nothing
      // here actually needs auto-scrolling: off.
      autoScroll={false}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragMove={handleDragMove}
      onDragEnd={handleDragEnd}
      onDragCancel={clearDrag}
    >
      <div className="grid grid-cols-4 gap-x-4 xl:min-h-0 xl:flex-1 xl:grid-rows-1">
        {GAME_STATUSES.map((status) => (
          <div
            key={status}
            data-board-column={status}
            className="flex min-h-0 min-w-0 flex-col gap-1.5"
          >
            <p className="flex items-center gap-1.5 px-1.5 text-xs font-medium text-ink-faint">
              <span className={`size-1.5 rounded-full ${STATUS_DOT[status]}`} aria-hidden="true" />
              {STATUS_LABELS[status]} · {byStatus[status].length}
            </p>
            <SortableContext
              items={byStatus[status].map((g) => g.id)}
              strategy={staticList}
            >
              <BoardColumn
                status={status}
                games={byStatus[status]}
                isHovered={hoveredColumn === status}
                dropBefore={dropIndicator?.status === status ? dropIndicator.beforeId : undefined}
                draggable={draggable}
                onOpenGame={openGame}
              />
            </SortableContext>
          </div>
        ))}
      </div>

      <DragOverlay dropAnimation={{ duration: MOVE_MS, easing: EASE_MOVE }}>
        {activeGame && (
          <div className="w-64 rotate-2 scale-105 opacity-95 shadow-drag">
            <GameCard game={activeGame} onClick={() => {}} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}

/** The cards stay where they are during a drag, the dragged one included
 * (invisible): the drop line shows where it would land. dnd-kit's own
 * sorting moved them out of the way as well, so the line and the cards
 * disagreed, and the pointer ended up over a card that had moved under
 * it. */
const staticList: SortingStrategy = () => null

function boardCard(id: number): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-board-card="${id}"]`)
}

/** What a drop lands on: the card under the pointer or, in the gap above
 * it, that card; below a column's last card, or over its empty space, the
 * column. Both go by the pointer and by where the cards are now, the same
 * as the drop line, so a drop lands where the line shows. dnd-kit's own
 * collisions go by the dragged card's centre and by where the cards were
 * when the drag began, and the dragged card is a full one, taller than a
 * compact card: over a long column they picked the column itself, which
 * drops at the end, or a card next to the one under the pointer. Between
 * columns there is nothing to land on. */
const collisionAtPointer: CollisionDetection = ({ pointerCoordinates, droppableContainers }) => {
  if (!pointerCoordinates) return []
  const { x, y } = pointerCoordinates
  const column = document
    .elementsFromPoint(x, y)
    .find((element): element is HTMLElement => element instanceof HTMLElement && Boolean(element.dataset.boardColumn))
  if (!column) return []
  const card = Array.from(column.querySelectorAll<HTMLElement>('[data-board-card]')).find(
    (element) => element.getBoundingClientRect().bottom > y,
  )
  const id = card ? Number(card.dataset.boardCard) : `column-${column.dataset.boardColumn}`
  return droppableContainers.some((container) => container.id === id) ? [{ id }] : []
}

type Move = Partial<Pick<Game, 'status' | 'position'>>

/** The cards just dropped, by id, and the games they were dropped on. */
interface Moved {
  on: Record<GameStatus, Game[]>
  moves: Map<number, Move>
}

/** The board with the cards just dropped in their new places, in the same
 * render as the drop. The saved games only catch up a moment later (the
 * cache tells React on a timer), after dnd-kit has measured the card for
 * its drop animation, which then flew it back to its old column first.
 * The moves apply only to the games they were made on, so they drop away
 * by themselves once the saved games change, whether the save went through
 * or was rolled back. */
function showMoves(saved: Record<GameStatus, Game[]>, moved: Moved | null): Record<GameStatus, Game[]> {
  if (!moved || moved.on !== saved) return saved
  const groups: Record<GameStatus, Game[]> = { wishlist: [], pending: [], playing: [], played: [] }
  for (const status of GAME_STATUSES) {
    for (const game of saved[status]) {
      const move = moved.moves.get(game.id)
      const shown = move ? { ...game, ...move } : game
      groups[shown.status].push(shown)
    }
  }
  for (const status of GAME_STATUSES) groups[status].sort(compareForBoard)
  return groups
}

/** Brings a card that was just dropped on screen, if it landed out of
 * sight: by scrolling its column to the part of it that is on screen, and
 * the page only as far as the column alone cannot show the whole card. */
function revealCard(card: HTMLElement) {
  const column = card.parentElement
  if (column) {
    // Kept clear of the column's faded edges (see useEdgeFade).
    const margin = 16
    const bounds = column.getBoundingClientRect()
    const top = Math.max(bounds.top, 0) + margin
    const bottom = Math.min(bounds.bottom, window.innerHeight) - margin
    const rect = card.getBoundingClientRect()
    if (rect.top < top) column.scrollTop -= top - rect.top
    else if (rect.bottom > bottom) column.scrollTop += rect.bottom - bottom
  }
  // A no-op once the card is in full view.
  card.scrollIntoView({ block: 'nearest' })
}

/** The line that marks where a dragged card will land, drawn in the middle
 * of the gap between two cards without taking any room: its margins give
 * back the column's gap (gap-1.5) it adds. Had it pushed the cards below
 * it down, a pointer near a card's middle would be on the other half once
 * the line showed, and the drop would land a place away from the line. */
function DropIndicator() {
  return (
    <div aria-hidden="true" className="relative -my-[3px] h-0 shrink-0">
      <div className="absolute inset-x-0 -top-px h-0.5 rounded-full bg-accent" />
    </div>
  )
}

/** How many cards a column has room for at most, going by its `max-h` and by
 * how low a card can be. */
const COMPACT_CARDS = 18
const FULL_CARDS = 6

/** A status column's drop target: its own droppable, so a column with no
 * cards (or space below the last one) still accepts a drag. It scrolls by
 * itself, and only the cards near what it shows are drawn whole.
 *
 * Highlighting comes from `isHovered` (the board's own dragOver tracking)
 * rather than this hook's own `isOver`: that one only lights up over the
 * column's empty space, not over any of its cards, which left most of a full
 * column dead for the purpose of showing it as the drop target. */
function BoardColumn({
  status,
  games,
  isHovered,
  dropBefore,
  draggable,
  onOpenGame,
}: {
  status: GameStatus
  games: Game[]
  isHovered: boolean
  /** The card the drop line is over, `null` at the end of the column. */
  dropBefore: number | null | undefined
  draggable: boolean
  onOpenGame: (game: Game) => void
}) {
  const compact = status === 'wishlist' || status === 'pending'
  const listRef = useRef<HTMLDivElement>(null)
  const isNear = useNearItems(listRef, games, compact ? COMPACT_CARDS : FULL_CARDS)
  const { setNodeRef } = useDroppable({ id: `column-${status}`, data: { status } })
  const fadeRef = useEdgeFade('y')
  // One stable callback for all, handing back the fade's cleanup: React
  // calls that instead of calling the ref with null, so the drop target is
  // let go of there too.
  const ref = useCallback(
    (node: HTMLDivElement | null) => {
      listRef.current = node
      setNodeRef(node)
      const cleanup = fadeRef(node)
      return () => {
        listRef.current = null
        setNodeRef(null)
        cleanup?.()
      }
    },
    [setNodeRef, fadeRef],
  )
  return (
    <div
      ref={ref}
      data-list-scroll
      className={[
        'flex max-h-[540px] flex-col gap-1.5 overflow-y-auto rounded-control p-1 transition-colors duration-150 xl:max-h-[720px] xl:min-h-0 xl:flex-1',
        isHovered ? 'bg-hover ring-2 ring-accent/30' : '',
      ].join(' ')}
    >
      {games.length === 0 && <Empty>{STATUS_PURPOSES[status]}</Empty>}
      {games.map((game, index) => (
        <Fragment key={game.id}>
          {dropBefore === game.id && <DropIndicator />}
          <SortableGameCard
            game={game}
            draggable={draggable}
            compact={compact}
            near={isNear(index)}
            onOpenGame={onOpenGame}
          />
        </Fragment>
      ))}
      {dropBefore === null && <DropIndicator />}
    </div>
  )
}

/** Wraps GameCard with drag-and-drop: the card itself stays purely visual.
 *
 * `draggable` is false on touch devices (see `isTouchDevice` in LibraryBoard),
 * where dragging fights the browser's own touch scrolling, and while
 * offline: cards fall back to being plain, non-draggable list items. `touch-none` is skipped
 * along with the drag handlers themselves: it exists only to keep a touch
 * drag from also scrolling the page, and would otherwise block scrolling
 * the column entirely once dragging itself is gone. */
const SortableGameCard = memo(function SortableGameCard({
  game,
  draggable,
  compact,
  near,
  onOpenGame,
}: {
  game: Game
  draggable: boolean
  compact: boolean
  near: boolean
  onOpenGame: (game: Game) => void
}) {
  // Without dnd-kit's attributes (a role of button and a tab stop): with
  // no keyboard sensor they only added a second stop before the card's
  // own button, which did nothing.
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: game.id,
    data: { status: game.status },
    disabled: !draggable,
  })

  return (
    <div
      ref={setNodeRef}
      data-board-card={game.id}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={[draggable ? 'touch-none' : '', isDragging ? 'opacity-0' : ''].join(' ')}
      {...(draggable ? listeners : undefined)}
    >
      <BoardCard game={game} compact={compact} near={near} onOpenGame={onOpenGame} />
    </div>
  )
})

/** The card itself, which renders only when its game changes. Its wrapper
 * above renders on every move of a drag, as dnd-kit tells each one where
 * the drag is, and drawing every card of a large library each time made a
 * drag stutter. */
const BoardCard = memo(function BoardCard({
  game,
  compact,
  near,
  onOpenGame,
}: {
  game: Game
  compact: boolean
  near: boolean
  onOpenGame: (game: Game) => void
}) {
  return <GameCard game={game} onClick={() => onOpenGame(game)} compact={compact} near={near} />
})
