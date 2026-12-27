import type { ReactNode } from 'react'

import { Logo } from './Logo'

interface MessageScreenProps {
  title: string
  text: ReactNode
  /** The buttons under the text: what to do about it. */
  actions: ReactNode
  /** Sizes it to the whole screen, for when there is no app left around it;
   * otherwise it fills the space of the page it stands in for. */
  fill?: boolean
  /** For one that comes up by itself, which a screen reader then says. */
  role?: 'alert'
  /** Below the buttons. */
  children?: ReactNode
}

/** What shows in place of a page there is no way to show: one that failed
 * (see CrashScreen), or that does not exist (see NotFound). */
export function MessageScreen({ title, text, actions, fill = false, role, children }: MessageScreenProps) {
  return (
    <div
      role={role}
      className={[
        'flex items-start justify-center px-8 pt-[18dvh] pb-16 sm:items-center sm:px-4 sm:pt-16 sm:pb-24',
        fill ? 'pad-top-safe pad-bottom-safe min-h-dvh' : 'min-h-full flex-1',
      ].join(' ')}
    >
      <div className="w-full max-w-[360px]">
        <Logo className="size-6 text-ink-faint" />
        <h1 className="mt-5 text-[15px] font-semibold tracking-tight text-ink">{title}</h1>
        <p className="mt-1 text-[13px] leading-relaxed break-words text-ink-muted">{text}</p>
        <div className="mt-6 flex flex-wrap gap-2">{actions}</div>
        {children}
      </div>
    </div>
  )
}
