/**
 * What `gamelog.hitboxes()` and `gamelog.overflow()` draw over the page (see
 * consoleHelpers.ts): which of them are on, and the code that finds what to
 * draw, which only loads once one is asked for. Nothing is kept: a reload
 * turns them off.
 */

import { info } from './console'
import type { PageMarks } from './marksCanvas'

type Kind = 'hitboxes' | 'overflow'

const LOAD: Record<Kind, () => Promise<PageMarks>> = {
  hitboxes: () => import('./hitboxes').then((module) => module.hitboxes),
  overflow: () => import('./overflow').then((module) => module.overflow),
}

const STOPPED: Record<Kind, string> = {
  hitboxes: 'Stopped drawing what answers to a press',
  overflow: 'Stopped marking what sticks out of the page',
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

/** Draws them, or takes them off: the opposite of now, unless told which.
 * Drawing them says in the console what there is on the page: again, for the
 * page of now, when they were drawn already. */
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
  // Unless it was turned off while it loaded.
  if (!on.has(kind)) return
  if (!stops.has(kind)) stops.set(kind, drawMarks(marks.find))
  marks.report()
}
