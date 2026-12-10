import {
  setHoldHint,
  setSheetDrag,
  useHoldHint,
  useSheetDrag,
  type HoldHint,
  type SheetDrag,
} from '../lib/protoMenu'

// PROTOTYPE: picks how a held element hints at its menu and where a sheet
// drags from. Goes away once one of each is chosen.

const HINTS: { value: HoldHint; label: string }[] = [
  { value: 'shrink', label: 'Shrink' },
  { value: 'lift', label: 'Lift' },
  { value: 'dim', label: 'Dim' },
  { value: 'glow', label: 'Glow' },
  { value: 'none', label: 'None' },
]

const DRAGS: { value: SheetDrag; label: string }[] = [
  { value: 'header', label: 'Handle + header' },
  { value: 'anywhere', label: 'Anywhere' },
]

export function ProtoMenuPicker() {
  const hint = useHoldHint()
  const drag = useSheetDrag()
  return (
    <div className="fixed bottom-[max(env(safe-area-inset-bottom),0.5rem)] left-1/2 z-[60] flex -translate-x-1/2 flex-col gap-1 rounded-control border border-line bg-surface/95 p-1 text-[11px] shadow-popover">
      <Row label="Hold" options={HINTS} value={hint} onChange={setHoldHint} />
      <Row label="Drag" options={DRAGS} value={drag} onChange={setSheetDrag} />
    </div>
  )
}

function Row<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div className="flex items-center gap-1">
      <span className="w-8 shrink-0 text-ink-faint">{label}</span>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={`rounded-[4px] px-1.5 py-1 whitespace-nowrap ${option.value === value ? 'bg-accent-soft text-accent-ink' : 'text-ink-muted hover:bg-hover'}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
