import { useEffect, useState } from 'react'

import { readStored, store } from '../lib/storage'

/** A choice kept in this browser (see lib/storage), as state. */
export function useStoredState<T extends string>(key: string, allowed: readonly T[], fallback: T) {
  const [value, setValue] = useState(() => readStored(key, allowed, fallback))

  useEffect(() => store(key, value), [key, value])

  return [value, setValue] as const
}
