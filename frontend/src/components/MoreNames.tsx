/** How many more names there are than the ones shown, "+2", with them in the
 * tooltip. Nothing for none. */
export function MoreNames({ items, className = '' }: { items: { name: string }[]; className?: string }) {
  if (items.length === 0) return null
  const names = items.map(({ name }) => name).join(', ')
  return (
    <span data-tooltip={names} data-tooltip-hold="" className={`shrink-0 text-xs text-ink-faint ${className}`}>
      <span aria-hidden="true">+{items.length}</span>
      <span className="sr-only">, {names}</span>
    </span>
  )
}
