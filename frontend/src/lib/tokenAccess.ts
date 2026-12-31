import type { ApiToken } from '../types/apiToken'

/** What a token can do, in a few words. */
export function tokenAccess(token: ApiToken): string {
  if (!token.assistant) return token.read_only ? 'Read only' : 'Full access'
  const verbs = [token.can_add && 'add', token.can_edit && 'edit', token.can_delete && 'delete'].filter(Boolean)
  const last = verbs.pop()
  if (!last) return 'Read only'
  return `Can ${verbs.length > 0 ? `${verbs.join(', ')} and ${last}` : last} games`
}
