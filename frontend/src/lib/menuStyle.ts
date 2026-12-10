import { useSyncExternalStore } from 'react'

// PROTOTYPE: which look a context menu takes, picked with MenuStylePicker
// while the options are being compared. Goes away once one is chosen.

export type TouchMenuStyle = 'element' | 'finger' | 'sheet' | 'lift'
export type MouseMenuStyle = 'element' | 'pointer'

const TOUCH_KEY = 'gl-proto-menu-touch'
const MOUSE_KEY = 'gl-proto-menu-mouse'
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function read<T extends string>(key: string, fallback: T): T {
  try {
    return (localStorage.getItem(key) as T | null) ?? fallback
  } catch {
    return fallback
  }
}

export function setTouchMenuStyle(style: TouchMenuStyle) {
  localStorage.setItem(TOUCH_KEY, style)
  listeners.forEach((listener) => listener())
}

export function setMouseMenuStyle(style: MouseMenuStyle) {
  localStorage.setItem(MOUSE_KEY, style)
  listeners.forEach((listener) => listener())
}

export function useTouchMenuStyle() {
  return useSyncExternalStore(subscribe, () => read<TouchMenuStyle>(TOUCH_KEY, 'element'))
}

export function useMouseMenuStyle() {
  return useSyncExternalStore(subscribe, () => read<MouseMenuStyle>(MOUSE_KEY, 'element'))
}
