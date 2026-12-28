/**
 * How the catalogue writes keys (see catalogue.ts), and what is made of
 * that: the keys drawn beside a command, `aria-keyshortcuts`, and the match
 * against a key pressed.
 *
 * A key is written as it is drawn: `N`, `/`. Several pressed one after the
 * other are set apart by a space: `G S`, a sequence. Several held together
 * are joined by `+`, the modifier first: `Ctrl+K`, a combination, which
 * takes `⌘` in the place of `Ctrl` on a Mac. A command with more than one
 * way to press it lists them: `['Ctrl+K', 'Ctrl+P']`.
 */

/** One way to press a command, in the catalogue's notation. */
export type KeyNotation = string

/** What a command's `keys` may be: one way to press it, or several. */
export type Keys = KeyNotation | readonly KeyNotation[]

/** A single key, a combination held together, or keys one after another. */
export type KeyKind = 'single' | 'chord' | 'sequence'

/** Keys that only modify another, and are never a key of their own. */
const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'OS'])

/** Every way to press a command, none for a command without keys. */
export function alternatives(keys: Keys | undefined): readonly KeyNotation[] {
  if (keys === undefined) return []
  return typeof keys === 'string' ? [keys] : keys
}

/** The first way to press a command, as it is written in a sentence of
 * plain text: `N`, `Ctrl+K`. */
export function keyText(keys: Keys | undefined): string {
  return alternatives(keys)[0] ?? ''
}

/** The keys of a sequence, one per step: `G S` is `['G', 'S']`, and a single
 * key or a combination is a step of its own. */
export function steps(keys: KeyNotation): string[] {
  return keys.split(' ')
}

export function kindOf(keys: KeyNotation): KeyKind {
  const all = steps(keys)
  if (all.length > 1) return 'sequence'
  return all[0].includes('+') ? 'chord' : 'single'
}

/** Each key to draw, in order: `G S` is `G` and `S`, `Ctrl+K` is `Ctrl` and
 * `K`. */
export function keyCaps(keys: KeyNotation): string[] {
  return steps(keys).flatMap((step) => step.split('+'))
}

/** The keys as `aria-keyshortcuts` names them: `n`, `Control+K`. A sequence
 * has no way to be said there, and is left out. */
export function ariaKeys(keys: KeyNotation): string | undefined {
  switch (kindOf(keys)) {
    case 'single':
      return keys.toLowerCase()
    case 'chord':
      return keys.replace('Ctrl+', 'Control+')
    case 'sequence':
      return undefined
  }
}

/** Whether the key pressed only modifies another, on its own so far. */
export function isModifier(event: KeyboardEvent): boolean {
  return MODIFIERS.has(event.key)
}

/**
 * A key pressed, in the catalogue's notation, or null when it is no key of
 * the app's: a modifier on its own, or anything with `Alt`, which is the
 * system's (and `AltGr`'s, which types characters on many layouts).
 *
 * A letter is written in capitals, as the catalogue writes it, the space
 * bar as `Space`, and `Shift` is not part of a key: it is what types `/` on
 * a Spanish keyboard, as `Shift+7`. `Ctrl` and `⌘` are one and the same, so
 * that `Ctrl+K` is `⌘K` on a Mac. With `Shift` as well, they are left to the
 * browser: `Ctrl+Shift+K` opens a console in Firefox.
 */
export function eventKey(event: KeyboardEvent): KeyNotation | null {
  if (event.altKey || isModifier(event)) return null
  const held = event.ctrlKey || event.metaKey
  if (held && event.shiftKey) return null
  const key = event.key === ' ' ? 'Space' : event.key.length === 1 ? event.key.toUpperCase() : event.key
  return held ? `Ctrl+${key}` : key
}

/** Whether the key pressed is one of the ways to press `keys`. */
export function matchesKeys(event: KeyboardEvent, keys: Keys | undefined): boolean {
  const key = eventKey(event)
  return key !== null && alternatives(keys).includes(key)
}
