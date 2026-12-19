import { use, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'

import { COMMAND_GROUPS, CommandsContext, registeredCommands, useCommands, type Command } from '../hooks/useCommand'
import { useShortcutsOn } from '../hooks/useShortcut'
import { useUpdatePreferences } from '../hooks/useSession'
import { fuzzySearch, type FuzzyMatch } from '../lib/fuzzy'
import { useThemeChoice } from '../theme/themeContext'
import type { Theme } from '../types/auth'
import { HighlightMatch } from './HighlightMatch'
import { KeyIcon, MonitorIcon, MoonIcon, SearchIcon, SunIcon } from './icons'
import { KeyHint } from './KeyHint'

/** What else covers the page and keeps its keys to itself: a menu, a
 * popover, a dialog. Not the game panel, whose commands the palette is for. */
const COVERED = '[data-popover], [role="menu"], [role="dialog"]:not([data-game-panel])'

const THEMES: { theme: Theme; label: string; icon: typeof SunIcon }[] = [
  { theme: 'light', label: 'Use light theme', icon: SunIcon },
  { theme: 'dark', label: 'Use dark theme', icon: MoonIcon },
  { theme: 'system', label: "Use the system's theme", icon: MonitorIcon },
]

/** `Ctrl+K` or `Ctrl+P` (`⌘` on a Mac): the keys that open and close it. */
function isPaletteKey(event: KeyboardEvent | ReactKeyboardEvent) {
  const key = event.key.toLowerCase()
  return (event.ctrlKey || event.metaKey) && !event.altKey && (key === 'k' || key === 'p')
}

/** One row of the list: a command, and what of its label matched. */
interface Row {
  command: Command
  match?: FuzzyMatch
}

/**
 * What can be done where one is, run from the keyboard: `Ctrl+K` or
 * `Ctrl+P` (`⌘` on a Mac), in the place of the browser's own. They work
 * with the keyboard shortcuts off too: a combination is never pressed by
 * accident, which is what turning them off is for (see Preferences), and
 * whoever turns them off is often who needs the palette most.
 *
 * It lists the commands on screen (see useCommand), so what it offers
 * follows the page and the game panel by itself. With nothing typed, only
 * what is done often here: the open game's commands, the page's, and the
 * other sections, each with an icon and the keys that run it without the
 * palette (while those work), groups set apart by a line rather than a
 * heading. Typing looks
 * through everything, the theme and signing out included, best match first.
 * Commands only: games and the rest are found with the search (`F`).
 *
 * A small box near the top, over everything but the tooltips. Its keys stay
 * its own: `Esc` closes it and nothing under it, not even the game panel.
 */
export function CommandPalette() {
  const registry = use(CommandsContext)
  const shortcutsOn = useShortcutsOn()
  const [open, setOpen] = useState(false)
  const [commands, setCommands] = useState<Command[]>([])
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const returnFocus = useRef<HTMLElement | null>(null)
  const listId = useId()

  useAppCommands()

  // Read as it opens: nothing under it changes while it is open.
  function show() {
    if (!registry) return
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setCommands(registeredCommands(registry))
    setQuery('')
    setActiveIndex(0)
    setOpen(true)
  }

  function hide() {
    setOpen(false)
    returnFocus.current?.focus({ preventScroll: true })
    returnFocus.current = null
  }

  function run(command: Command) {
    // Focus goes back first, for a command that moves it (the search) to
    // take it from there.
    hide()
    command.run()
  }

  const showRef = useRef(show)
  useEffect(() => {
    showRef.current = show
  })
  useEffect(() => {
    if (open) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || !isPaletteKey(event)) return
      if (document.querySelector(COVERED)) return
      event.preventDefault()
      showRef.current()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open])

  const rows: Row[] = useMemo(() => {
    if (query.trim()) {
      return fuzzySearch(query, commands, (command) => command.label, commands.length).map(({ item, match }) => ({
        command: item,
        match,
      }))
    }
    const initial = new Set(COMMAND_GROUPS.filter((group) => group.initial).map((group) => group.id))
    return commands.filter((command) => initial.has(command.group)).map((command) => ({ command }))
  }, [query, commands])
  const safeIndex = Math.min(activeIndex, Math.max(rows.length - 1, 0))
  const optionRefs = useRef<(HTMLDivElement | null)[]>([])

  function move(index: number) {
    setActiveIndex(index)
    optionRefs.current[index]?.scrollIntoView({ block: 'nearest' })
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    // Its keys are its own, never the page's or the panel's under it.
    event.stopPropagation()
    if (event.key === 'Escape' || isPaletteKey(event)) {
      event.preventDefault()
      hide()
    } else if (event.key === 'ArrowDown' && rows.length) {
      event.preventDefault()
      move((safeIndex + 1) % rows.length)
    } else if (event.key === 'ArrowUp' && rows.length) {
      event.preventDefault()
      move((safeIndex - 1 + rows.length) % rows.length)
    } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      const row = rows[safeIndex]
      if (row) run(row.command)
    } else if (event.key === 'Tab') {
      event.preventDefault()
    }
  }

  if (!open) return null

  return createPortal(
    <div className="fixed inset-0 z-[70]" onPointerDown={hide}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Commands"
        onPointerDown={(event) => event.stopPropagation()}
        className="absolute top-[12vh] left-1/2 flex max-h-[70vh] w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 animate-[gl-appear_100ms_ease-out] flex-col overflow-hidden rounded-control border border-line bg-surface shadow-popover motion-reduce:animate-none"
      >
        <div className="relative shrink-0 border-b border-line">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-ink-faint" />
          <input
            autoFocus
            autoComplete="off"
            spellCheck={false}
            type="text"
            value={query}
            placeholder="Search commands…"
            aria-label="Search commands"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={rows.length ? `${listId}-${safeIndex}` : undefined}
            onChange={(event) => {
              setQuery(event.target.value)
              setActiveIndex(0)
            }}
            onKeyDown={handleKeyDown}
            className="h-10 w-full bg-transparent pr-3 pl-8 text-sm text-ink outline-none placeholder:text-ink-faint"
          />
        </div>
        <div id={listId} role="listbox" aria-label="Commands" className="scrollbar-persistent min-h-0 overflow-y-auto p-1">
          {rows.length === 0 && <p className="px-2 py-2 text-[13px] text-ink-faint">No commands</p>}
          {rows.map(({ command, match }, index) => {
            const active = index === safeIndex
            // A line where one group gives way to the next, not a heading:
            // the icons and names say well enough what each is.
            const apart = !query.trim() && index > 0 && rows[index - 1].command.group !== command.group
            return (
              <div key={command.id}>
                {apart && <div role="separator" className="mx-1 my-1 border-t border-line" />}
                <div
                  ref={(node) => {
                    optionRefs.current[index] = node
                  }}
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={active}
                  onPointerMove={() => {
                    if (!active) setActiveIndex(index)
                  }}
                  onClick={() => run(command)}
                  className={[
                    'flex h-8 cursor-default items-center gap-2.5 rounded-control px-2 text-sm transition-colors duration-75',
                    active ? 'bg-hover' : '',
                    command.danger ? 'text-danger' : active ? 'text-ink' : 'text-ink-muted',
                  ].join(' ')}
                >
                  {command.icon && (
                    <span className={`flex size-4 shrink-0 items-center justify-center ${command.danger ? '' : active ? 'text-ink' : 'text-ink-faint'}`}>
                      {command.icon}
                    </span>
                  )}
                  <span className="min-w-0 flex-1 truncate">
                    {match ? <HighlightMatch text={command.label} indices={match.indices} /> : command.label}
                  </span>
                  {/* One key for the whole sequence, "G S", rather than one
                      for each of its keys. */}
                  {shortcutsOn && command.keys && <KeyHint>{command.keys}</KeyHint>}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** The commands that belong to no page: the theme, and the shortcuts. */
function useAppCommands() {
  const { theme, setTheme } = useThemeChoice()
  const updatePreferences = useUpdatePreferences()
  const shortcutsOn = useShortcutsOn()

  useCommands([
    ...THEMES.filter((other) => other.theme !== theme).map(({ theme: other, label, icon: Icon }) => ({
      id: `theme-${other}`,
      group: 'app' as const,
      label,
      icon: <Icon className="size-4" />,
      run: () => setTheme(other),
    })),
    {
      id: 'shortcuts',
      group: 'app',
      label: shortcutsOn ? 'Turn keyboard shortcuts off' : 'Turn keyboard shortcuts on',
      icon: <KeyIcon className="size-4" />,
      run: () => updatePreferences.mutate({ keyboard_shortcuts: shortcutsOn ? 'off' : 'on' }),
    },
  ])
}
