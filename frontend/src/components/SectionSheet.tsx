import type { RefObject } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { useSectionLink } from '../hooks/useSectionLink'
import { LIBRARY_SECTIONS } from '../lib/sections'
import { NavIcon } from './NavIcon'
import { Popover } from './Popover'

/** The library's sections on a phone, opened from the title of the one shown.
 * It belongs to the shell rather than to the page, so that it goes on its way
 * out over the section picked. */
export function SectionSheet({ anchorRef, open, onClose }: { anchorRef: RefObject<HTMLElement | null>; open: boolean; onClose: () => void }) {
  const { pathname } = useLocation()
  const { linkHandlers } = useSectionLink()
  return (
    <Popover anchorRef={anchorRef} open={open} onClose={onClose} aria-label="Library" className="p-1 pb-2">
      {LIBRARY_SECTIONS.map(({ to, command: { label } }) => {
        const current = to === pathname
        return (
          <Link
            key={to}
            to={to}
            {...linkHandlers(to, onClose)}
            aria-current={current ? 'page' : undefined}
            className={`flex h-12 items-center gap-3 rounded-control px-3 text-base ${current ? 'font-medium text-ink' : 'text-ink-muted'}`}
          >
            <span className="flex w-9 shrink-0 justify-center">
              <NavIcon to={to} filled={current} className={to === '/games' ? 'size-[27px]' : 'size-6'} />
            </span>
            {label}
          </Link>
        )
      })}
    </Popover>
  )
}
