/** A backup of the account on the server, whoever or whatever made it. */
export interface StoredFile {
  /** In bytes. */
  size: number
  taken_at: string
  /** How many games it holds, or null when the server cannot read it. */
  games: number | null
  /** Whether it is larger than the server restores
   * (GAMELOG_BACKUP_MAX_SIZE). */
  too_large: boolean
}

/** One backup the server took on its own. */
export interface StoredBackup extends StoredFile {
  /** The day it was taken on, "YYYY-MM-DD" in the server's time. */
  date: string
  /** What it is kept as: one of the last days, or the newest of one of the
   * last weeks or months (once that week or month is over). */
  kept_for: 'day' | 'week' | 'month'
  /** "YYYY-MM-DD": the last day it is expected to be kept, if a backup is
   * taken every day from now on. */
  kept_until: string
}

/** One the admin made by hand. */
export interface AdminBackup extends StoredFile {
  id: string
}

/** The backups the server takes on its own, and the account's. */
export interface ScheduledBackups {
  /** The account as it was just before its last restore. Kept whether or not
   * the server takes backups on its own. Left out when the account has never
   * been restored. */
  before_restore?: StoredFile
  /** Newest first, whether or not the server takes backups on its own. Left
   * out when there are none. */
  by_admin?: AdminBackup[]
  /** Whether the server takes them at all: set in its configuration, the
   * same for every account. When off, the retention and the backups are
   * empty. */
  enabled: boolean
  /** How many are kept of each kind: the newest of each of the last that
   * many days, weeks and months. */
  retention: { daily: number; weekly: number; monthly: number }
  /** Whether the newest is older than the schedule allows. */
  overdue: boolean
  /** Newest first. */
  backups: StoredBackup[]
}
