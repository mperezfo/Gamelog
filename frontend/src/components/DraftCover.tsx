import { useState } from 'react'

import { genreArt } from '../lib/coverArt'
import { GeneratedCover, type CoverSubject } from './GeneratedCover'

const FADE_IN = 'animate-[gl-appear_100ms_ease-out] motion-reduce:animate-none'
const FADE_OUT = 'animate-[gl-disappear_100ms_ease-out_forwards] motion-reduce:hidden'

/**
 * The cover drawn for the game being edited, which follows the form: the
 * title as it is typed, and a change of genre by fading into the next one's
 * cover, or out with none left. Shows nothing for a game with no genre.
 */
export function DraftCover({ game }: { game: CoverSubject }) {
  const { genres } = game
  const art = genreArt(genres)
  const look = art && `${art.src} ${art.color}`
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
