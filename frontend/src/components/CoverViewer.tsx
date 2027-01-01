import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { createPortal, flushSync } from 'react-dom'

import { useCloseWatcher } from '../hooks/useCloseWatcher'
import { useContextMenu } from '../hooks/useContextMenu'
import { useNestedPanel } from '../hooks/useNestedPanel'
import { holdPage } from '../hooks/usePhone'
import { apart, between, type Fingers, type Point } from '../hooks/usePinch'
import { clamp, imageUrl } from '../lib/cover'
import { keepTouch } from '../lib/keepTouch'
import { swallowNextClick } from '../lib/longPress'
import { EASE_MOVE, MOVE_MS } from '../lib/motion'
import { BarButton } from './BarButton'
import { CoverMenu } from './CoverMenu'
import { XIcon } from './icons'

const OPEN_MS = 280
/** How long it goes on by itself once let go while moving, and how far, in
 * milliseconds at the speed it had. */
const GLIDE_MS = 400
const GLIDE_REACH = 160
/** How long a phone takes to turn its screen, and a little more. */
const TURN_MS = 500
/** How far a finger moves before a tap becomes a drag, or two before it is
 * clear which way they pinch; how far down or up the whole image has to be
 * dragged to close, and how fast, in pixels per millisecond, for a flick. */
const DRAG_SLOP = 6
const DISMISS_PX = 90
const FLICK_SPEED = 0.5
const DOUBLE_TAP_MS = 300
const DOUBLE_TAP_PX = 40
/** Let go smaller than this, it closes; from there up, it springs back. */
const LEAST = 0.85
/** As small as this, it lets all of the page behind show. */
const CLEAR = 0.5
/** This many times larger than that, it hides all of the page. */
const FULL = 1.5
/** Up to this, it is taken as whole. */
const ABOUT_WHOLE = 1.05
/** For the pinch that opens it (see zoomsIn). The fingers are at rest once its
 * size has changed by less than this for this long: they tremble, and slow
 * down before they are lifted. */
const REST_CHANGE = 0.08
const REST_MS = 320
/** One that takes no longer than this only opens it. It counts from when it
 * has made the image a little larger, by this much: some open it as the
 * fingers land, and others once they spread. */
const QUICK_MS = 360
const BEGUN = 1.1
/** How many times larger than whole it has to be to stay so, at rest or not.
 * A wide one begins larger than whole, so it also has to have grown. */
const ZOOM_AT_REST = 1.25
const ZOOM = 1.4
const GROWN = 1.7
const SMALLEST = 0.1
const MAX_ZOOM = 4
const DOUBLE_TAP_ZOOM = 2.5

/** Where the image is: how far from the middle of the screen, in pixels,
 * and how many times the size it has when whole. */
interface View extends Point {
  scale: number
  /** How far it is turned, in radians: not at all, unless said. */
  turn?: number
  /** How much of it shows, as a `clip-path`: all of it, unless said. */
  clip?: string
}

const WHOLE: View = { x: 0, y: 0, scale: 1 }

/** The pinch that opens it: the size it began at, and those it has gone
 * through since, with their times. */
interface Opening {
  from: number
  sizes: { scale: number; time: number }[]
}

/** Whether that pinch was meant to zoom in, and not only to open it, once let
 * go at `scale`. It was if the fingers had come to rest first. It was not if
 * it was quick. For any other, it depends on how much larger it is. */
function zoomsIn({ from, sizes }: Opening, scale: number, time: number): boolean {
  const began = sizes.find((size) => size.scale > from * BEGUN)?.time ?? time
  const moving = sizes.findLast((size) => Math.abs(size.scale / scale - 1) > REST_CHANGE)
  if (time - (moving?.time ?? began) >= REST_MS) return scale > Math.max(1, from) * ZOOM_AT_REST
  return time - began > QUICK_MS && scale > Math.max(ZOOM, from * GROWN)
}

