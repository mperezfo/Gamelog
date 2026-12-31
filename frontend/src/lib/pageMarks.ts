/**
 * Turns on and off the marks that `gamelog.hitboxes()` and
 * `gamelog.overflow()` draw over the page (see consoleHelpers.ts). The code
 * that finds and draws the marks only loads when one of the two is turned
 * on. Nothing is saved, so a reload turns both off.
 */

import { info } from './console'
import type { PageMarks } from './marksCanvas'

type Kind = 'hitboxes' | 'overflow'

const LOAD: Record<Kind, () => Promise<PageMarks>> = {
  hitboxes: () => import('./hitboxes').then((module) => module.hitboxes),
  overflow: () => import('./overflow').then((module) => module.overflow),
}

const STOPPED: Record<Kind, string> = {
  hitboxes: 'Stopped showing the click areas',
  overflow: 'Stopped highlighting the elements that overflow the page',
}

const on = new Set<Kind>()
const stops = new Map<Kind, () => void>()
const listeners = new Set<() => void>()

export function areMarksOn(kind: Kind): boolean {
  return on.has(kind)
}

export function subscribeMarks(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Turns the marks of `kind` on or off. Without `show`, it toggles them.
 * Turning them on also logs what they mark, even if they were already on. */
export async function setMarks(kind: Kind, show = !on.has(kind)) {
  if (show) on.add(kind)
  else if (on.delete(kind)) info(STOPPED[kind])
  listeners.forEach((listener) => listener())

  if (!show) {
    stops.get(kind)?.()
    stops.delete(kind)
    return
  }
  const [{ drawMarks }, marks] = await Promise.all([import('./marksCanvas'), LOAD[kind]()])
  // The marks may have been turned off while the code was loading.
  if (!on.has(kind)) return
  if (!stops.has(kind)) stops.set(kind, drawMarks(marks.find))
  marks.report()
}
