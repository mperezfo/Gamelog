import { useEffect, useRef, useState, type PointerEvent } from 'react'

import { errorMessage } from '../api/client'
import { COMMANDS } from '../commands/catalogue'
import { keyText } from '../commands/keys'
import { useCommand } from '../commands/registry'
import { useVimKeysOn } from '../hooks/useVimKeys'
import { EASE_MOVE, MOVE_MS } from '../lib/motion'
import { dismissNotice, showFailure, useNotice, type Notice } from '../lib/notice'

/** How long a notice stays, unless pointed at: what went wrong takes longer
 * to read. */
const SHOWN_MS = { usual: 6000, failed: 10_000 }

/** How a notice comes: what went wrong also shakes a little once in its
 * place, so that it is not missed. */
const COMING = {
  usual: 'animate-notice-in',
  failed: 'animate-notice-failed',
}

/** How a notice goes: back the way it came once its time is up or it is
 * dismissed, or with a quick fade once its action is done, as what it
 * reported is undone. */
const LEAVING = {
  expired: 'animate-notice-out',
  done: 'animate-disappear',
}

/**
 * The notice of the moment (see showNotice), low in the middle of the
 * screen, clear of the phone's gesture bar: one at a time, each replacing
 * the last. It goes by itself after a few seconds, or as soon as its action
 * is done; pointed at or focused, it waits. A right-click or a swipe to the
 * side puts it away sooner.
 */
export function NoticeBar() {
  const notice = useNotice()
  return (
    // Always there, even empty: a screen reader tends to skip a live region
    // that appears together with its message.
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 z-[70] flex justify-center px-4"
      style={{ bottom: 'calc(env(safe-area-inset-bottom) + var(--bottom-bar, 0px) + 1rem)' }}
    >
      {/* Keyed, so that a new notice starts afresh: its own time, its own
          way in. */}
      {notice && <NoticeBox key={notice.id} notice={notice} />}
    </div>
  )
}

