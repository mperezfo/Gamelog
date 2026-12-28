import { useRef, useState, type KeyboardEvent } from 'react'
import type { Column, Table } from '@tanstack/react-table'

import { COMMANDS } from '../commands/catalogue'
import { useCommands } from '../commands/registry'
import { useAfterPaint } from '../hooks/useAfterPaint'
import { usePressToChoose } from '../hooks/usePressToChoose'
import { ChevronUpIcon, SortDirectionIcon, SortIcon, XIcon } from './icons'
import { OptionRow } from './OptionList'
import { Popover } from './Popover'

/** A field's name as its table header gives it. */
function fieldName<T>(column: Column<T, unknown>) {
  const header = column.columnDef.header
  return typeof header === 'string' ? header : column.id
}

/**
 * The order of the Games page: for the grid, which has no headers to
 * click, the same fields and directions as the table's (both read one
 * sort, kept in the address); in the table, only a word that the order is
 * not the default one, and the way back to it.
 *
 * At rest, in the default order, it is a quiet icon like the toolbar's
 * others. Sorted by anything else, it says by what, with a chevron that
 * turns the order around and a × that goes back to the default.
 *
 * The palette offers the same, found by typing "sort": the menu, turning
 * the order around, and the default order when another is on. In the table
 * too, where the control shows only while its menu is open.
 */
