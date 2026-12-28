import type { MouseEvent } from 'react'

import { versionPage } from '../lib/versionPage'

/**
 * A version of Gamelog as the link to its page on GitHub (see versionPage),
 * or as plain text when it has none.
 *
 * The text is cut short in a span of its own: on the link, `truncate` would
 * also cut off the touch area that `className` stretches around it.
 */
export function VersionLink({ version, className }: { version: string; className: string }) {
  const page = versionPage(version)
  const text = <span className="block truncate">{version}</span>
  if (!page) return text

  return (
    <a
      href={page.href}
      target="_blank"
      rel="noopener noreferrer"
      data-tooltip={page.tooltip}
      aria-label={page.name}
      onClick={letGo}
      onAuxClick={letGo}
      className={`relative block rounded-control before:absolute ${className}`}
    >
      {text}
    </a>
  )
}

/** A click's focus would keep the sidebar's rail open on the way back from
 * the new tab, as with the sidebar's other links (see useSectionLink). */
function letGo(event: MouseEvent<HTMLAnchorElement>) {
  event.currentTarget.blur()
}
