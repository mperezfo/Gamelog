import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom'

/** What a layer keeps in the history entry it opened: the ids of the layers
 * open in that entry, alongside whatever else the entry's state holds. */
interface LayerState {
  layers?: string[]
}

/** Tells this page load's ids apart from those of an earlier one still in
 * history: a layer is not opened again by a reload. Not a UUID, which a
 * page served over plain http (a phone on the local network) cannot make. */
const LOAD = Math.random().toString(36).slice(2)
let nextId = 0

function layersOf(state: unknown): string[] {
  return (state as LayerState | null)?.layers ?? []
}

/**
 * Steps back over the entry a layer had opened, if the page was reloaded (or
 * restored) on it. Nothing is open after a load, so the entry would only be
 * left behind, the same address as the one before it, and the first Back
 * would seem to do nothing. Called once, as the app starts.
 */
export function leaveLeftoverLayer() {
  // The router keeps its own state under `usr` (see react-router's history).
  const state = (window.history.state as { usr?: unknown } | null)?.usr
  if (layersOf(state).length > 0) window.history.back()
}

/**
 * Something drawn over the page, such as a dialog, that the browser's Back
 * (or a phone's back button or gesture) closes on its own, leaving the page
 * under it where it was.
 *
 * Opening it adds a history entry with the same address, marked in its state;
 * Back leaves that entry, which closes it. Closing it any other way goes back
 * over the entry too, so nothing is left behind in history and the next Back
 * does what it would have done before the layer opened.
 *
 * The open state lives in history, not in the component: `open` follows the
 * entry being shown.
 */
export function useHistoryLayer() {
  const location = useLocation()
  const navigate = useNavigate()
  const [id] = useState(() => `${LOAD}:${nextId++}`)
  const layers = layersOf(location.state)
  const open = layers.includes(id)

  function show() {
    if (open) return
    const { pathname, search, hash } = location
    const state = { ...(location.state as object | null), layers: [...layers, id] }
    navigate({ pathname, search, hash }, { state })
  }

  function hide() {
    if (open) navigate(-1)
  }

  return { open, show, hide }
}

/**
 * A layer (see useHistoryLayer) for something whose open state is kept
 * elsewhere, such as the one game menu of the app (see GameMenuHost): its
 * entry is added as it opens, Back closes it, and closing it any other way
 * goes back over the entry.
 *
 * `leave` goes to another page from it, in place of its entry, so that Back
 * from there returns to the page it was opened on rather than to it.
 */
export function useBackCloses(open: boolean, close: () => void) {
  const layer = useHistoryLayer()
  const navigate = useNavigate()
  const { key } = useLocation()
  const navigationType = useNavigationType()
  // Its entry in history, from opening until it is closed or left: added,
  // then shown once the location has caught up with it.
  const entry = useRef<'none' | 'added' | 'shown'>('none')
  // The location whose stale entry is being gone back over, so that a
  // render before Back lands does not go back a second time.
  const skipping = useRef<string | null>(null)

  useEffect(() => {
    if (open) {
      if (entry.current === 'none') {
        entry.current = 'added'
        layer.show()
      } else if (layer.open) {
        entry.current = 'shown'
      } else if (entry.current === 'shown') {
        // Back.
        entry.current = 'none'
        close()
      }
    } else if (entry.current !== 'none') {
      entry.current = 'none'
      layer.hide()
    } else if (layer.open && navigationType === 'POP' && skipping.current !== key) {
      // Its entry, left behind as it closed for a page or the game panel
      // opened over it (see `forget`), and reached again by Back: gone back
      // over, so that Back does not stop on it with nothing open.
      skipping.current = key
      layer.hide()
    }
  })

  function leave(to: string) {
    const replace = entry.current !== 'none'
    entry.current = 'none'
    navigate(to, { replace })
  }

  /** For a close that goes along with a navigation of its own, such as a
   * link's: its entry is left where it is, rather than gone back over,
   * which would undo that navigation before it lands. */
  function forget() {
    entry.current = 'none'
  }

  return { leave, forget }
}
