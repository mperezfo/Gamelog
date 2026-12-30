import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'

import { useMediaQuery } from './useMediaQuery'

/** Space between two lists on the track, wider than the viewport's 4px
 * bleed (see LibraryTabs), so that a neighbour never peeks in while at rest. */
const PANEL_GAP = 16

/** How the pager's parts are laid out, where they differ from LibraryTabs'. */
interface PagerLayout {
  /** The viewport's padding, taken back by a negative margin, in px. */
  bleed?: number
  /** The space between two pages on the track, in px. */
  gap?: number
}

/** How long a slide takes when nothing sets its pace: a tap on a tab, or a
 * swipe let go of at rest. A quick release shortens it (see glide). Longer
 * than the app's other moves, as it goes the width of the page. */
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

/**
 * Pages that sit side by side on a track and slide from one to the next,
 * whether a tab is picked or the track is swiped, as LibraryTabs does with
 * its four lists. A swipe moves the page and the tabs' thumb with the
 * finger; only a touch that goes sideways more than down becomes one, so
 * scrolling the page is left alone. A mouse keeps clicking the tabs.
 *
 * `index` is the page shown, and `onChange` asks for another, from a swipe.
 * The refs it returns go on the pager's parts (the viewport that clips the
 * track, the track, each page, each tab and the tabs' SlidingThumb), and
 * `trackHandlers` on the track too.
 *
 * `placeNext` puts the track on the next index at once, without a slide: for
 * pages that change under it, as the calendar's months do once it recentres
 * (see GameCalendar).
 */
