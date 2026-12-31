import type { ApiToken, CreatedApiToken, NewApiToken, TokenPermissionsChange } from '../types/apiToken'
import { apiFetch, apiSend } from './client'

/** Personal API tokens. Every call here needs a signed-in browser: a token
 * cannot manage tokens. */

export function listApiTokens(): Promise<ApiToken[]> {
  return apiFetch<ApiToken[]>('/tokens')
}

/** Makes a token. It needs the account's password: a token outlives a
 * password change, so a session alone is not enough to make one. */
export function createApiToken(token: NewApiToken): Promise<CreatedApiToken> {
  return apiSend<CreatedApiToken>('/tokens', 'POST', token)
}

/** Changes what an assistant's token can do. It needs the password too. */
export function updateApiToken(id: number, change: TokenPermissionsChange): Promise<ApiToken> {
  return apiSend<ApiToken>(`/tokens/${id}`, 'PUT', change)
}

export function revokeApiToken(id: number): Promise<void> {
  return apiFetch<void>(`/tokens/${id}`, { method: 'DELETE' })
}
