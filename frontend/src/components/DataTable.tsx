import { memo, useCallback, useEffect, useMemo, useRef, type ReactElement, type RefObject } from 'react'

import { flexRender, type ColumnDef, type Row, type Table } from '@tanstack/react-table'

import type { ContextMenuTriggerProps } from '../hooks/useContextMenu'
import { useNearItems } from '../hooks/useNearItems'

import { ChevronDownIcon, ChevronUpIcon } from './icons'

interface DataTableProps<T> {
  table: Table<T>
  onRowClick?: (row: T) => void
  /** Called as the pointer reaches a row, ahead of a click on it: the place
   * to start loading whatever that click is going to show. */
  onRowPointerEnter?: (row: T) => void
  /** A menu for each row, held on a touch screen or right-clicked: wraps
   * the row, drawn by `renderRow`, in whatever opens the menu, and hands it
   * the props that does it (see GameMenuTrigger). */
  rowMenu?: (
    row: T,
    renderRow: (triggerProps: ContextMenuTriggerProps<HTMLTableRowElement>) => ReactElement,
  ) => ReactElement
  /** What a row says after its first cell, for one far from the screen: it is
   * drawn as that cell and this text alone (see useNearItems). None for a row
   * that may take more than one line, which is always drawn whole, so that
   * its height is right. */
  rowText: (row: T) => string | null
  /** See useOpening. */
  opening: boolean
  /** The body, whose rows the arrow keys move through (see
   * useArrowSelection). */
  bodyRef?: (body: HTMLTableSectionElement | null) => void
}

/** A row of one line, in pixels. */
const ROW_HEIGHT = 53

/**
 * A Notion-style table: thin row dividers, no zebra striping, sort by
 * clicking a header. Sorting happens client-side: a personal game library is
 * not a dataset that needs the server's help. Only the rows near the screen
 * are drawn whole.
 *
 * The table instance itself (data, columns, sorting state) lives with the
 * caller rather than in here: GamesPage shares that same sorted order with
 * its grid view, so switching between the two keeps whatever the user
 * sorted by instead of resetting it.
 *
 * Horizontal scroll rather than a stacked-card layout on narrow screens: with
 * this many columns a card view would need its own design per entity, and a
 * scrollable table stays usable with a thumb.
 */
export function DataTable<T>({
  table,
  onRowClick,
  onRowPointerEnter,
  rowMenu,
  rowText,
  opening,
  bodyRef,
}: DataTableProps<T>) {
  const rows = table.getRowModel().rows
  const count = opening ? Math.ceil(window.innerHeight / ROW_HEIGHT) : Infinity
  const ownRef = useRef<HTMLTableSectionElement>(null)
  const isNear = useNearItems(ownRef, rows, count)
  const texts = useMemo(() => rows.map((row) => rowText(row.original)), [rows, rowText])
  const setBody = useCallback(
    (body: HTMLTableSectionElement | null) => {
      ownRef.current = body
      bodyRef?.(body)
    },
    [bodyRef],
  )

  // What the rows call, always the latest, without drawing them again.
  const handlers = useRef<RowHandlers<T>>({ onRowClick, onRowPointerEnter })
  useEffect(() => {
    handlers.current = { onRowClick, onRowPointerEnter }
  })

  const totalWidth = table.getAllLeafColumns().reduce((sum, column) => sum + column.getSize(), 0)

  return (
    // Room under the last row, which this would cut off otherwise, for the
    // selection's ring to bump into (see bumpRing).
    <div className="-mb-2 overflow-x-auto pb-2">
      <table className="w-full border-collapse text-sm" style={{ tableLayout: 'fixed', minWidth: totalWidth }}>
        <colgroup>
          {table.getAllLeafColumns().map((column) => (
            <col key={column.id} style={{ width: column.getSize() }} />
          ))}
        </colgroup>
        <thead>
          {table.getHeaderGroups().map((headerGroup) => (
            <tr key={headerGroup.id}>
              {headerGroup.headers.map((header) => {
                const sortable = header.column.getCanSort()
                const direction = header.column.getIsSorted()

                return (
                  <th
                    key={header.id}
                    aria-sort={direction === 'asc' ? 'ascending' : direction === 'desc' ? 'descending' : undefined}
                    className="overflow-hidden border-b border-line-strong px-3 py-2 text-left text-xs font-medium text-ellipsis whitespace-nowrap text-ink-faint select-none"
                  >
                    {header.isPlaceholder ? null : (
                      <button
                        type="button"
                        disabled={!sortable}
                        onClick={header.column.getToggleSortingHandler()}
                        className="inline-flex items-center gap-1 disabled:cursor-default"
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        {sortable &&
                          (direction === 'asc' ? (
                            <ChevronUpIcon className="size-3" />
                          ) : direction === 'desc' ? (
                            <ChevronDownIcon className="size-3" />
                          ) : null)}
                      </button>
                    )}
                  </th>
                )
              })}
            </tr>
          ))}
        </thead>
        <tbody ref={setBody} data-arrows="rows">
          {rows.slice(0, count).map((row, index) => (
            <DataRow
              key={row.id}
              row={row}
              columns={table.options.columns}
              handlers={handlers}
              clickable={onRowClick !== undefined}
              rowMenu={rowMenu}
              farText={isNear(index) ? null : texts[index]}
            />
          ))}
        </tbody>
      </table>
    </div>
  )
}

