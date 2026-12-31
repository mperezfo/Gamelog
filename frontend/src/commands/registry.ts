import { createContext, createElement, use, useLayoutEffect, useRef, type ReactElement } from 'react'

import { useShortcutsOn } from '../hooks/useShortcutsOn'
import { warn } from '../lib/console'
import { GROUPS, groupOf, listingOf, type CommandGroup, type CommandSpec, type Noun } from './catalogue'
import { alternatives, ariaKeys, keyCaps, kindOf, steps, type KeyNotation } from './keys'

/** What runs a command, and whether it can be run now. */
export interface Binding {
  run: () => void
  /** False while it cannot be done: no row, no key. */
  enabled?: boolean
  /** False to keep its keys and leave it out of the palette: the section
   * already open, which `G` and its key take back to the top. */
  listed?: boolean
  /** Drawn in the place of the catalogue's, for one that shows how things
   * stand (the account's avatar). */
  icon?: ReactElement
  /** Said in the place of the catalogue's label where the same command
   * reads differently: "Create the game" while the game is a new one. */
  label?: string
  /** For a command written for any kind of record (see Noun). */
  noun?: Noun
}

/** A command and what runs it, for useCommands. */
export type CommandBinding = Binding & { command: CommandSpec }

/** A command on screen, bound to what runs it. */
export interface BoundCommand {
  command: CommandSpec
  label: string
  icon: ReactElement | null
  run: () => void
  group: CommandGroup
  /** Whether the palette shows it before anything is typed, once typed, or
   * not at all. */
  listing: 'first' | 'typed' | 'never'
}

/** What is on screen has bound, by whoever bound it. Written as they render,
 * without telling anyone: the palette reads it as it opens, and the keys as
 * they are pressed. */
export type CommandRegistry = Map<symbol, BoundCommand[]>

export const CommandsContext = createContext<CommandRegistry | null>(null)

/** The first key of a sequence while it waits for the next (see
 * CommandsProvider). */
export const PendingKeysContext = createContext<KeyNotation | null>(null)

/** Narrowest place first, then the catalogue's order. */
function byPlace(a: BoundCommand, b: BoundCommand) {
  return GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || a.command.order - b.command.order
}

function allBound(registry: CommandRegistry): BoundCommand[] {
  return [...registry.values()].flat()
}

/** The command a key, or a sequence, runs now. */
export function commandFor(registry: CommandRegistry, keys: KeyNotation): BoundCommand | undefined {
  const matches = allBound(registry)
    .filter((bound) => alternatives(bound.command.keys).includes(keys))
    .sort(byPlace)
  if (import.meta.env.DEV && matches.length > 1 && matches[0].group === matches[1].group) {
    warn('Two commands have the same keyboard shortcut', { keys, commands: `${matches[0].command.id} ${matches[1].command.id}` })
  }
  return matches[0]
}

/** Whether a key starts a sequence on screen. */
export function startsSequence(registry: CommandRegistry, key: KeyNotation): boolean {
  return allBound(registry).some((bound) =>
    alternatives(bound.command.keys).some((keys) => kindOf(keys) === 'sequence' && steps(keys)[0] === key),
  )
}

/** The first key of a sequence while it waits for the next, or null. */
export function usePendingKeys(): KeyNotation | null {
  return use(PendingKeysContext)
}

function bind({ command, run, listed = true, icon, label: own, noun }: CommandBinding): BoundCommand {
  let label: string
  if (own) label = own
  else if (typeof command.label === 'string') label = command.label
  else if (noun) label = command.label(noun)
  else throw new Error(`${command.id} is written for a kind of record, and needs its noun`)
  const Icon = command.icon
  return {
    command,
    label,
    icon: icon ?? (Icon ? createElement(Icon, { className: 'size-4' }) : null),
    run,
    group: groupOf(command),
    listing: listed ? listingOf(command) : 'never',
  }
}

/**
 * Commands of the catalogue, bound to what runs them while the component
 * that calls it is on screen, which is what makes the palette list what can
 * be done where one is, and the keys do it: a page's while it shows, the
 * game panel's while it is open. Kept current on every render, so that each
 * runs with what the component has now.
 */
export function useCommands(bindings: CommandBinding[]) {
  const registry = use(CommandsContext)
  const owner = useRef(Symbol('commands'))
  const bound = bindings.filter((binding) => binding.enabled !== false).map(bind)
  useLayoutEffect(() => {
    registry?.set(owner.current, bound)
  })
  useLayoutEffect(() => {
    const key = owner.current
    return () => {
      registry?.delete(key)
    }
  }, [registry])
}

/** One command of the catalogue, bound (see useCommands). */
export function useCommand<C extends CommandSpec>(
  command: C,
  binding: Binding & (C['label'] extends string ? { noun?: undefined } : { noun: Noun }),
) {
  useCommands([{ command, ...binding }])
}

/** Every command bound now that the palette lists, in its order. */
export function useRegisteredCommands(): () => BoundCommand[] {
  const registry = use(CommandsContext)
  return () => (registry ? allBound(registry).filter((bound) => bound.listing !== 'never').sort(byPlace) : [])
}

/**
 * What names a command's key on the element that does the same: the key
 * its tooltip draws (see Tooltips) and `aria-keyshortcuts`, the latter
 * only while the key works.
 */
export function useKeyHint(command: CommandSpec): { 'data-tooltip-kbd'?: string; 'aria-keyshortcuts'?: string } {
  const shortcutsOn = useShortcutsOn()
  const [keys] = alternatives(command.keys)
  if (!keys) return {}
  // A combination works with the single keys off, and is named still.
  if (!shortcutsOn && kindOf(keys) !== 'chord') return {}
  return { 'data-tooltip-kbd': keyCaps(keys).join(' '), 'aria-keyshortcuts': ariaKeys(keys) }
}
