import { setRevealStyle, useRevealStyle, type RevealStyle } from '../lib/protoReveal'

// PROTOTYPE: picks how a lookup row's actions come out on a phone. Goes
// away once one is chosen.

const OPTIONS: RevealStyle[] = ['wipe', 'fade', 'slide', 'pop']

export function ProtoRevealPicker() {
  const style = useRevealStyle()
  return (
    <div className="fixed bottom-[max(env(safe-area-inset-bottom),0.5rem)] left-1/2 z-[60] flex -translate-x-1/2 items-center gap-1 rounded-control border border-line bg-surface/95 p-1 text-[11px] shadow-popover">
      {OPTIONS.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => setRevealStyle(option)}
          className={`rounded-[4px] px-2 py-1 capitalize ${option === style ? 'bg-accent-soft text-accent-ink' : 'text-ink-muted hover:bg-hover'}`}
        >
          {option}
        </button>
      ))}
    </div>
  )
}
