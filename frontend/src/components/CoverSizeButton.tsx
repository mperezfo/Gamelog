import { COMMANDS } from '../commands/catalogue'
import { useCommands } from '../commands/registry'
import { COVER_SIZES, stepCoverSize, type CoverSize } from '../hooks/useGridCoverSize'
import { GridIcon, GridLargeIcon, GridSmallIcon } from './icons'

const ICONS: Record<CoverSize, typeof GridIcon> = { small: GridSmallIcon, medium: GridIcon, large: GridLargeIcon }

const LABELS: Record<CoverSize, string> = { small: 'Small covers', medium: 'Medium covers', large: 'Large covers' }

/**
 * How large the covers of the Games page's grid are, shown by its icon (the
 * more squares, the smaller they are). A click goes to the next size, and
 * from the largest back to the smallest. The palette goes one step either
 * way instead, while there is a step to go.
 */
export function CoverSizeButton({ size, onChange }: { size: CoverSize; onChange: (size: CoverSize) => void }) {
  const next = COVER_SIZES[(COVER_SIZES.indexOf(size) + 1) % COVER_SIZES.length]
  const Icon = ICONS[size]
  const bigger = stepCoverSize(size, 1)
  const smaller = stepCoverSize(size, -1)
  useCommands([
    { command: COMMANDS.biggerCovers, run: () => onChange(bigger), enabled: bigger !== size },
    { command: COMMANDS.smallerCovers, run: () => onChange(smaller), enabled: smaller !== size },
  ])

  return (
    <button
      type="button"
      onClick={() => onChange(next)}
      aria-label={`${LABELS[size]}: switch to ${LABELS[next].toLowerCase()}`}
      data-tooltip={LABELS[size]}
      className="flex size-8 items-center justify-center rounded-control text-ink-faint transition-colors duration-75 hover:bg-hover hover:text-ink-muted"
    >
      <Icon className="size-4" />
    </button>
  )
}