function NoticeBox({ notice }: { notice: Notice }) {
  const [held, setHeld] = useState(false)
  const [busy, setBusy] = useState(false)
  const [leaving, setLeaving] = useState<keyof typeof LEAVING | null>(null)
  const swipe = useSwipeAway(() => dismissNotice(notice.id), setHeld)
  const { action } = notice
  const kind = notice.failed ? 'failed' : 'usual'
  const vimKeysOn = useVimKeysOn()
  // Its key always works, but is only drawn for whoever was on the keyboard
  // as the notice came up: on the mouse, the button is right there.
  const [onKeyboard] = useState(() => document.documentElement.dataset.input === 'keyboard')

  function leave(how: keyof typeof LEAVING) {
    // With no animation to wait for, it goes at once.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) dismissNotice(notice.id)
    else setLeaving(how)
  }

  function act() {
    if (!action) return
    setBusy(true)
    action
      .run()
      .then(
        () => leave('done'),
        (error: unknown) => showFailure(`Not undone. ${errorMessage(error)}`),
      )
      .finally(() => setBusy(false))
  }

  useCommand(COMMANDS.undo, { run: act, enabled: vimKeysOn && Boolean(action) && !busy && !leaving })

  useEffect(() => {
    if (held || busy || leaving) return
    const timer = setTimeout(() => leave('expired'), SHOWN_MS[kind])
    return () => clearTimeout(timer)
    // leave only reads the notice, which this box is keyed by.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held, busy, leaving])

  return (
    <div
      ref={swipe.ref}
      {...swipe.handlers}
      onPointerEnter={(event) => event.pointerType === 'mouse' && setHeld(true)}
      onPointerLeave={(event) => event.pointerType === 'mouse' && setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      // Right-clicked, it goes, the way it would once its time is up: the
      // mouse's counterpart of a finger swiping it away.
      onContextMenu={(event) => {
        event.preventDefault()
        // A finger held on it is a press to read it, not to put it away.
        const touch = 'pointerType' in event.nativeEvent && event.nativeEvent.pointerType === 'touch'
        if (!touch && !leaving && !busy) leave('expired')
      }}
      onAnimationEnd={(event) => {
        if (leaving && event.target === event.currentTarget) dismissNotice(notice.id)
      }}
      className={`flex max-w-full touch-pan-y items-center gap-3 rounded-control py-1.5 pl-3 text-[13px] shadow-tooltip ${action ? 'pr-1.5' : 'pr-3'} ${
        kind === 'failed' ? 'bg-failure text-ink sm:max-w-[460px]' : 'bg-tooltip text-tooltip-ink'
      } ${leaving ? `pointer-events-none ${LEAVING[leaving]}` : `pointer-events-auto ${COMING[kind]}`} motion-reduce:animate-none`}
    >
      {/* A pixel down, here and in the button: the app font's letters sit
          high in their line, and in a box this snug that shows. What went
          wrong is said whole, on as many lines as it takes. */}
      <span className={`relative top-px min-w-0 ${kind === 'failed' ? 'text-pretty wrap-anywhere' : 'truncate'}`}>
        {notice.message}
      </span>
      {action && (
        <button
          type="button"
          disabled={busy}
          onClick={act}
          aria-keyshortcuts={vimKeysOn ? 'u' : undefined}
          // While it runs, only dimmed: a label that changed would change
          // the button's width just before the notice goes.
          className="flex shrink-0 items-center gap-1.5 rounded-[4px] px-2 py-1 font-medium transition-[background-color,opacity] duration-75 hover:bg-white/15 disabled:opacity-60"
        >
          <span className="relative top-px">{action.label}</span>
          {/* Drawn as a tooltip draws one (see Tooltips). */}
          {vimKeysOn && onKeyboard && (
            <kbd
              aria-hidden="true"
              className="inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-control border border-current/30 px-1 font-sans text-[10.5px] leading-none font-normal opacity-80 pointer-coarse:hidden"
            >
              {keyText(COMMANDS.undo.keys)}
            </kbd>
          )}
        </button>
      )}
    </div>
  )
}

/** How far a finger has to carry a notice, as a share of its width (and at
 * least 64 px), or how fast it has to flick it (pixels a millisecond), for
 * it to go. */
const SWIPE_DISTANCE = 0.35
const SWIPE_SPEED = 0.4
/** How far a finger moves before the gesture counts as a swipe rather than a
 * tap, or as a scroll when it moves up or down first. */
const SLOP = 6

interface Drag {
  id: number
  startX: number
  startY: number
  /** Whether the finger is carrying the notice: undecided until it has moved
   * past SLOP one way or the other. */
  swiping: boolean | null
  x: number
  /** The last two positions, for the speed it is let go at. */
  lastX: number
  lastT: number
  speed: number
}

/**
 * A notice swiped off the side by a finger (or a pen): it follows the
 * finger exactly, fading as it goes, and once let go it carries on out of
 * the way or springs back. Written to the element's style directly rather
 * than through state, so that following the finger costs no render.
 *
 * While a finger is on it, it waits (hold), as it does under a mouse.
 */
function useSwipeAway(onGone: () => void, hold: (held: boolean) => void) {
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  // A swipe ends in a click on whatever it started on, the Undo button
  // say, which must not count.
  const swiped = useRef(false)

  function place(x: number, transition: string) {
    const node = ref.current
    if (!node) return
    node.style.transition = transition
    node.style.transform = x ? `translateX(${x}px)` : ''
    // Faded by how far it has gone, as if over at least 200 px, so that a
    // short notice does not vanish under the finger.
    node.style.opacity = x ? String(Math.max(0, 1 - Math.abs(x) / Math.max(node.offsetWidth, 200))) : ''
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'mouse' || drag.current) return
    swiped.current = false
    const now = event.timeStamp
    drag.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      swiping: null,
      x: 0,
      lastX: event.clientX,
      lastT: now,
      speed: 0,
    }
    hold(true)
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current
    if (!current || current.id !== event.pointerId || current.swiping === false) return
    const dx = event.clientX - current.startX
    const dy = event.clientY - current.startY
    if (current.swiping === null) {
      if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return
      current.swiping = Math.abs(dx) > Math.abs(dy)
      if (!current.swiping) return
      swiped.current = true
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    const elapsed = event.timeStamp - current.lastT
    if (elapsed > 0) current.speed = (event.clientX - current.lastX) / elapsed
    current.lastX = event.clientX
    current.lastT = event.timeStamp
    current.x = dx
    place(dx, 'none')
  }

  function onPointerEnd(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current
    if (!current || current.id !== event.pointerId) return
    drag.current = null
    hold(false)
    if (!current.swiping) return

    const node = ref.current
    const width = node?.offsetWidth ?? 1
    // A flick counts only in the direction it is already going.
    const flicked = Math.abs(current.speed) > SWIPE_SPEED && Math.sign(current.speed) === Math.sign(current.x)
    const far = Math.abs(current.x) > Math.max(width * SWIPE_DISTANCE, 64)
    if (event.type === 'pointerup' && (far || flicked)) {
      const direction = Math.sign(current.x) || Math.sign(current.speed) || 1
      // Out at about the speed it was let go at, never slower than a brisk
      // 140 ms for what is left of the way.
      const rest = width + 24 - Math.abs(current.x)
      const duration = Math.min(MOVE_MS, Math.max(140, rest / Math.max(Math.abs(current.speed), 0.01)))
      node?.addEventListener('transitionend', onGone, { once: true })
      place(direction * (width + 24), `transform ${duration}ms ${EASE_MOVE}, opacity ${duration}ms linear`)
      return
    }
    // Back a little past its place, and into it: it was let go of.
    place(0, `transform ${MOVE_MS}ms cubic-bezier(0.3, 1.3, 0.5, 1), opacity ${MOVE_MS}ms ease-out`)
  }

  return {
    ref,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd,
      onClickCapture: (event: { preventDefault: () => void; stopPropagation: () => void }) => {
        if (!swiped.current) return
        swiped.current = false
        event.preventDefault()
        event.stopPropagation()
      },
    },
  }
}
