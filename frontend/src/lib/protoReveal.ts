import { useSyncExternalStore } from 'react'

// PROTOTYPE: how a lookup row's actions come out beside its three dots on a
// phone, picked with ProtoRevealPicker. Goes away once one is chosen.

export type RevealStyle = 'wipe' | 'fade' | 'slide' | 'pop'

const KEY = 'gl-proto-reveal'
const listeners = new Set<() => void>()

function read(): RevealStyle {
  try {
    return (localStorage.getItem(KEY) as RevealStyle | null) ?? 'slide'
  } catch {
    return 'slide'
  }
}

export function setRevealStyle(style: RevealStyle) {
  localStorage.setItem(KEY, style)
  listeners.forEach((listener) => listener())
}

export function useRevealStyle() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    read,
  )
}
