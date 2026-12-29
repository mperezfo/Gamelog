import { useSyncExternalStore } from 'react'

const narrow = window.matchMedia('(width < 40rem)')
const listeners = new Set<() => void>()
let phone = narrow.matches
let held = false

function update() {
  if (held || phone === narrow.matches) return
  phone = narrow.matches
  for (const listener of listeners) listener()
}

narrow.addEventListener('change', update)

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Whether the screen is as narrow as a phone held upright: below Tailwind's
 * `sm`. */
export function usePhone(): boolean {
  return useSyncExternalStore(subscribe, () => phone)
}

/** Leaves the page as it is while the phone is turned, behind something that
 * covers all of it: fitting it to the other width is most of what the app
 * takes to follow the turn. It catches up once let go. */
export function holdPage(hold: boolean) {
  held = hold
  document.getElementById('root')!.style.contentVisibility = hold ? 'hidden' : ''
  update()
}
