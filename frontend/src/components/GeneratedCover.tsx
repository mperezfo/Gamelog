import { useSyncExternalStore, type CSSProperties } from 'react'

import { coverTint, genreArt } from '../lib/coverArt'
import { fitTitle, initialOf, loadedFonts, splitTitle, type Fit } from '../lib/coverTitle'
import { useEmojiArt, useFineIcon } from '../queries/useCoverArt'
import type { Game } from '../types/game'
import { Emoji } from './Emoji'

/** What a cover is drawn from. A deleted game keeps no genres. */
export type CoverSubject = Pick<Game, 'title'> & Partial<Pick<Game, 'genres'>>

interface GeneratedCoverProps {
  game: CoverSubject
  /** A thumbnail, too small for the title. */
  small: boolean
  /** Whether the title is written right below it. */
  titled?: boolean
  className?: string
}

/** Where a thumbnail's icon or initial goes: in the middle, or clear of the
 * Wishlist tag in the corner (see WishlistCoverMark) where there is one. */
const MIDDLE = 'inset-[14%] group-has-[~[role=img]]/cover:inset-[34%_8%_8%_34%]'

/**
 * The cover of a game that has none, drawn by the app: its title over the
 * colour of its main genre, which turns to the second's towards the bottom,
 * and the main one's icon running off a corner. Genres without an icon are
 * left out (see genreArt). With no genre left it is a pale grey and the title
 * alone, so that it reads as a game with something missing.
 *
 * A thumbnail shows the icon alone, or the title's initial without one. So
 * does a card on the Dashboard's board with no genre and its title right
 * below (`titled`), which would otherwise be an empty box with the same title
 * twice.
 *
 * Fills a cover's slot (see CoverImage), upright or lying down. Hidden from
 * a screen reader: the title is always written next to it as well.
 */
export function GeneratedCover({ game, small, titled = false, className = '' }: GeneratedCoverProps) {
  const [art = null, second = null] = genreArt(game.genres)
  const emoji = useEmojiArt(art?.emoji ? art.src : null)
  const secondEmoji = useEmojiArt(second?.emoji ? second.src : null)
  const fine = useFineIcon(art && !art.emoji && !small ? art.src : null)
  const picture = art?.emoji ? emoji?.src : small ? art?.src : fine
  const lettered = !small && (art !== null || !titled)

  return (
    <span
      aria-hidden="true"
      className={[
        'group/cover absolute inset-0 isolate overflow-hidden [container-type:size] select-none',
        art ? 'cover-tint text-white' : 'cover-blank',
        second ? '[--tint-hold:30%]' : '',
        // A game not out yet (UNRELEASED_IMAGE) fades less than a picture
        // does, for its title to be read.
        '[&.opacity-60]:opacity-80',
        className,
      ].join(' ')}
      style={
        art
          ? ({
              '--tint': coverTint(art.color ?? emoji?.color),
              '--tint-end': second && coverTint(second.color ?? secondEmoji?.color),
            } as CSSProperties)
          : undefined
      }
    >
      {picture && (
        <span
          className={[
            'absolute',
            small
              ? `${MIDDLE} opacity-90`
              : '-right-[20cqw] -bottom-[16cqw] size-[98cqw] -rotate-12 opacity-30 wide:-right-[6cqw] wide:-bottom-[18cqw] wide:size-[62cqw]',
            art?.emoji ? 'mix-blend-luminosity' : 'bg-current',
          ].join(' ')}
          style={art?.emoji ? { background: placed(picture) } : { mask: placed(picture), WebkitMask: placed(picture) }}
        />
      )}
      {lettered && <CoverTitle title={game.title} />}
      {!art && !lettered && <Initial title={game.title} />}
    </span>
  )
}

/** The letter that stands for the title. An SVG's text goes exactly where it
 * is told: a line of text is placed by the font's own measures, which left
 * the letter up to 2.5px low. */
function Initial({ title }: { title: string }) {
  return (
    <span className={`absolute ${MIDDLE}`}>
      <svg viewBox="0 0 100 100" className="size-full overflow-visible">
        {/* Young Serif's capitals are three quarters of its size, so that
            84.5 is where one of 92 stands to be in the middle. */}
        <text x="50" y="84.5" textAnchor="middle" fontSize="92" className="cover-type fill-current tracking-normal">
          {initialOf(title)}
        </text>
      </svg>
    </span>
  )
}

function placed(image: string): string {
  return `url("${image}") center / contain no-repeat`
}

/** The title, large, and what follows a colon in it, small. */
function CoverTitle({ title }: { title: string }) {
  useSyncExternalStore(loadedFonts.subscribe, loadedFonts.count)
  const { upright, wide } = fitTitle(title)
  const [name, rest] = splitTitle(title)

  return (
    // Clear of the Wishlist tag in the corner.
    <span className="relative flex flex-col gap-[3cqw] px-[9cqw] pt-[max(14cqw,24px)] wide:gap-[1.6cqw] wide:px-[5cqw] wide:pt-[max(5cqw,9px)]">
      <TitlePart text={name} upright={upright.name} wide={wide.name} className="leading-[1.06]" />
      {rest && upright.rest && wide.rest && (
        <TitlePart
          text={rest}
          upright={upright.rest}
          wide={wide.rest}
          // Left out where it would be too small to read.
          className="leading-[1.14] opacity-90 @max-[96px]:hidden wide:@max-[140px]:hidden"
        />
      )}
    </span>
  )
}

function TitlePart({ text, upright, wide, className }: { text: string; upright: Fit; wide: Fit; className: string }) {
  return (
    <span
      // The padding is room for the last line's descenders, which the
      // clamp would clip.
      className={`cover-type -mb-[0.15em] line-clamp-(--lines) pb-[0.15em] text-(length:--size) text-balance wrap-anywhere wide:line-clamp-(--wide-lines) wide:text-(length:--wide-size) ${className}`}
      style={
        {
          '--size': `${upright.size}cqw`,
          '--lines': upright.lines,
          '--wide-size': `${wide.size}cqw`,
          '--wide-lines': wide.lines,
        } as CSSProperties
      }
    >
      <Emoji value={text} />
    </span>
  )
}
