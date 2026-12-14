import type { ApiToken, CreatedApiToken } from '../types/apiToken'
import { apiFetch, apiSend } from './client'

/** Personal API tokens. Every call here needs a signed-in browser: a token
 * cannot manage tokens. */

export function listApiTokens(): Promise<ApiToken[]> {
  return apiFetch<ApiToken[]>('/tokens')
}

export function createApiToken(name: string, readOnly: boolean): Promise<CreatedApiToken> {
  return apiSend<CreatedApiToken>('/tokens', 'POST', { name, read_only: readOnly })
}

export function revokeApiToken(id: number): Promise<void> {
  return apiFetch<void>(`/tokens/${id}`, { method: 'DELETE' })
}
