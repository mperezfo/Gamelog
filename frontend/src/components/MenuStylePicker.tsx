import {
  setMouseMenuStyle,
  setTouchMenuStyle,
  useMouseMenuStyle,
  useTouchMenuStyle,
  type MouseMenuStyle,
  type TouchMenuStyle,
} from '../lib/menuStyle'

// PROTOTYPE: picks how a context menu looks, to compare the options on a
// phone and on a desktop. Goes away once one is chosen.

const TOUCH: { value: TouchMenuStyle; label: string }[] = [
  { value: 'element', label: 'Element' },
  { value: 'finger', label: 'Finger' },
  { value: 'sheet', label: 'Sheet' },
  { value: 'lift', label: 'Lift' },
]

const MOUSE: { value: MouseMenuStyle; label: string }[] = [
  { value: 'element', label: 'Element' },
  { value: 'pointer', label: 'Pointer' },
]

export function MenuStylePicker() {
  const touch = useTouchMenuStyle()
  const mouse = useMouseMenuStyle()
  return (
    <div className="fixed bottom-[max(env(safe-area-inset-bottom),0.5rem)] left-1/2 z-[60] flex -translate-x-1/2 flex-col gap-1 rounded-control border border-line bg-surface/95 p-1 text-[11px] shadow-popover">
      <Row label="Touch" options={TOUCH} value={touch} onChange={setTouchMenuStyle} />
      <Row label="Mouse" options={MOUSE} value={mouse} onChange={setMouseMenuStyle} />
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
      <span className="w-10 text-ink-faint">{label}</span>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={`rounded-[4px] px-2 py-1 ${option.value === value ? 'bg-accent-soft text-accent-ink' : 'text-ink-muted hover:bg-hover'}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
