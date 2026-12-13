/** One number per section of a document, as an import counts them. */
export interface ImportCounts {
  platforms: number
  genres: number
  developers: number
  publishers: number
  games: number
}

/** Something an import had to decide on its own, tied to the entry that
 * caused it. */
export interface ImportNote {
  section: string
  /** Position of the entry inside its section, counting from zero. -1 when
   * the note is about the import as a whole. */
  index: number
  entry: string
  message: string
}

/** The answer to a backup restore: what was written, and everything the
 * importer had to interpret or leave out along the way. */
export interface ImportReport {
  mode: string
  dry_run: boolean
  created: ImportCounts
  updated: ImportCounts
  deleted: ImportCounts
  skipped: ImportNote[]
  warnings: ImportNote[]
}

/** One backup the server keeps for the account. */
export interface StoredBackup {
  /** The day it was taken on, "YYYY-MM-DD" in the server's time. */
  date: string
  /** In bytes. */
  size: number
  taken_at: string
  /** How many games it holds, or null when the server cannot read it. */
  games: number | null
  /** What it is kept as: one of the last days, or the newest of one of the
   * last weeks or months (once that week or month is over). */
  kept_for: 'day' | 'week' | 'month'
  /** "YYYY-MM-DD": the last day it is expected to be kept, if a backup is
   * taken every day from now on. */
  kept_until: string
}

/** The backups the server takes on its own, and the account's. */
export interface ScheduledBackups {
  /** Whether the server takes them at all: set in its configuration, the
   * same for every account. When off, the rest is empty. */
  enabled: boolean
  /** How many are kept of each kind: the newest of each of the last that
   * many days, weeks and months. */
  retention: { daily: number; weekly: number; monthly: number }
  /** Whether the newest is older than the schedule allows. */
  overdue: boolean
  /** Newest first. */
  backups: StoredBackup[]
}
