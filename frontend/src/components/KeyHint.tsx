/** A key that runs what it sits beside: drawn like the `F` in the search box
 * (see GlobalSearch), quieter than a key in running text (see Key). Several,
 * pressed one after another ("G S"), share one, set apart inside it. */
export function KeyHint({ children, className = '' }: { children: string | string[]; className?: string }) {
  const keys = typeof children === 'string' ? [children] : children
  return (
    <kbd
      aria-hidden="true"
      className={`flex h-[17px] min-w-[17px] shrink-0 items-center justify-center gap-[5px] rounded-control border border-line px-1 font-sans text-[10.5px] leading-none font-normal text-ink-faint uppercase shadow-[0_1px_0_var(--color-line)] ${className}`}
    >
      {keys.map((key, index) => (
        <span key={index}>{key}</span>
      ))}
    </kbd>
  )
}