/** How far a finger has gone around another one, in radians. */
function turned(from: Point, to: Point, other: Point): number {
  const was = { x: from.x - other.x, y: from.y - other.y }
  const is = { x: to.x - other.x, y: to.y - other.y }
  return Math.atan2(was.x * is.y - was.y * is.x, was.x * is.x + was.y * is.y)
}

/** What lies over the image, its size and the ×. */
const FLOATING =
  'absolute rounded-full transition-[opacity,background-color] duration-150 data-over:bg-canvas/70 motion-reduce:transition-none'

interface CoverViewerProps {
  url: string
  /** Its shape: width / height. */
  aspect: number
  /** Its size in pixels, once known. */
  size: string | null
  fileName: string
  /** The image it opens from, and goes back to. */
  fromRef: RefObject<HTMLElement | null>
  /** Opened by a pinch, which goes on here with the fingers on that image. */
  pinched: boolean
  fingersRef: RefObject<Fingers>
  onClosed: () => void
}

/**
 * A cover over the whole screen, to look at it closely: a pinch or a double
 * tap makes it larger, and a finger moves it around. Dragged down or up while
 * whole, pinched smaller, tapped beside it, or left with Back, it goes back
 * to where it was opened from.
 *
 * What a pinch does is decided as it begins. One that makes the image larger,
 * or finds it so, never closes it: it stops at the whole image. One that makes
 * the whole image smaller has it in hand, turning with the fingers too, and
 * let go, it closes or is whole again. The one that opens it leaves it whole,
 * unless it was to zoom in too (see zoomsIn).
 *
 * Only the image's transform changes, set by hand rather than through a
 * render, so that it keeps up with the finger.
 */
