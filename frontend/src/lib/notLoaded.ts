/** Why a list is not there yet: it is still loading, or the error that
 * stopped it. */
export type NotLoaded = 'loading' | Error

/** Why a query has no data, or undefined if it has. A list that is not there
 * yet must not read as an empty one, in which nothing matches a search and
 * every name is new. */
export function notLoaded({ data, error }: { data?: unknown; error: Error | null }): NotLoaded | undefined {
  return data ? undefined : (error ?? 'loading')
}
