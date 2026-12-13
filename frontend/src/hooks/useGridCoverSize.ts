import { useEffect, useState } from 'react'

/** How large the covers of the Games page's grid are. */
export type CoverSize = 'small' | 'medium' | 'large'

export const COVER_SIZES: CoverSize[] = ['small', 'medium', 'large']

/** The narrowest a cover gets at each size: the grid fits as many columns
 * of at least this width as there is room for, and shares out the rest. */
export const COVER_MIN_WIDTH: Record<CoverSize, number> = { small: 112, medium: 150, large: 200 }

/** Per browser, like the sidebar's pin (see useSidebarPinned), not an
 * account setting: a large monitor, a tablet and a phone each want their
 * own. */
const STORAGE_KEY = 'gamelog.gridCoverSize'

function readStored(): CoverSize {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (COVER_SIZES.includes(stored as CoverSize)) return stored as CoverSize
  } catch {
    // Storage can be blocked entirely; the default is still fine.
  }
  return 'medium'
}

/** The size one step larger (1) or smaller (-1), if there is one. */
export function stepCoverSize(size: CoverSize, step: 1 | -1): CoverSize {
  const index = COVER_SIZES.indexOf(size) + step
  return COVER_SIZES[Math.max(0, Math.min(COVER_SIZES.length - 1, index))]
}

/** The size of the grid's covers on this device. */
export function useGridCoverSize(): [CoverSize, (size: CoverSize) => void] {
  const [size, setSize] = useState(readStored)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, size)
    } catch {
      // The choice then lasts for this page only, which is better than failing.
    }
  }, [size])

  return [size, setSize]
}
