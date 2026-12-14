/** The small accent "new" after the name of a record that is created only
 * when the game is saved: a genre, developer or publisher chip, or a new
 * platform.
 *
 * It sits on the name's baseline (see MultiSelectDropdown), lined up with a
 * lower-case name's x-height. `raised` centres it on the capitals of 14px
 * text instead, for platform names, which are mostly capitals (DC, PS5).
 * `onAccent` is for a chip that is itself the accent colour, a selected
 * genre's. */
export function NewMark({ raised = false, onAccent = false }: { raised?: boolean; onAccent?: boolean }) {
  return (
    <span
      className={[
        'shrink-0 text-[10px] leading-none font-semibold tracking-wide uppercase',
        onAccent ? 'text-accent-ink/75' : 'text-accent',
        raised ? 'relative bottom-[1.5px]' : '',
      ].join(' ')}
    >
      new
    </span>
  )
}