export function useSwipePager(
  count: number,
  index: number,
  onChange: (index: number) => void,
  { bleed = 4, gap = PANEL_GAP }: PagerLayout = {},
) {
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')

  const tabRefs = useRef<(HTMLElement | null)[]>([])
  const panelRefs = useRef<(HTMLElement | null)[]>([])
  const viewportRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  // The track itself, as state too: the effects below that listen on it
  // must wait for it, and a page such as Stats only renders it once its
  // data is in, well after the first render.
  const [trackNode, setTrackNode] = useState<HTMLDivElement | null>(null)
  const attachTrack = useCallback((element: HTMLDivElement | null) => {
    trackRef.current = element
    setTrackNode(element)
  }, [])
  const thumbRef = useRef<HTMLSpanElement>(null)
  const indexRef = useRef(index)
  const settled = useRef(false)
  const viewportHeight = useRef<number | null>(null)
  const swipe = useRef<Swipe | null>(null)
  const swallowClick = useRef(false)
  /** The transition a swipe let go of picked for the slide to the new tab,
   * for the effect below to use in place of a tap's. */
  const releaseTransition = useRef<{ duration: number; ease: string } | null>(null)
  const placeAtOnce = useRef(false)

  /** Puts the track on the current tab's list, shifted by `offset` px
   * while a finger drags it. */
  function moveTrack(offset: number, transition: { duration: number; ease: string } | null) {
    const track = trackRef.current
    if (!track) return
    track.style.transition =
      transition && !reducedMotion ? `transform ${transition.duration}ms ${transition.ease}` : 'none'
    track.style.transform = `translateX(calc(${-indexRef.current} * (100% + ${gap}px) + ${offset}px))`
  }

  /** Sizes the viewport to the current tab's list. It is otherwise as tall
   * as the tallest of the four, since all of them are on the track. */
  function fitViewport(transition: { duration: number; ease: string } | null) {
    const viewport = viewportRef.current
    const panel = panelRefs.current[indexRef.current]
    if (!viewport || !panel) return
    // The viewport's own padding, on both sides, is inside its height.
    const height = panel.offsetHeight + 2 * bleed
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
    const current = tabRefs.current[indexRef.current]
    if (!thumb || !current) return
    thumb.style.transition = ''
    thumb.style.width = `${current.offsetWidth}px`
    thumb.style.transform = `translate(${current.offsetLeft}px, ${current.offsetTop}px)`
  }

  // A new tab, from a tap, a key or a swipe, slides the track over and lets
  // the viewport's height follow. The very first placement is instant. A
  // swipe can also leave the track off the index it ends on: with reduced
  // motion the calendar recentres at once, and its index stays the same.
  const placedIndex = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (placedIndex.current === index && indexRef.current === index) return
    placedIndex.current = index
    indexRef.current = index
    const transition =
      settled.current && !placeAtOnce.current
        ? (releaseTransition.current ?? { duration: SLIDE_MS, ease: TAP_EASE })
        : null
    releaseTransition.current = null
    placeAtOnce.current = false
    moveTrack(0, transition)
    fitViewport(transition)
    settled.current = true
  })

  // A list that changes length (a game added, or moved to another status)
  // resizes the viewport at once: only a change of tab animates it.
  // A track that turns up after the first render is put on the current tab
  // at once, as the first placement above would have.
  // Pages that turn up later, as the calendar's months do, are watched as
  // they come (see panelRef).
  const observer = useRef<ResizeObserver | null>(null)
  useLayoutEffect(() => {
    if (!trackNode) return
    // A new track, as on Stats once it has played games again, sits in a
    // new viewport to size.
    viewportHeight.current = null
    moveTrack(0, null)
    const watcher = new ResizeObserver(() => fitViewport(null))
    for (const panel of Object.values(panelRefs.current)) if (panel) watcher.observe(panel)
    observer.current = watcher
    return () => {
      watcher.disconnect()
      observer.current = null
    }
    // The panels come and go with the track; the helpers read refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackNode])

  // Once a swipe has started, the page must not scroll under it. Touch
  // events are the only way to say so mid-gesture, and React only listens to
  // them passively. A swipe rarely goes perfectly flat, so without this the
  // page crept up or down along with it, and the little fling it left behind
  // took the next tap to stop, which then did nothing.
  useEffect(() => {
    if (!trackNode) return
    function handleTouchMove(event: TouchEvent) {
      if (swipe.current?.dragging && event.cancelable) event.preventDefault()
    }
    trackNode.addEventListener('touchmove', handleTouchMove, { passive: false })
    return () => trackNode.removeEventListener('touchmove', handleTouchMove)
  }, [trackNode])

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
    if (offset === 0 || target < 0 || target >= count) return { offset: offset * EDGE_RESISTANCE, target: null }
    return { offset, target }
  }

  function handlePointerDown(event: PointerEvent<HTMLElement>) {
    // Whatever the last swipe left behind, this is a new touch.
    swallowClick.current = false
    // React passes on the touches of what a page opened in a portal (a
    // preview's shield, a popover): those are not on the track.
    if (!event.currentTarget.contains(event.target as Node)) return
    // A mouse keeps clicking the tabs: a drag with it would also fight
    // selecting text.
    if (event.pointerType === 'mouse') return
    // With a second finger it is no swipe, but a pinch.
    if (!event.isPrimary) {
      letGo()
      return
    }
    const viewport = viewportRef.current
    const track = trackRef.current
    if (!viewport || !track) return

    const width = viewport.clientWidth - 2 * bleed
    // A list still sliding is caught where it is, as in any app that pages
    // with a swipe, rather than jumping to where it was going.
    const rest = -indexRef.current * (width + gap)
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
      tabs: Array.from({ length: count }, (_, i) => {
        const element = tabRefs.current[i]
        return { left: element?.offsetLeft ?? 0, top: element?.offsetTop ?? 0, width: element?.offsetWidth ?? 0 }
      }),
      samples: [{ x: event.clientX, t: event.timeStamp }],
    }
  }

  function handlePointerMove(event: PointerEvent<HTMLElement>) {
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

  function handlePointerUp(event: PointerEvent<HTMLElement>) {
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
      const transition = glide(current.width + gap - Math.abs(offset), Math.max(0, speed))
      releaseTransition.current = transition
      indexRef.current = target
      moveTrack(0, transition)
      fitViewport(transition)
      sendThumb(current.tabs[target], transition)
      onChange(target)
    } else {
      moveTrack(0, glide(Math.abs(offset), Math.max(0, -speed)))
      settleThumb()
    }
  }

  /** Drops the swipe, and the list goes back to its place. */
  function letGo() {
    const current = swipe.current
    if (!current) return
    swipe.current = null
    if (!current.dragging) {
      unpromote()
      return
    }
    moveTrack(0, { duration: SLIDE_MS, ease: TAP_EASE })
    settleThumb()
  }

  function handlePointerCancel(event: PointerEvent<HTMLElement>) {
    if (event.pointerId === swipe.current?.pointerId) letGo()
  }

  /** A pinch takes the finger from the track (see CoverPinch). The track
   * itself takes it from the card it landed on, which is told here too. */
  function handleLostPointerCapture(event: PointerEvent<HTMLElement>) {
    if (event.target === event.currentTarget) handlePointerCancel(event)
  }

  function handleClickCapture(event: MouseEvent<HTMLElement>) {
    if (!swallowClick.current) return
    swallowClick.current = false
    event.preventDefault()
    event.stopPropagation()
  }

  return {
    viewportRef,
    trackRef: attachTrack,
    thumbRef,
    tabRef: (i: number) => (element: HTMLElement | null) => {
      tabRefs.current[i] = element
    },
    panelRef: (i: number) => (element: HTMLElement | null) => {
      const previous = panelRefs.current[i]
      if (previous === element) return
      if (previous) observer.current?.unobserve(previous)
      panelRefs.current[i] = element
      if (element) observer.current?.observe(element)
    },
    trackHandlers: {
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: handlePointerUp,
      onPointerCancel: handlePointerCancel,
      onLostPointerCapture: handleLostPointerCapture,
      onClickCapture: handleClickCapture,
      // Promoted to its own layer from the moment a finger lands, and back
      // once it has come to rest.
      onTransitionEnd: (event: { target: EventTarget; currentTarget: HTMLElement }) => {
        if (event.target === event.currentTarget && !swipe.current) event.currentTarget.style.willChange = ''
      },
      style: { gap },
    },
    placeNext: () => {
      placeAtOnce.current = true
    },
  }
}
