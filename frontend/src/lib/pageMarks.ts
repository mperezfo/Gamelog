/**
 * Turns on and off the marks that some console helpers draw over the page,
 * such as `gamelog.hitboxes()` (see consoleHelpers.ts). The code that finds
 * and draws the marks only loads when one of them is turned on. Nothing is
 * saved, so a reload turns them all off.
 */

import { info } from './console'
import type { PageMarks } from './marksCanvas'

type Kind = 'hitboxes' | 'overflow' | 'covers' | 'focus'

const LOAD: Record<Kind, () => Promise<PageMarks>> = {
  hitboxes: () => import('./hitboxes').then((module) => module.hitboxes),
  overflow: () => import('./overflow').then((module) => module.overflow),
  covers: () => import('./covers').then((module) => module.covers),
  focus: () => import('./focusOrder').then((module) => module.focusOrder),
}

const STOPPED: Record<Kind, string> = {
  hitboxes: 'Stopped showing the click areas',
  overflow: 'Stopped highlighting the elements that overflow the page',
  covers: 'Stopped showing the details of the covers',
  focus: 'Stopped showing the tab order',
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
  await marks.report()
}
