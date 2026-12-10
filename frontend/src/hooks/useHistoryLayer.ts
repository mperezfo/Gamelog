import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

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
