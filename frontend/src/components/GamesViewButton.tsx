import { useRef, useState, type ReactNode } from 'react'
import type { Table } from '@tanstack/react-table'

import { COMMANDS } from '../commands/catalogue'
import { useCommand } from '../commands/registry'
import type { CoverSize } from '../hooks/useGridCoverSize'
import type { GamesView } from '../types/auth'
import type { Game } from '../types/game'
import { BarButton } from './BarButton'
import { ChevronUpIcon, DownloadIcon, SlidersIcon } from './icons'
import { Popover } from './Popover'
import { SegmentedControl, type SegmentedOption } from './SegmentedControl'

/** Held upright, a phone has no room for the table. */
const VIEWS: SegmentedOption<GamesView>[] = [
  { value: 'grid', label: 'Grid' },
  { value: 'sections', label: 'Sections' },
]

const SIZES: SegmentedOption<CoverSize>[] = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' },
]

interface GamesViewButtonProps {
  table: Table<Game>
  sort: { id: string; desc: boolean }
  /** The order it goes back to: the account's default one. */
  defaultSort: { id: string; desc: boolean }
  view: GamesView
  onView: (view: GamesView) => void
  coverSize: CoverSize
  onCoverSize: (size: CoverSize) => void
  /** Left out while there are no games to download. */
  onDownload?: () => void
}

/** How the games are shown on a phone, in one sheet: what the toolbar has a
 * control each for on a wider screen. */
export function GamesViewButton({
  table,
  sort,
  defaultSort,
  view,
  onView,
  coverSize,
  onCoverSize,
  onDownload,
}: GamesViewButtonProps) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  useCommand(COMMANDS.changeSort, { run: () => setOpen(true) })
  const sorted = sort.id !== defaultSort.id || sort.desc !== defaultSort.desc

  return (
    <>
      <BarButton
        ref={buttonRef}
        aria-label="View and order"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <SlidersIcon className="size-5.5" />
        {sorted && <span className="absolute top-2 right-1.5 size-1.5 rounded-full bg-accent ring-2 ring-canvas" />}
      </BarButton>
      <Popover anchorRef={buttonRef} open={open} onClose={() => setOpen(false)} aria-label="View and order">
        <div className="flex flex-col gap-5 px-4 pt-1 pb-3">
          <Group label="View">
            <SegmentedControl aria-label="View" options={VIEWS} value={view} onChange={onView} fill />
          </Group>
          <Group label="Covers">
            <SegmentedControl aria-label="Cover size" options={SIZES} value={coverSize} onChange={onCoverSize} fill />
          </Group>
          <Group
            label="Order"
            action={
              sorted && (
                <button
                  type="button"
                  onClick={() => table.setSorting([defaultSort])}
                  className="-my-2 -mr-2 rounded-control p-2 font-medium text-accent"
                >
                  Reset
                </button>
              )
            }
          >
            <div className="flex flex-wrap gap-1.5">
              {table
                .getAllLeafColumns()
                .filter((column) => column.getCanSort())
                .map((column) => {
                  const current = column.id === sort.id
                  return (
                    <button
                      key={column.id}
                      type="button"
                      aria-pressed={current}
                      // Pressed again, it turns the order around.
                      onClick={() =>
                        table.setSorting([{ id: column.id, desc: current ? !sort.desc : column.getFirstSortDir() === 'desc' }])
                      }
                      className={[
                        'flex h-9 items-center gap-0.5 rounded-control px-3 text-[13px]',
                        current ? 'bg-hover pr-2 font-medium text-ink' : 'bg-sunken text-ink-muted',
                      ].join(' ')}
                    >
                      {String(column.columnDef.header)}
                      {current && (
                        <ChevronUpIcon
                          className={`size-4 shrink-0 transition-transform duration-200 ease-out motion-reduce:transition-none ${sort.desc ? 'rotate-180' : ''}`}
                        />
                      )}
                    </button>
                  )
                })}
            </div>
          </Group>
        </div>
        <div className="border-t border-line p-1">
          <button
            type="button"
            disabled={!onDownload}
            onClick={() => {
              onDownload?.()
              setOpen(false)
            }}
            className="flex h-12 w-full items-center gap-3 rounded-control px-3 text-left text-[15px] text-ink-muted disabled:opacity-45"
          >
            <DownloadIcon />
            Download as CSV
          </button>
        </div>
      </Popover>
    </>
  )
}

function Group({ label, action, children }: { label: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-xs font-medium text-ink-faint">
        {label}
        {action}
      </div>
      {children}
    </div>
  )
}
