import type { RefObject } from 'react'
import { useLocation } from 'react-router-dom'

import { useSectionLink } from '../hooks/useSectionLink'
import { LIBRARY_SECTIONS } from '../lib/sections'
import { Popover } from './Popover'
import { SheetRow } from './SheetRow'

/** The library's sections on a phone, opened from the title of the one shown.
 * It belongs to the shell rather than to the page, so that it goes on its way
 * out over the section picked. */
export function SectionSheet({ anchorRef, open, onClose }: { anchorRef: RefObject<HTMLElement | null>; open: boolean; onClose: () => void }) {
  const { pathname } = useLocation()
  const { linkHandlers } = useSectionLink()
  return (
    <Popover anchorRef={anchorRef} open={open} onClose={onClose} aria-label="Library" className="p-1 pb-2">
      {LIBRARY_SECTIONS.map(({ to, command: { label } }) => (
        <SheetRow key={to} to={to} icon={to} label={label} current={to === pathname} {...linkHandlers(to, onClose)} />
      ))}
    </Popover>
  )
}
