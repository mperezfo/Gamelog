import { useEffect, useId, useState } from 'react'

import { copyText } from '../lib/clipboard'
import { Button } from './Button'
import { CheckIcon, CopyIcon } from './icons'
import { Logo } from './Logo'

/** What an error says about itself: its name and message, then where it
 * came from. Something thrown that is not an Error is shown as it is. */
function describe(error: unknown) {
  if (error instanceof Error) {
    const head = `${error.name}: ${error.message}`
    const stack = error.stack ?? ''
    // Firefox's stack leaves out the first line Chrome's starts with.
    return stack.startsWith(head) ? stack : `${head}\n${stack}`.trim()
  }
  if (typeof error === 'string') return error
  try {
    return JSON.stringify(error, null, 2)
  } catch {
    return String(error)
  }
}

/**
 * What shows in place of a page, or of the whole app, when something in it
 * fails while being drawn (see ErrorBoundary and App's router). A reload
 * almost always gets past it, so that comes first; what failed is folded
 * away under Details, to be copied into a bug report.
 *
 * `fill` sizes it to the whole screen, for when there is no app left around
 * it; otherwise it fills the space of the page it stands in for.
 */
export function CrashScreen({ error, fill = false }: { error: unknown; fill?: boolean }) {
  const details = describe(error)
  const [copied, setCopied] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const detailsId = useId()
  const home = window.location.pathname === '/' && window.location.search === ''

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])

  return (
    <div
      role="alert"
      className={[
        'flex items-start justify-center px-8 pt-[18dvh] pb-16 sm:items-center sm:px-4 sm:pt-16 sm:pb-24',
        fill ? 'pad-top-safe pad-bottom-safe min-h-dvh' : 'min-h-full flex-1',
      ].join(' ')}
    >
      <div className="w-full max-w-[360px]">
        <Logo className="size-6 text-ink-faint" />
        <h1 className="mt-5 text-[15px] font-semibold tracking-tight text-ink">Something went wrong</h1>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">
          Gamelog ran into an error while showing this page. Reloading the page usually fixes it.
        </p>

        <div className="mt-6 flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => window.location.reload()}>
            Reload
          </Button>
          {/* A full load rather than the router's, which may be what broke. */}
          {!home && <Button onClick={() => window.location.assign('/')}>Go to the dashboard</Button>}
        </div>

        {/* Laid over what is below rather than pushing it, so that opening
            it does not move the rest, centred as it is. */}
        <div className="relative mt-8">
          <button
            type="button"
            aria-expanded={detailsOpen}
            aria-controls={detailsId}
            onClick={() => setDetailsOpen((open) => !open)}
            className="flex items-center text-xs text-ink-faint transition-colors duration-75 select-none hover:text-ink-muted"
          >
            <span
              aria-hidden="true"
              className={`mr-1 inline-block transition-transform duration-100 ${detailsOpen ? 'rotate-90' : ''}`}
            >
              ›
            </span>
            Details
          </button>
          <div
            id={detailsId}
            className={[
              'absolute inset-x-0 top-full mt-2 transition-[opacity,visibility] duration-200 ease-out motion-reduce:transition-none',
              detailsOpen ? 'visible opacity-100' : 'invisible opacity-0',
            ].join(' ')}
          >
            <pre className="max-h-56 overflow-auto rounded-control bg-sunken p-3 pr-10 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-ink-muted select-text">
              {details}
            </pre>
            <button
              type="button"
              onClick={() => void copyText(details).then(() => setCopied(true))}
              data-tooltip={copied ? 'Copied' : 'Copy'}
              aria-label="Copy the details"
              className="absolute top-1.5 right-1.5 flex size-7 items-center justify-center rounded-control text-ink-faint transition-colors duration-75 hover:bg-hover hover:text-ink"
            >
              {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
