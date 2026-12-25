import type { ReactElement, Ref } from 'react'

import { flexRender, type Row, type Table } from '@tanstack/react-table'

import type { ContextMenuTriggerProps } from '../hooks/useContextMenu'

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
  emptyMessage?: string
  /** The body, whose rows the arrow keys move through (see
   * useArrowSelection). */
  bodyRef?: Ref<HTMLTableSectionElement>
}

/**
 * A Notion-style table: thin row dividers, no zebra striping, sort by
 * clicking a header. Sorting happens client-side: a personal game library is
 * a few hundred rows at most, not a dataset that needs the server's help.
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
  emptyMessage = 'Nothing here yet.',
  bodyRef,
}: DataTableProps<T>) {
  const rows = table.getRowModel().rows

  if (rows.length === 0) {
    return <p className="px-1 py-6 text-[13px] text-ink-faint">{emptyMessage}</p>
  }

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
        <tbody ref={bodyRef} data-arrows="rows">
          {rows.map((row) => (
            <DataRow
              key={row.id}
              row={row}
              onRowClick={onRowClick}
              onRowPointerEnter={onRowPointerEnter}
              rowMenu={rowMenu}
            />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function DataRow<T>({
  row,
  onRowClick,
  onRowPointerEnter,
  rowMenu,
}: { row: Row<T> } & Pick<DataTableProps<T>, 'onRowClick' | 'onRowPointerEnter' | 'rowMenu'>) {
  function renderRow(triggerProps?: ContextMenuTriggerProps<HTMLTableRowElement>) {
    return (
      <tr
        {...triggerProps}
        tabIndex={onRowClick ? 0 : undefined}
        onClick={onRowClick ? () => onRowClick(row.original) : undefined}
        // On the row itself, not on a link inside it.
        onKeyDown={(event) => {
          if (event.key === 'Enter' && event.target === event.currentTarget) onRowClick?.(row.original)
        }}
        onPointerEnter={onRowPointerEnter ? () => onRowPointerEnter(row.original) : undefined}
        data-tap-target={onRowClick ? '' : undefined}
        className={['border-b border-line first:scroll-mt-12 last:scroll-mb-3', onRowClick ? 'cursor-pointer hover:bg-hover' : ''].join(' ')}
      >
        {row.getVisibleCells().map((cell) => (
          <td key={cell.id} className="px-3 py-2 text-ink">
            {flexRender(cell.column.columnDef.cell, cell.getContext())}
          </td>
        ))}
      </tr>
    )
  }
  return rowMenu ? rowMenu(row.original, renderRow) : renderRow()
}