type RowHandlers<T> = Pick<DataTableProps<T>, 'onRowClick' | 'onRowPointerEnter'>

interface DataRowProps<T> {
  row: Row<T>
  /** The table's, which are what draws the row. */
  columns: ColumnDef<T, unknown>[]
  handlers: RefObject<RowHandlers<T>>
  clickable: boolean
  rowMenu: DataTableProps<T>['rowMenu']
  /** The text that takes the place of all its cells but the first, for a row
   * far from the screen. */
  farText: string | null
}

/** Drawn again only for another record or other columns: sorting or filtering
 * a few hundred rows then only moves them, though the table makes new Row
 * objects each time. */
const DataRow = memo(PlainDataRow, (before, after) =>
  before.row.original === after.row.original &&
  before.columns === after.columns &&
  before.rowMenu === after.rowMenu &&
  before.clickable === after.clickable &&
  before.farText === after.farText,
) as typeof PlainDataRow

function PlainDataRow<T>({ row, handlers, clickable, rowMenu, farText }: DataRowProps<T>) {
  const near = farText === null
  const cells = row.getVisibleCells()
  function renderRow(triggerProps?: ContextMenuTriggerProps<HTMLTableRowElement>) {
    return (
      <tr
        {...triggerProps}
        tabIndex={clickable ? 0 : undefined}
        onClick={() => handlers.current.onRowClick?.(row.original)}
        // On the row itself, not on a link inside it.
        onKeyDown={(event) => {
          if (event.key === 'Enter' && event.target === event.currentTarget) handlers.current.onRowClick?.(row.original)
        }}
        onPointerEnter={() => handlers.current.onRowPointerEnter?.(row.original)}
        data-tap-target={clickable ? '' : undefined}
        className={['border-b border-line last:scroll-mb-3', clickable ? 'cursor-pointer hover:bg-hover' : ''].join(' ')}
      >
        {(near ? cells : cells.slice(0, 1)).map((cell) => (
          <td key={cell.id} className="px-3 py-2 text-ink">
            {flexRender(cell.column.columnDef.cell, { ...cell.getContext(), near })}
          </td>
        ))}
        {!near && (
          <td colSpan={cells.length - 1} className="truncate px-3 py-2 text-ink">
            {farText}
          </td>
        )}
      </tr>
    )
  }
  return rowMenu ? rowMenu(row.original, renderRow) : renderRow()
}
