/** A personal API token, as the list shows it: never the token itself. */
export interface ApiToken {
  id: number
  name: string
  /** Refused anything that writes. */
  read_only: boolean
  /** RFC 3339. */
  created_at: string
  /** RFC 3339, to within a few minutes, or null while it never has been. */
  last_used_at: string | null
}

/** A token just created, the one time it comes with the token itself. */
export interface CreatedApiToken extends ApiToken {
  token: string
}

/** The longest name a token can have, as the API allows. */
export const MAX_TOKEN_NAME = 64
