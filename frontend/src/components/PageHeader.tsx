import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate } from 'react-router-dom'

import { COMMANDS } from '../commands/catalogue'
import { useSectionLink } from '../hooks/useSectionLink'
import { useTopBar } from '../hooks/useTopBar'
import { LIBRARY_SECTIONS } from '../lib/sections'
import { ChevronDownIcon, ChevronLeftIcon, SearchIcon } from './icons'

interface PageHeaderProps {
  title: ReactNode
  /** Where the arrow of a page under another goes on a phone, when there is
   * nothing to go back to. */
  back?: string
  className?: string
  /** What goes at the other end from the title. */
  children?: ReactNode
}

/** A page's title and its few controls: over the page, or in the bar at the
 * top on a phone. */
export function PageHeader({ className = '', ...props }: PageHeaderProps) {
  if (useTopBar()) return <PhoneHeader {...props} />
  return (
    <div className={`flex items-center justify-between gap-2 ${className}`}>
      <h1 className="text-lg font-semibold tracking-tight text-ink">{props.title}</h1>
      {props.children}
    </div>
  )
}

/** The same for a page that only has a title on a phone. */
export function PhoneHeader({ title, back, children }: Omit<PageHeaderProps, 'className'>) {
  const bar = useTopBar()
  const { pathname } = useLocation()
  if (!bar?.slot) return null

  const heading = <h1 className="truncate text-lg font-semibold tracking-tight text-ink">{title}</h1>
  return createPortal(
    <>
      {back && <BackArrow to={back} />}
      <div className="flex min-w-0 flex-1">
        {LIBRARY_SECTIONS.some(({ to }) => to === pathname) ? (
          <button
            type="button"
            onClick={bar.openSections}
            aria-haspopup="dialog"
            aria-expanded={bar.sectionsOpen}
            className="-ml-2 flex h-10 min-w-0 items-center gap-1 rounded-control px-2"
          >
            {heading}
            <ChevronDownIcon
              className={`mt-0.5 size-4 shrink-0 text-ink-faint transition-transform duration-150 motion-reduce:transition-none ${bar.sectionsOpen ? 'rotate-180' : ''}`}
            />
          </button>
        ) : (
          heading
        )}
      </div>
      {children}
      <button type="button" onClick={bar.openSearch} aria-label={COMMANDS.search.label} className={`${BAR_BUTTON} -mr-2.5`}>
        <SearchIcon className="size-[21px]" />
      </button>
    </>,
    bar.slot,
  )
}

const BAR_BUTTON = 'flex size-10 shrink-0 items-center justify-center rounded-full text-ink'

/** Back to the page this one was opened from. */
function BackArrow({ to }: { to: string }) {
  const navigate = useNavigate()
  // The first page of all, such as a link's in a new tab.
  const isFirst = useLocation().key === 'default'
  const { guardLeave } = useSectionLink()
  return (
    <Link
      to={to}
      aria-label="Back"
      onClick={(event) => {
        if (isFirst) {
          guardLeave(event, to)
          return
        }
        event.preventDefault()
        // Which asks by itself before leaving changes behind.
        navigate(-1)
      }}
      className={`${BAR_BUTTON} -ml-2.5`}
    >
      <ChevronLeftIcon className="size-5" />
    </Link>
  )
}
