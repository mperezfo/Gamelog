/** What a deleted item was. */
export type DeletedKind = 'game' | 'platform' | 'genre' | 'developer' | 'publisher'

/** A deleted game, as an export writes it: relations by name. */
export interface DeletedGame {
  title: string
  cover_image_url: string | null
  cover_focal_x: number | null
  cover_focal_y: number | null
  cover_zoom: number | null
  platform: string | null
}

/** A deleted platform, genre, developer or publisher. */
export interface DeletedRecord {
  name: string
  icon: string | null
  color?: string | null
  country?: string | null
}

/** Deleted, and how long it keeps things. */
export interface DeletedList {
  /** Days an item is kept; 0 for until it is deleted by hand. */
  keep_days: number
  items: DeletedItem[]
}

/** One item in Deleted, kept so that it can be restored. */
export interface DeletedItem {
  id: number
  kind: DeletedKind
  name: string
  deleted_at: string
  /** When it is deleted for good; null when it is kept until deleted by
   * hand. */
  expires_at: string | null
  game?: DeletedGame
  record?: DeletedRecord
}
