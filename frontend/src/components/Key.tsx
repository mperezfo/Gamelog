import type { ReactNode } from 'react'

/** A key of the keyboard in running text, drawn as the tooltips draw one. */
export function Key({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-control border border-line-strong px-1 align-[1px] font-sans text-[11px] leading-none text-ink">
      {children}
    </kbd>
  )
}
