import { useLocation, useNavigate } from 'react-router-dom'

import { useStepBack } from './useStepBack'

/** What a parameter keeps in the history entry that set it: the names of
 * the parameters this entry added, alongside whatever else its state holds
 * (see useHistoryLayer). */
interface ParamState {
  params?: string[]
  layers?: string[]
}

/**
 * A query parameter that is a step in history of its own, like the game
 * panel's `?modal=`: Back takes it away again, rather than leaving the page.
 *
 * Setting it where the address has none adds a history entry, marked in its
 * state; setting it where there is one already replaces it, so that going
 * from one value to the next adds nothing. Clearing it goes back over the
 * entry that added it, so nothing is left behind and the next Back does what
 * it would have done before; on an address reached with the parameter
 * already in it (a link), which has no entry before it to go back to, it
 * replaces the entry with the address without it.
 */
export function useHistoryParam(key: string) {
  const location = useLocation()
  const navigate = useNavigate()
  const stepBack = useStepBack()
  const state = location.state as ParamState | null
  const value = new URLSearchParams(location.search).get(key)

  function addressWith(update: (params: URLSearchParams) => void) {
    const params = new URLSearchParams(location.search)
    update(params)
    const search = params.toString()
    return { pathname: location.pathname, search: search ? `?${search}` : '', hash: location.hash }
  }

  function set(next: string) {
    if (next === value) return
    const to = addressWith((params) => params.set(key, next))
    if (value !== null) {
      navigate(to, { replace: true, state })
      return
    }
    // A layer open in this entry stays with it, not carried into the next.
    const { layers: _layers, ...rest } = state ?? {}
    navigate(to, { state: { ...rest, params: [...(state?.params ?? []), key] } })
  }

  function clear() {
    if (value === null) return
    if (state?.params?.includes(key)) {
      stepBack()
      return
    }
    navigate(
      addressWith((params) => params.delete(key)),
      { replace: true, state },
    )
  }

  return { value, set, clear }
}
