import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'

import { COMMANDS } from '../commands/catalogue'
import { alternatives, keyCaps, kindOf, matchesKeys } from '../commands/keys'
import { useCommand, useCommands, useRegisteredCommands, type BoundCommand } from '../commands/registry'
import { useShortcutsOn } from '../hooks/useShortcutsOn'
import { useUpdatePreferences } from '../queries/useSession'
import { debug } from '../lib/console'
import { fuzzySearch, type FuzzyMatch } from '../lib/fuzzy'
import { useThemeChoice } from '../theme/themeContext'
import { HighlightMatch } from './HighlightMatch'
import { SearchIcon } from './icons'
import { KeyHint } from './KeyHint'

/** One row of the list: a command, and what of its label matched. */
interface Row {
  command: BoundCommand
  match?: FuzzyMatch
}

/**
 * What can be done where one is, run from the keyboard: `Ctrl+K` or
 * `Ctrl+P` (`⌘` on a Mac, see the catalogue), in the place of the
 * browser's own. They work with the keyboard shortcuts off too: a
 * combination is never pressed by accident, which is what turning them off
 * is for (see Preferences), and whoever turns them off is often who needs
 * the palette most.
 *
 * It lists the commands on screen (see commands/registry), so what it
 * offers follows the page and the game panel by itself, in the catalogue's
 * order; the page's wait while the panel covers it (`pageCovered`). With
 * nothing typed, only what is done often here: the open game's commands,
 * the page's, and the other sections, each with an icon and the keys that
 * run it without the palette (while those work), groups set apart by a line
 * rather than a heading. Typing looks through everything, the theme,
 * signing out and the page's every sort and filter included, best match
 * first. Commands only: games and the rest are found with the search
 * (`F`).
 *
 * A small box near the top, over everything but the tooltips. Its keys stay
 * its own: `Esc` closes it and nothing under it, not even the game panel.
 */
export function CommandPalette({ pageCovered }: { pageCovered: boolean }) {
  const registered = useRegisteredCommands()
  const shortcutsOn = useShortcutsOn()
  const [open, setOpen] = useState(false)
  const [commands, setCommands] = useState<BoundCommand[]>([])
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const returnFocus = useRef<HTMLElement | null>(null)
  const listId = useId()

  useAppCommands()
  useCommand(COMMANDS.palette, { run: show, enabled: !open })

  // Read as it opens: nothing under it changes while it is open.
  function show() {
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setCommands(registered().filter((command) => !(pageCovered && command.group === 'page')))
    setQuery('')
    setActiveIndex(0)
    setOpen(true)
  }

  function hide() {
    setOpen(false)
    returnFocus.current?.focus({ preventScroll: true })
    returnFocus.current = null
  }

  // Esc and Ctrl+K close it even once a click has taken the focus out of
  // its box: caught before anything under it, the game panel included,
  // hears them.
  useEffect(() => {
    if (!open) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' && !matchesKeys(event, COMMANDS.palette.keys)) return
      event.preventDefault()
      event.stopPropagation()
      hide()
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  })

  function run(command: BoundCommand) {
    // Focus goes back first, for a command that moves it (the search) to
    // take it from there.
    hide()
    debug('Ran a command', { command: command.command.id, from: 'palette' })
    command.run()
  }

  const rows: Row[] = useMemo(() => {
    if (query.trim()) {
      return fuzzySearch(query, commands, (command) => command.label, commands.length).map(({ item, match }) => ({
        command: item,
        match,
      }))
    }
    return commands.filter((command) => command.listing === 'first').map((command) => ({ command }))
  }, [query, commands])
  const safeIndex = Math.min(activeIndex, Math.max(rows.length - 1, 0))
  const optionRefs = useRef<(HTMLDivElement | null)[]>([])

  // The box around the list takes the list's height, in pixels, so that it
  // eases from one to the next as typing changes the list, from wherever it
  // has got to (see MenuSteps). The list itself has its full height at once,
  // up to the most the palette takes: only the box is animated, so the list
  // never shows a scrollbar it does not need while the box catches up.
  const boxRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = boxRef.current
    const list = listRef.current
    if (!open || !box || !list) return
    const fit = () => {
      box.style.height = `${list.getBoundingClientRect().height}px`
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(list)
    return () => observer.disconnect()
  }, [open])

  function move(index: number) {
    setActiveIndex(index)
    optionRefs.current[index]?.scrollIntoView({ block: 'nearest' })
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    // Its keys are its own, never the page's or the panel's under it.
    event.stopPropagation()
    if (event.key === 'Escape' || matchesKeys(event.nativeEvent, COMMANDS.palette.keys)) {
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
        className="absolute top-[12vh] left-1/2 flex w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 animate-[gl-appear_100ms_ease-out] flex-col overflow-hidden rounded-control border border-line bg-surface shadow-popover motion-reduce:animate-none"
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
            className="h-10 w-full bg-transparent pr-3 pl-8 text-sm text-ink outline-none placeholder:text-ink-faint pointer-coarse:text-base"
          />
        </div>
        <div
          ref={boxRef}
          className="overflow-clip transition-[height] duration-100 ease-out motion-reduce:transition-none"
        >
          {/* 70vh less the search box above it. */}
          <div
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label="Commands"
            className="scrollbar-persistent max-h-[calc(70vh-2.5rem)] overflow-y-auto p-1"
          >
            {rows.length === 0 && <p className="px-2 py-2 text-[13px] text-ink-faint">No commands.</p>}
            {rows.map(({ command, match }, index) => {
              const [keys] = alternatives(command.command.keys)
              const danger = command.command.danger
              const active = index === safeIndex
              // A line where one group gives way to the next, not a heading:
              // the icons and names say well enough what each is.
              const apart = !query.trim() && index > 0 && rows[index - 1].command.group !== command.group
              return (
                <div key={command.command.id}>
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
                      danger ? 'text-danger' : active ? 'text-ink' : 'text-ink-muted',
                    ].join(' ')}
                  >
                    {command.icon && (
                      <span className={`flex size-4 shrink-0 items-center justify-center ${danger ? '' : active ? 'text-ink' : 'text-ink-faint'}`}>
                        {command.icon}
                      </span>
                    )}
                    <span className="min-w-0 flex-1 truncate">
                      {match ? <HighlightMatch text={command.label} indices={match.indices} /> : command.label}
                    </span>
                    {/* One key for the whole sequence, "G S", rather than one
                        for each of its keys. */}
                    {keys && (shortcutsOn || kindOf(keys) === 'chord') && <KeyHint>{keyCaps(keys)}</KeyHint>}
                  </div>
                </div>
              )
            })}
          </div>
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
    { command: COMMANDS.lightTheme, run: () => setTheme('light'), enabled: theme !== 'light' },
    { command: COMMANDS.darkTheme, run: () => setTheme('dark'), enabled: theme !== 'dark' },
    { command: COMMANDS.systemTheme, run: () => setTheme('system'), enabled: theme !== 'system' },
    {
      command: COMMANDS.shortcutsOff,
      run: () => updatePreferences.mutate({ keyboard_shortcuts: 'off' }),
      enabled: shortcutsOn,
    },
    {
      command: COMMANDS.shortcutsOn,
      run: () => updatePreferences.mutate({ keyboard_shortcuts: 'on' }),
      enabled: !shortcutsOn,
    },
  ])
}
