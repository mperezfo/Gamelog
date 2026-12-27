import aliases from 'virtual:emoji-aliases'

/** What can only be drawn as an emoji: a pictograph, half of a flag, or the
 * box of a keycap ("1️⃣"). A grapheme with none of these is plain text. */
export const PICTOGRAPHIC = /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u

/** What is drawn as an emoji in running text: a pictograph that is one by
 * default, or any asking to be one with U+FE0F, a flag or a keycap. A "™"
 * in a title is pictographic too, but reads as a letter there. */
const EMOJI_IN_TEXT = /\p{Emoji_Presentation}|\uFE0F|\p{Regional_Indicator}|⃣/u

/** The image of one grapheme (see emojiPlugin in vite.config.ts), named
 * after its code points, or null for one that is not an emoji. One on its
 * own, an icon, is an emoji whenever it can be: a bare heart is still meant
 * as one there. */
export function emojiSrc(grapheme: string, alone: boolean): string | null {
  if (!(alone ? PICTOGRAPHIC : EMOJI_IN_TEXT).test(grapheme)) return null
  const key = Array.from(grapheme, (char) => char.codePointAt(0)!.toString(16).padStart(4, '0')).join('-')
  return `/emoji/${aliases[key] ?? key}.png`
}
