import { useState } from 'react'

import { genreArt } from '../lib/coverArt'
import { GeneratedCover, type CoverSubject } from './GeneratedCover'

const FADE_IN = 'animate-appear'
const FADE_OUT = 'animate-disappear motion-reduce:hidden'

/**
 * The cover drawn for the game being edited, which follows the form: the
 * title as it is typed, and a change of genres by fading into the cover of
 * the new ones, or out with none left. Shows nothing for a game with no genre.
 */
export function DraftCover({ game }: { game: CoverSubject }) {
  const { genres } = game
  const look = genreArt(genres)
    .map(({ src, color }) => `${src} ${color}`)
    .join()
  const [current, setCurrent] = useState({ look, genres })
  // What the current one fades in over, or what fades out.
  const [previous, setPrevious] = useState<typeof current | null>(null)
  if (look !== current.look) {
    setPrevious(current)
    setCurrent({ look, genres })
  }

  return (
    <>
      {previous?.look && (
        <span key={previous.look} className={`absolute inset-0 ${look ? '' : FADE_OUT}`} onAnimationEnd={() => setPrevious(null)}>
          <GeneratedCover game={{ ...game, genres: previous.genres }} small={false} />
        </span>
      )}
      {look && (
        <span key={look} className={`absolute inset-0 ${previous ? FADE_IN : ''}`} onAnimationEnd={() => setPrevious(null)}>
          <GeneratedCover game={game} small={false} />
        </span>
      )}
    </>
  )
}
