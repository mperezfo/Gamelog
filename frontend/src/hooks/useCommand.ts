import { createContext, use, useLayoutEffect, useRef, type ReactElement } from 'react'

import { useShortcut } from './useShortcut'

/** Where a command belongs in the palette, most specific first (see
 * COMMAND_GROUPS). */
export type CommandGroup = 'game' | 'page' | 'goto' | 'app'

/** The palette's groups, in the order it lists them. Only those `initial`
 * show before anything is typed: what is done often, where one is; the rest
 * (the theme, signing out...) waits to be asked for by name. */
export const COMMAND_GROUPS: { id: CommandGroup; initial: boolean }[] = [
  { id: 'game', initial: true },
  { id: 'page', initial: true },
  { id: 'goto', initial: true },
  { id: 'app', initial: false },
]

/** Something the palette can run (see CommandPalette). */
export interface Command {
  /** Unique among the commands on screen at once. */
  id: string
  group: CommandGroup
  label: string
  /** Drawn before the label, at the size of a menu's icons. */
  icon?: ReactElement
  /** The keys that run it without the palette, pressed one after another,
   * as they are shown: `['G', 'S']`. */
  keys?: string[]
  run: () => void
  /** Drawn in the colour of the app's delete buttons. */
  danger?: boolean
  /** At the end of its group, whoever registered first: signing out. */
  last?: boolean
}

/** What is on screen has registered, by whoever registered it. Written as
 * they render, without telling anyone: the palette only reads it as it
 * opens, and nothing under it changes while it is open. */
type CommandRegistry = Map<symbol, Command[]>

export const CommandsContext = createContext<CommandRegistry | null>(null)

/** Every command registered now, in the palette's order of groups. */
export function registeredCommands(registry: CommandRegistry): Command[] {
  const all = [...registry.values()].flat()
  return COMMAND_GROUPS.flatMap(({ id }) => {
    const group = all.filter((command) => command.group === id)
    return [...group.filter((command) => !command.last), ...group.filter((command) => command.last)]
  })
}

/**
 * Commands for the palette while the component that calls it is on screen,
 * which is what makes the palette list what can be done where one is: a
 * page's while it shows, the game panel's while it is open. Kept current on
 * every render, so that each runs with what the component has now.
 */
export function useCommands(commands: Command[]) {
  const registry = use(CommandsContext)
  const owner = useRef(Symbol('commands'))
  useLayoutEffect(() => {
    registry?.set(owner.current, commands)
  })
  useLayoutEffect(() => {
    const key = owner.current
    return () => {
      registry?.delete(key)
    }
  }, [registry])
}

/**
 * One command, and, with `shortcut`, the single key that runs it from
 * anywhere (see useShortcut): a shortcut made this way is always in the
 * palette too, with its key beside it. `enabled` false takes both away,
 * so the palette never lists what cannot be done at the moment.
 */
export function useCommand({
  shortcut,
  enabled = true,
  ...command
}: Omit<Command, 'keys'> & { shortcut?: string; enabled?: boolean }) {
  useShortcut(shortcut ?? '', command.run, enabled && Boolean(shortcut))
  useCommands(enabled ? [{ ...command, keys: shortcut ? [shortcut.toUpperCase()] : undefined }] : [])
}