export function CoverViewer({ url, aspect, size, fileName, fromRef, pinched, fingersRef, onClosed }: CoverViewerProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const { triggerProps, menu } = useContextMenu<HTMLDivElement>(undefined, { hint: false })
  const imageRef = menu.anchorRef
  const view = useRef(WHOLE)
  const [leaving, setLeaving] = useState(false)
  // The original, once zoomed in, over the thumbnail it opens with.
  const [zoomed, setZoomed] = useState(false)
  const [sharp, setSharp] = useState(false)

  const [contains] = useState(() => (node: Node) => Boolean(rootRef.current?.contains(node)))
  useNestedPanel(true, contains)

  /** Puts the image there, sliding for `ms`. The page behind shows through
   * as `shade` goes from 1 to 0. */
  function place(next: View, ms: number, shade = shadeFor(next)) {
    const image = imageRef.current!
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    view.current = next
    // The rest of a cropped one comes into view by itself, whatever the
    // fingers do meanwhile.
    const slides = ms ? `, transform ${ms}ms ${EASE_MOVE}` : ''
    image.style.transition = still ? '' : `clip-path ${ms || MOVE_MS}ms ${EASE_MOVE}${slides}`
    image.style.transform = `translate(${next.x}px, ${next.y}px) rotate(${next.turn ?? 0}rad) scale(${next.scale})`
    image.style.clipPath = next.clip ?? 'inset(0px round 0px)'
    const root = rootRef.current!
    root.style.setProperty('--shade', String(shade))
    root.style.setProperty('--shade-ms', `${ms}ms`)
    root.dataset.view = shade < 1 ? 'in-hand' : next.scale > ABOUT_WHOLE ? 'larger' : 'whole'
    // Only over the image do they need something behind them.
    for (const node of root.querySelectorAll<HTMLElement>('[data-floating]')) {
      const across = Math.abs(node.offsetLeft + (node.offsetWidth - window.innerWidth) / 2 - next.x)
      const down = Math.abs(node.offsetTop + (node.offsetHeight - window.innerHeight) / 2 - next.y)
      node.toggleAttribute(
        'data-over',
        across < (image.offsetWidth * next.scale + node.offsetWidth) / 2 &&
          down < (image.offsetHeight * next.scale + node.offsetHeight) / 2,
      )
    }
    if (next.scale > 1) setZoomed(true)
  }

  /** Where the image it opens from is, and the part of it that shows there,
   * which is not all of it where a cover is cropped. */
  function origin(): View {
    const { offsetWidth: width, offsetHeight: height } = imageRef.current!
    const shown = fromRef.current!.querySelector('img')!
    const frame = fromRef.current!.getBoundingClientRect()
    const box = shown.getBoundingClientRect()
    // Sized and placed in its box as `object-fit: cover` does it.
    const scale = Math.max(box.width / width, box.height / height)
    const [across, down] = getComputedStyle(shown).objectPosition.split(' ').map((share) => parseFloat(share) / 100)
    const left = box.left + (box.width - width * scale) * across
    const top = box.top + (box.height - height * scale) * down
    const hidden = [
      frame.top - top,
      left + width * scale - frame.right,
      top + height * scale - frame.bottom,
      frame.left - left,
    ]
    const radius = parseFloat(getComputedStyle(fromRef.current!).borderTopLeftRadius)
    return {
      x: left + (width * scale - window.innerWidth) / 2,
      y: top + (height * scale - window.innerHeight) / 2,
      scale,
      clip: `inset(${hidden.map((side) => `${Math.max(0, side) / scale}px`).join(' ')} round ${radius / scale}px)`,
    }
  }

  /** Fades between how that image looks there and here. The cover of a game
   * that is not out yet is grey and faint there, by the box it is in. */
  function blend(from: 'there' | 'here', ms: number) {
    const { filter, opacity } = getComputedStyle(fromRef.current!.querySelector('img')!.parentElement!)
    if (filter === 'none') return
    const there = { filter, opacity }
    imageRef.current!.animate(from === 'there' ? [there, {}] : [{}, there], { duration: ms, fill: 'forwards' })
  }

  /** Whether that image is still on the screen, to go back to it. The list
   * may have changed, or moved it out of sight when the phone was turned. */
  function hasOrigin(): boolean {
    const { width, top, bottom } = fromRef.current!.getBoundingClientRect()
    return width > 0 && bottom > 0 && top < window.innerHeight && fromRef.current!.querySelector('img') !== null
  }

  // The fingers down, one to drag or two to pinch.
  const pointers = useRef<Fingers>(new Map())
  const gesture = useRef({ from: { x: 0, y: 0 }, tap: false, moving: false, onImage: false, speed: { x: 0, y: 0 }, time: 0 })
  // What two of them do with it, or have done, and how far apart they began.
  const pinch = useRef<{ kind: 'open' | 'zoom' | 'carry' | 'either' | null; spread: number }>({
    kind: pinched ? 'open' : null,
    spread: 0,
  })
  // Until it is let go.
  const opening = useRef<Opening | null>(null)
  const lastTap = useRef<{ at: Point; time: number } | null>(null)

  useLayoutEffect(() => {
    const from = origin()
    place(from, 0, 0)
    blend('there', OPEN_MS)
    // Drawn there first, for it to slide from.
    imageRef.current!.getBoundingClientRect()
    if (!pinched) {
      place(WHOLE, OPEN_MS)
      return
    }
    for (const [id, at] of fingersRef.current) {
      try {
        rootRef.current!.setPointerCapture(id)
        pointers.current.set(id, { ...at })
      } catch {
        // A finger that is already gone.
      }
    }
    // They are its own now, and that image is not told of their end.
    fingersRef.current.clear()
    opening.current = { from: from.scale, sizes: [] }
    place({ ...from, clip: undefined }, 0)
    // Once, as it opens.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => keepTouch(rootRef.current!), [])
  // A pinch that opened it is still on the image it began on, as far as touch
  // events go.
  useEffect(() => keepTouch(fromRef.current!), [fromRef])

  // After useNestedPanel's own effect, or the sheet would take it for focus
  // that has left it, and close. Once gone, it is back on the image, which
  // is hidden until then.
  useEffect(() => {
    const from = fromRef.current
    rootRef.current!.focus({ preventScroll: true })
    return () => from?.focus({ preventScroll: true })
  }, [fromRef])

  function leave() {
    if (leaving) return
    // Laid out for a phone that was turned meanwhile, before it is measured.
    flushSync(() => {
      setLeaving(true)
      holdPage(false)
    })
    if (hasOrigin()) {
      place(origin(), MOVE_MS, 0)
      blend('here', MOVE_MS)
    } else {
      rootRef.current!.style.transition = `opacity ${MOVE_MS}ms`
      rootRef.current!.style.opacity = '0'
    }
  }

  useEffect(() => {
    if (!leaving) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const timer = setTimeout(onClosed, still ? 0 : MOVE_MS)
    return () => clearTimeout(timer)
    // Once, as it goes.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving])

  useCloseWatcher(!leaving, leave, pinched)

  useEffect(() => {
    if (leaving || menu.open) return
    function handleKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      event.preventDefault()
      leave()
    }
    document.addEventListener('keydown', handleKey, true)
    return () => document.removeEventListener('keydown', handleKey, true)
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving, menu.open])

  // Turned, the phone has another whole size for it. The page behind is
  // fitted to it after that, before a smaller image lets it show.
  useEffect(() => {
    if (leaving) return
    let turned = 0
    function handleResize() {
      holdPage(true)
      place(WHOLE, 0)
      clearTimeout(turned)
      turned = setTimeout(() => holdPage(false), TURN_MS)
    }
    window.addEventListener('resize', handleResize)
    return () => {
      window.removeEventListener('resize', handleResize)
      clearTimeout(turned)
      holdPage(false)
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving])

  /** How many times larger it fills the screen, with no bands beside it. */
  function filling(): number {
    const { offsetWidth, offsetHeight } = imageRef.current!
    return Math.max(window.innerWidth / offsetWidth, window.innerHeight / offsetHeight)
  }

  /** How far from the middle it can be before the screen shows past its
   * edges. */
  function reach(scale: number): Point {
    const { offsetWidth, offsetHeight } = imageRef.current!
    return {
      x: Math.max(0, (offsetWidth * scale - window.innerWidth) / 2),
      y: Math.max(0, (offsetHeight * scale - window.innerHeight) / 2),
    }
  }

  /** Brings it within its reach, or no farther past it than it already is
   * at `now`, for it not to jump under the fingers. */
  function inside({ x, y, scale }: View, now = WHOLE): View {
    const limit = reach(scale)
    const before = reach(now.scale)
    const across = limit.x + Math.max(0, Math.abs(now.x) - before.x)
    const down = limit.y + Math.max(0, Math.abs(now.y) - before.y)
    return { x: clamp(x, -across, across), y: clamp(y, -down, down), scale }
  }

  /** How much the page behind is hidden: less the smaller the image is than
   * whole, and the farther up or down from its place. */
  function shadeFor(next: View): number {
    // One that a pinch opens begins with all of the page in sight. A wide
    // image cropped to a cover is already larger than whole then.
    const clear = Math.max(CLEAR, opening.current?.from ?? 0)
    const full = Math.max(1, clear * FULL)
    const smaller = Math.max(0, full - next.scale) / (full - clear)
    const away = Math.max(0, Math.abs(next.y) - reach(next.scale).y) / window.innerHeight
    return clamp(1 - smaller - away, 0, 1)
  }

  /** Larger or smaller, and turned by `by`, around a point of the screen,
   * which moves to `to`. */
  function scaled(scale: number, around: Point, to = around, by = 0): View {
    const now = view.current
    const across = around.x - window.innerWidth / 2 - now.x
    const down = around.y - window.innerHeight / 2 - now.y
    const cos = (Math.cos(by) * scale) / now.scale
    const sin = (Math.sin(by) * scale) / now.scale
    const turn = (now.turn ?? 0) + by
    return {
      x: to.x - window.innerWidth / 2 - (across * cos - down * sin),
      y: to.y - window.innerHeight / 2 - (across * sin + down * cos),
      scale,
      // Within half a turn, for the shortest way back.
      turn: Math.atan2(Math.sin(turn), Math.cos(turn)),
    }
  }

  /** Lets it go: on a little way at the speed it had, and back within its
   * limits. */
  function settle(speed: Point = { x: 0, y: 0 }) {
    const { x, y, scale } = view.current
    place(
      inside({ x: x + speed.x * GLIDE_REACH, y: y + speed.y * GLIDE_REACH, scale: scale < ABOUT_WHOLE ? 1 : scale }),
      speed.x || speed.y ? GLIDE_MS : MOVE_MS,
    )
  }

  /** Stops it wherever it is on its way. */
  function grab() {
    const now = new DOMMatrix(getComputedStyle(imageRef.current!).transform)
    place({ x: now.e, y: now.f, scale: Math.hypot(now.a, now.b), turn: Math.atan2(now.b, now.a) }, 0)
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    const target = event.target as Element
    // Not from its menu, which React passes on too.
    if (!event.currentTarget.contains(target) || target.closest('button')) return
    if (event.button !== 0 || pointers.current.size === 2) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const at = { x: event.clientX, y: event.clientY }
    const first = Array.from(pointers.current.values())[0]
    grab()
    if (!first) {
      const onImage = imageRef.current!.contains(target)
      gesture.current = { from: at, tap: true, moving: false, onImage, speed: { x: 0, y: 0 }, time: event.timeStamp }
      pinch.current.kind = null
      opening.current = null
    } else {
      const { scale, turn } = view.current
      gesture.current.tap = false
      pinch.current = {
        // One on its way back is still in hand.
        kind: scale < 1 || turn ? 'carry' : scale > ABOUT_WHOLE ? 'zoom' : 'either',
        spread: apart(first, at),
      }
    }
    pointers.current.set(event.pointerId, at)
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const from = pointers.current.get(event.pointerId)
    if (!from || menu.open || leaving) return
    const to = { x: event.clientX, y: event.clientY }
    pointers.current.set(event.pointerId, to)
    const now = gesture.current
    const other = Array.from(pointers.current).find(([id]) => id !== event.pointerId)?.[1]
    if (other) {
      const spread = apart(to, other)
      if (pinch.current.kind === 'either') {
        if (Math.abs(spread - pinch.current.spread) <= DRAG_SLOP) return
        pinch.current.kind = spread > pinch.current.spread ? 'zoom' : 'carry'
      }
      const { kind } = pinch.current
      const grown = spread / Math.max(apart(from, other), 1)
      const smallest = kind === 'zoom' ? 1 : SMALLEST
      const scale = clamp(view.current.scale * grown, smallest, Math.max(MAX_ZOOM, filling() * 1.5))
      const by = kind === 'carry' ? turned(from, to, other) : 0
      const next = scaled(scale, between(from, other), between(to, other), by)
      opening.current?.sizes.push({ scale, time: event.timeStamp })
      place(kind === 'zoom' ? inside(next, view.current) : next, 0)
      return
    }
    // What is left of a pinch only moves a larger image.
    if (pinch.current.kind && view.current.scale <= 1) return
    if (!now.moving) {
      if (apart(now.from, to) <= DRAG_SLOP) return
      now.moving = true
      now.tap = false
      grab()
    }
    const elapsed = event.timeStamp - now.time
    if (elapsed > 0) now.speed = { x: (to.x - from.x) / elapsed, y: (to.y - from.y) / elapsed }
    now.time = event.timeStamp
    const { x, y, scale } = view.current
    const next = { x: x + to.x - from.x, y: y + to.y - from.y, scale }
    place(scale > 1 ? inside(next, view.current) : next, 0)
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(event.pointerId)) return
    const now = gesture.current
    const left = Array.from(pointers.current.values())[0]
    if (left) {
      now.from = left
      now.moving = false
      const opened = opening.current
      opening.current = null
      const { scale } = view.current
      if (scale < (opened?.from ?? LEAST)) leave()
      else if (pinch.current.kind === 'carry') place(WHOLE, MOVE_MS)
      else if (opened && !zoomsIn(opened, scale, event.timeStamp)) place(WHOLE, OPEN_MS)
      else settle()
    } else if (menu.open) {
      settle()
    } else if (now.tap) {
      tap({ x: event.clientX, y: event.clientY }, event.timeStamp)
    } else if (now.moving) {
      // Not one that had come to rest before it was let go.
      const speed = event.timeStamp - now.time < 60 ? now.speed : { x: 0, y: 0 }
      const { y, scale } = view.current
      if (scale <= 1 && (Math.abs(y) > DISMISS_PX || Math.abs(speed.y) > FLICK_SPEED)) letGo()
      else settle(speed)
    }
  }

  /** Let go, it leaves at once, and the click that is still to come would
   * land on the sheet under it. */
  function letGo() {
    swallowNextClick()
    leave()
  }

  function tap(at: Point, time: number) {
    if (!gesture.current.onImage) {
      letGo()
      return
    }
    const before = lastTap.current
    lastTap.current = null
    if (!before || time - before.time > DOUBLE_TAP_MS || apart(before.at, at) > DOUBLE_TAP_PX) {
      lastTap.current = { at, time }
      settle()
    } else if (view.current.scale > 1.01) {
      place(WHOLE, OPEN_MS)
    } else {
      place(inside(scaled(Math.max(DOUBLE_TAP_ZOOM, filling()), at)), OPEN_MS)
    }
  }

  return createPortal(
    <div
      ref={rootRef}
      // As it begins, for the × not to show for a moment. From there on, it is
      // set by hand (see place).
      data-view="in-hand"
      role="dialog"
      aria-modal="true"
      aria-label="Cover"
      tabIndex={-1}
      inert={leaving}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        pointers.current.clear()
        opening.current = null
        settle()
      }}
      className="group fixed inset-0 z-[70] grid touch-none place-items-center overflow-hidden outline-none select-none"
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-canvas opacity-(--shade,0) transition-opacity duration-(--shade-ms) motion-reduce:transition-none"
      />
      <div
        {...triggerProps}
        data-cover={fileName}
        className="relative"
        style={{ aspectRatio: aspect, width: `min(100%, 100dvh * ${aspect})` }}
      >
        {/* What the lists show, until the larger one is in. */}
        <img src={imageUrl(url, 'md')} alt="" draggable={false} className="absolute inset-0 size-full" />
        <img src={imageUrl(url, 'lg')} alt="" draggable={false} className="relative size-full" />
        {zoomed && (
          <img
            src={url}
            alt=""
            draggable={false}
            decoding="async"
            onLoad={() => setSharp(true)}
            className={`absolute inset-0 size-full ${sharp ? '' : 'opacity-0'}`}
          />
        )}
      </div>
      {/* Both leave as the image is dragged or pinched away, with the page
          showing under them, and its size as it covers the screen too. */}
      {size && (
        <div
          data-floating=""
          className={`pointer-events-none top-[calc(1.125rem+env(safe-area-inset-top))] left-3 px-2 text-sm text-ink-muted tabular-nums opacity-0 group-data-[view=whole]:opacity-100 group-data-[view=whole]:delay-150 ${FLOATING}`}
        >
          {size}
        </div>
      )}
      <div
        data-floating=""
        className={`top-[calc(0.5rem+env(safe-area-inset-top))] right-3 group-data-[view=in-hand]:opacity-0 ${FLOATING}`}
      >
        <BarButton aria-label="Close" onClick={leave}>
          <XIcon />
        </BarButton>
      </div>
      <CoverMenu menu={menu} url={url} fileName={fileName} />
    </div>,
    document.body,
  )
}
