import type { Game, GameChanges, GameInput } from '../types/game'
import { apiFetch, apiSend } from './client'

/** The whole library: the app filters, sorts and counts it on the device. */
export function listGames(): Promise<Game[]> {
  return apiFetch<Game[]>('/games')
}

/** ref is a game's numeric id or its slug: the API accepts either. */
export function getGame(ref: number | string): Promise<Game> {
  return apiFetch<Game>(`/games/${ref}`)
}

export function createGame(input: GameInput): Promise<Game> {
  return apiSend<Game>('/games', 'POST', input)
}

export function updateGame(id: number, changes: GameChanges): Promise<Game> {
  return apiSend<Game>(`/games/${id}`, 'PATCH', changes)
}

/** Deletes a game, keeping it in Deleted: the answer names its copy there,
 * to undo the delete with (see restoreDeleted). */
export function deleteGame(id: number): Promise<{ deleted_id: number }> {
  return apiFetch<{ deleted_id: number }>(`/games/${id}`, { method: 'DELETE' })
}
