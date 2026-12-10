import { useSyncExternalStore } from 'react'

// PROTOTYPE: how a held element hints that a menu is coming, and where a
// sheet can be dragged from, picked with ProtoMenuPicker while the options
// are compared. Goes away once one of each is chosen.

export type HoldHint = 'shrink' | 'lift' | 'dim' | 'glow' | 'none'
export type SheetDrag = 'header' | 'anywhere'

const HINT_KEY = 'gl-proto-hold-hint'
const DRAG_KEY = 'gl-proto-sheet-drag'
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

function write(key: string, value: string) {
  localStorage.setItem(key, value)
  listeners.forEach((listener) => listener())
}

export const holdHint = () => read<HoldHint>(HINT_KEY, 'shrink')
export const sheetDrag = () => read<SheetDrag>(DRAG_KEY, 'header')
export const setHoldHint = (value: HoldHint) => write(HINT_KEY, value)
export const setSheetDrag = (value: SheetDrag) => write(DRAG_KEY, value)

export function useHoldHint() {
  return useSyncExternalStore(subscribe, holdHint)
}

export function useSheetDrag() {
  return useSyncExternalStore(subscribe, sheetDrag)
}
