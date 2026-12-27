import type { ComponentProps } from 'react'

const CORNERS = {
  'top-left': { place: 'top-0 left-0', at: 'top left' },
  'bottom-left': { place: 'bottom-0 left-0', at: 'bottom left' },
}

interface CoverMarkProps extends ComponentProps<'span'> {
  corner: keyof typeof CORNERS
  /** Whether what is under it is a picture or a strong colour (see
   * isPictured). */
  pictured: boolean
  /** The shade's size, as a class: enough to be behind all of the mark. */
  shade: string
}

/**
 * Something drawn in a corner of a cover: a game's score, the Wishlist tag.
 *
 * The corner is shaded a little behind it, so that it reads over a light
 * cover as well as a dark one. On a pale cover drawn by the app there is
 * nothing to stand out from: no shade, and the colour is the one in
 * `className` rather than white.
 *
 * Goes inside the cover's slot (see CoverImage's children).
 */
export function CoverMark({ corner, pictured, shade, className = '', children, ...props }: CoverMarkProps) {
  const { place, at } = CORNERS[corner]
  return (
    <>
      {pictured && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute ${place} ${shade}`}
          style={{ background: `radial-gradient(circle at ${at}, rgb(0 0 0 / 0.35), transparent 70%)` }}
        />
      )}
      <span {...props} className={`absolute flex ${pictured ? 'text-white' : ''} ${className}`}>
        {children}
      </span>
    </>
  )
}
