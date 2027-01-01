import { useMemo, useState, type CSSProperties } from 'react'

import { genreColor } from '../lib/genreIcons'
import type { MapGame, MapGenre } from '../lib/genreMap'
import type { Circle, Point } from '../lib/genreMapLayout'
import { pathsOf, type Line } from '../lib/genreMapLines'

interface GenreMapLinesProps {
  genres: MapGenre[]
  circles: Circle[]
  /** Whether an island is in the background, where lines go over it. */
  isBehind: (index: number) => boolean
  /** Where the cover of a game is. */
  coverAt: (placed: MapGame) => Point
  /** The lines that show all the time while an island is open. */
  quiet: Line[]
  /** The lines of the island or the game that is pointed at or chosen. */
  strong: Line[]
  /** Whether the strong lines are those of one game. */
  one: boolean
  /** The scale of the map, so that the lines are equally thin at any scale. */
  scale: number
  /** Whether the quiet lines wait for the islands to get to their places. */
  late: boolean
}

/** The lines that join the games on the genre map with their other genres,
 * each with the colour of the genre it goes to. */
export function GenreMapLines({ genres, circles, isBehind, coverAt, quiet, strong, one, scale, late }: GenreMapLinesProps) {
  const group = { genres, circles, isBehind, coverAt }
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute top-0 left-0 z-1 size-px overflow-visible" fill="none" strokeLinecap="round">
      <Group {...group} lines={quiet} width={1.25 / scale} late={late} className={one || strong.length > 0 ? 'opacity-10' : 'opacity-45'} />
      <Group {...group} lines={strong} width={(one ? 2 : 1.5) / scale} late={false} className={one ? 'opacity-90' : 'opacity-65'} />
    </svg>
  )
}

interface GroupProps extends Pick<GenreMapLinesProps, 'genres' | 'circles' | 'isBehind' | 'coverAt' | 'late'> {
  lines: Line[]
  width: number
  className: string
}

function Group({ genres, circles, isBehind, coverAt, lines, width, late, className }: GroupProps) {
  const now = useMemo(
    () =>
      pathsOf(lines, circles, isBehind, coverAt).map((path) => ({ ...path, tint: genreColor(genres[path.to].genre) ?? 'var(--gl-ink-faint)' })),
    [genres, lines, circles, isBehind, coverAt],
  )
  const shown = now.length > 0
  // The last lines are kept while they fade out, and so are their colours: the
  // genres may be those of another year by then.
  const [last, setLast] = useState(now)
  if (shown && now !== last) setLast(now)
  // When they come back they are new ones, to be drawn from the start again.
  const [was, setWas] = useState({ shown, times: 0 })
  if (shown !== was.shown) setWas({ shown, times: was.times + (shown ? 1 : 0) })
  return (
    <g key={was.times} className={`transition-opacity duration-200 motion-reduce:transition-none ${shown ? className : 'opacity-0'}`}>
      {last.map(({ key, d, count, tint }) => (
        <path
          key={key}
          d={d}
          pathLength={1}
          stroke="currentColor"
          strokeWidth={width * Math.min(1 + (count - 1) * 0.5, 5)}
          className={`genre-map-line tint-exact ${late ? '[animation-delay:300ms]' : ''}`}
          style={{ '--tint': tint } as CSSProperties}
        />
      ))}
    </g>
  )
}
