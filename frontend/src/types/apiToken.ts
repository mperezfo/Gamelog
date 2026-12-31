/** What an assistant's token can do besides reading. All false for any other
 * token. */
export interface TokenPermissions {
  can_add: boolean
  can_edit: boolean
  /** And restore what was deleted. */
  can_delete: boolean
}

/** A personal API token, as the list shows it: never the token itself. */
export interface ApiToken extends TokenPermissions {
  id: number
  name: string
  /** Refused anything that writes. */
  read_only: boolean
  /** For an AI assistant: it only works with the MCP server. */
  assistant: boolean
  /** RFC 3339. */
  created_at: string
  /** RFC 3339, to within a few minutes, or null while it never has been. */
  last_used_at: string | null
}

/** A token just created, the one time it comes with the token itself. */
export interface CreatedApiToken extends ApiToken {
  token: string
}

/** What a token is made with. */
export interface NewApiToken extends TokenPermissions, Pick<ApiToken, 'name' | 'read_only' | 'assistant'> {
  password: string
}

/** What an assistant's token is to be able to do from now on. */
export interface TokenPermissionsChange extends TokenPermissions {
  password: string
}

/** The longest name a token can have, as the API allows. */
export const MAX_TOKEN_NAME = 64