export function GridSortControl<T>({
  table,
  defaultSort,
  inTable: tableShown,
}: {
  table: Table<T>
  /** The order it goes back to: the account's default one. */
  defaultSort: { id: string; desc: boolean }
  /** Shows nothing in the default order, for the table, whose headers sort
   * it: there it only says that the order is another one, or holds the menu
   * while the palette has opened it. */
  inTable: boolean
}) {
  const inTable = useAfterPaint(tableShown)
  const [open, setOpen] = useState(false)
  const pillRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const { panelRef: listRef, triggerProps: pressProps } = usePressToChoose({
    open,
    onOpen: () => setOpen(true),
    onClose: () => setOpen(false),
  })

  const columns = table.getAllLeafColumns().filter((column) => column.getCanSort())
  const [sort] = table.getState().sorting
  const active = columns.find((column) => column.id === sort?.id)
  const desc = sort?.desc ?? false
  const sorted = Boolean(active) && !(active?.id === defaultSort.id && desc === defaultSort.desc)

  // Another field starts in its own first direction, as a header click
  // would; the one in use stays as it is (its chevron turns it around).
  function pick(column: Column<T, unknown>) {
    if (column.id !== active?.id) column.toggleSorting(column.getFirstSortDir() === 'desc')
    setOpen(false)
  }

  function handleListKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const rows = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])
    const index = rows.indexOf(document.activeElement as HTMLElement)
    const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: rows.length - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    rows[Math.max(0, Math.min(rows.length - 1, next))]?.focus()
  }

  useCommands([
    { command: COMMANDS.changeSort, run: () => setOpen(true) },
    {
      command: COMMANDS.reverseSort,
      run: () => active?.toggleSorting(!desc),
      enabled: Boolean(active),
      icon: <SortDirectionIcon desc={!desc} className="size-4" />,
    },
    { command: COMMANDS.defaultSort, run: () => table.setSorting([defaultSort]), enabled: sorted },
  ])

  const name = active ? fieldName(active) : ''
  const hidden = inTable && !sorted && !open

  // Only a change of view is animated: in the table, an order picked or
  // dropped shows or hides it at once.
  const [last, setLast] = useState({ inTable, hidden, animated: false })
  if (inTable !== last.inTable || hidden !== last.hidden) {
    setLast({ inTable, hidden, animated: inTable !== last.inTable })
  }

  // The icon and the pill's contents take each other's place, fading in,
  // but not as the page opens.
  const [atFirst, setAtFirst] = useState<boolean | null>(sorted)
  if (atFirst !== null && sorted !== atFirst) setAtFirst(null)
  const appear = atFirst === null ? 'animate-appear' : ''

  return (
    <>
      {/* The cover size button to its right keeps its room in the table, 34px
          with the gap or 40 from `sm` up, which this moves into: the toolbar
          breaks into lines the same way in both views, so nothing else moves.
          With this hidden too, neither takes any room. */}
      <div
        inert={hidden}
        className={[
          last.animated ? 'transition-[opacity,translate] duration-100 ease-out motion-reduce:transition-none' : '',
          hidden ? '-ml-17 opacity-0 sm:-ml-20' : inTable ? 'translate-x-8.5 sm:translate-x-10' : '',
        ].join(' ')}
      >
        <div
          ref={pillRef}
          className={[
            'flex h-8 items-center rounded-control transition-colors duration-75',
            sorted ? 'bg-accent-soft text-accent' : '',
          ].join(' ')}
        >
          <button
            ref={triggerRef}
            type="button"
            {...pressProps}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-label={sorted ? `Sorted by ${name}` : 'Sort'}
            data-tooltip={sorted ? undefined : 'Sort'}
            className={[
              'flex h-8 items-center rounded-control text-[13px] font-medium transition-colors duration-75',
              sorted ? 'pl-2 hover:brightness-110' : 'w-8 justify-center text-ink-faint hover:bg-hover hover:text-ink-muted',
            ].join(' ')}
          >
            {sorted ? <span className={appear}>{name}</span> : <SortIcon className={`size-4 ${appear}`} />}
          </button>
          {sorted && active && (
            <span className={`flex items-center ${appear}`}>
              {/* Turns the order around in place. */}
              <button
                type="button"
                onClick={() => active.toggleSorting(!desc)}
                aria-label={desc ? 'Descending: sort ascending' : 'Ascending: sort descending'}
                data-tooltip={desc ? 'Descending' : 'Ascending'}
                className="ml-0.5 flex size-6 items-center justify-center rounded-full transition-colors duration-75 hover:bg-accent/15"
              >
                <ChevronUpIcon
                  className={`size-3.5 transition-transform duration-200 ease-out motion-reduce:transition-none ${desc ? 'rotate-180' : ''}`}
                />
              </button>
              <button
                type="button"
                onClick={() => table.setSorting([defaultSort])}
                aria-label="Back to the default sort order"
                data-tooltip="Default sort order"
                className="mr-0.5 flex size-6 items-center justify-center rounded-full transition-colors duration-75 hover:bg-accent/15"
              >
                <XIcon className="size-3.5" />
              </button>
            </span>
          )}
        </div>
      </div>

      {!hidden && (
        <Popover
          ref={listRef}
          anchorRef={pillRef}
          triggerRef={triggerRef}
          open={open}
          onClose={() => setOpen(false)}
          placement="bottom-end"
          role="dialog"
          aria-label="Sort"
          onKeyDown={handleListKeyDown}
          className="w-48 p-1"
        >
          <div role="listbox" aria-label="Sort by">
            {columns.map((column) => {
              const current = column.id === active?.id
              // The field in use carries the chevron that turns its order
              // around, as the pill's does, in place of a check.
              if (current) {
                return (
                  <div key={column.id} className="flex items-center">
                    <OptionRow
                      role="option"
                      aria-selected
                      tabIndex={-1}
                      data-autofocus=""
                      label={fieldName(column)}
                      active={false}
                      className="text-ink!"
                      onClick={() => pick(column)}
                    />
                    <button
                      type="button"
                      onClick={() => column.toggleSorting(!desc)}
                      aria-label={desc ? 'Descending: sort ascending' : 'Ascending: sort descending'}
                      data-tooltip={desc ? 'Descending' : 'Ascending'}
                      className="flex size-7 shrink-0 items-center justify-center rounded-control text-accent transition-colors duration-75 hover:bg-hover"
                    >
                      <ChevronUpIcon
                        className={`size-3.5 transition-transform duration-200 ease-out motion-reduce:transition-none ${desc ? 'rotate-180' : ''}`}
                      />
                    </button>
                  </div>
                )
              }
              return (
                <OptionRow
                  key={column.id}
                  role="option"
                  aria-selected={false}
                  tabIndex={-1}
                  label={fieldName(column)}
                  active={false}
                  onClick={() => pick(column)}
                />
              )
            })}
          </div>
        </Popover>
      )}
    </>
  )
}
