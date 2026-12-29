import { isTypingTarget } from './keyboard'
import { store } from './storage'

/**
 * Where a phone's keyboard is, told from what it does to the window: Android
 * makes the window shorter, all at once, and an iPhone leaves it as it is and
 * covers the end of it.
 */

/** How tall it was the last time, by the width of the screen and by what the
 * field asks for: it is another height with the phone on its side, for a
 * number, or with no suggestions. By the width alone, that of any field. */
const KEY = 'gamelog.keyboard'
/** Less than any keyboard, and more than a browser's own bars. */
const MIN_HEIGHT = 120
/** How long it has to stay the same height to count: some come up as one
 * layout and change to another. */
export const KEYBOARD_STEADY_MS = 250

/** For how long after leaving a field the window can still get shorter for
 * the keyboard it had called. */
const LATE_MS = 500

let width = window.innerWidth
/** The window with no keyboard. */
let height = window.innerHeight
let steady = 0
let left = -LATE_MS

/** How much shorter the window is for it, 0 when it is away. */
export function keyboardCut(): number {
  return window.innerWidth === width ? Math.max(0, height - window.innerHeight) : 0
}

/** Runs `then` once it is put away with `field` still in use, as Back does.
 * Returns what undoes it. */
export function onKeyboardDismissed(field: HTMLElement, then: () => void): () => void {
  // Up already for another field, whose place this one has taken.
  let upSince = keyboardCut() > MIN_HEIGHT ? -Infinity : Infinity
  let across = window.innerWidth
  function handleResize() {
    const now = performance.now()
    const up = keyboardCut() > MIN_HEIGHT
    // Back in the app from the list of the open ones, it only flashes by.
    const dismissed = !up && now - upSince > KEYBOARD_STEADY_MS
    // It also goes with the phone turned on its side, or another app opened.
    const same = window.innerWidth === across && document.hasFocus()
    upSince = up ? Math.min(upSince, now) : Infinity
    across = window.innerWidth
    if (dismissed && same && document.activeElement === field) then()
  }
  window.addEventListener('resize', handleResize)
  return () => window.removeEventListener('resize', handleResize)
}

/** How much of the end of the window it covers, 0 where it makes it shorter. */
export function keyboardCover(): number {
  const view = window.visualViewport
  if (!view || view.scale > 1.01) return 0
  const cover = window.innerHeight - view.offsetTop - view.height
  return cover > MIN_HEIGHT ? cover : 0
}

function read(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}')
  } catch {
    return {}
  }
}

const keyOf = (field: Element) =>
  [window.innerWidth, field.getAttribute('autocomplete'), field.getAttribute('inputmode')].join()

function remember(field: Element, tall: number) {
  store(KEY, JSON.stringify({ ...read(), [window.innerWidth]: tall, [keyOf(field)]: tall }))
}

window.addEventListener('focusout', (event) => {
  if (isTypingTarget(event.target as Element)) left = performance.now()
})

window.addEventListener('resize', () => {
  clearTimeout(steady)
  const field = document.activeElement
  const typing = isTypingTarget(field)
  // Shorter with nobody typing, or of another width, is another window.
  if (!keyboardCut() || (!typing && performance.now() - left > LATE_MS)) {
    width = window.innerWidth
    height = window.innerHeight
    return
  }
  if (typing) steady = window.setTimeout(() => keyboardCut() > MIN_HEIGHT && remember(field!, keyboardCut()), KEYBOARD_STEADY_MS)
})

/** How much shorter it will make the window for `field`, 0 where it does not
 * or none came the last time. Before it has been seen, a guess on Android,
 * whose keyboards take about a third of the screen. */
export function expectedKeyboard(field: Element): number {
  if (!window.matchMedia('(pointer: coarse)').matches) return 0
  const guess = 'virtualKeyboard' in navigator ? Math.round(window.innerHeight * 0.34) : 0
  const seen = read()
  return seen[keyOf(field)] ?? seen[window.innerWidth] ?? guess
}

/** None came: there may be a real one connected. The next that does is
 * remembered again. */
export function noKeyboard() {
  store(KEY, JSON.stringify({ [window.innerWidth]: 0 }))
}
