import { coverFocalStyle } from '../lib/cover'
import { genreColor } from '../lib/genreIcons'
import type { MapGame, MapGenre } from '../lib/genreMap'
import { CoverImage } from './CoverImage'
import { Emoji } from './Emoji'
import { Fade } from './Fade'
import { ChevronRightIcon } from './icons'
import { LookupIcon } from './LookupIcon'

/** How much of the bottom of the map GenreMapGame covers, in pixels. */
export const GAME_ROOM = 92

interface GenreMapGameProps {
  /** Nothing while no game is chosen. */
  placed: MapGame | undefined
  genres: MapGenre[]
  onOpen: (placed: MapGame) => void
}

/** The title and the genres of the game chosen on the genre map with a finger,
 * at the bottom. A finger cannot point at the covers to tell the games apart.
 * Pressing this opens the game. */
export function GenreMapGame({ placed, genres, onOpen }: GenreMapGameProps) {
  return (
    <Fade className="absolute inset-x-3 bottom-3 mx-auto block max-w-md">
      {placed && (
        <button
          type="button"
          onClick={() => onOpen(placed)}
          className="flex w-full items-center gap-3 rounded-control border border-line bg-surface p-2.5 text-left shadow-popover focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
        >
          <CoverImage
            key={placed.game.id}
            url={placed.game.cover_image_url}
            game={placed.game}
            size="sm"
            className="aspect-[3/4] w-10 shrink-0 rounded-[3px] bg-well"
            style={coverFocalStyle(placed.game)}
            iconClassName="size-4"
          />
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="truncate text-sm font-medium text-ink">
              <Emoji value={placed.game.title} />
            </span>
            <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-muted">
              {placed.genres.map((index) => {
                const { genre } = genres[index]
                return (
                  <span key={genre.id} className="flex items-center gap-1">
                    {genre.icon && <LookupIcon value={genre.icon} color={genreColor(genre)} />}
                    <Emoji value={genre.name} />
                  </span>
                )
              })}
            </span>
          </span>
          <ChevronRightIcon className="size-4 shrink-0 text-ink-faint" />
        </button>
      )}
    </Fade>
  )
}
