import { useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate } from 'react-router-dom'

import { COMMANDS } from '../commands/catalogue'
import type { PageSearch } from '../hooks/usePageSearch'
import { useSectionLink } from '../hooks/useSectionLink'
import { useTopBar } from '../hooks/useTopBar'
import { LIBRARY_SECTIONS } from '../lib/sections'
import { BarButton } from './BarButton'
import { BarSearchField } from './BarSearchField'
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

interface PhoneHeaderProps extends Omit<PageHeaderProps, 'className'> {
  /** The page's own search, which the magnifier opens instead of the search
   * over everything. */
  search?: PageSearch
  /** Beside the text of that search, while there is any. */
  searchExtra?: ReactNode
}

/** The same for a page whose header is another one on a phone. */
export function PhoneHeader({ title, back, search, searchExtra, children }: PhoneHeaderProps) {
  const bar = useTopBar()
  if (!bar?.slot) return null
  return createPortal(
    <>
      {search?.active ? (
        <SearchField search={search} extra={searchExtra} />
      ) : (
        <Title back={back}>{title}</Title>
      )}
      <div className="-mr-2.5 flex shrink-0 items-center">
        {children}
        {!search?.active && (
          <BarButton onClick={search?.open ?? bar.openSearch} aria-label={search?.label ?? COMMANDS.search.label}>
            <SearchIcon className="size-[21px]" />
          </BarButton>
        )}
      </div>
    </>,
    bar.slot,
  )
}

function Title({ back, children }: { back?: string; children: ReactNode }) {
  const bar = useTopBar()
  const { pathname } = useLocation()
  const heading = <h1 className="truncate text-lg font-semibold tracking-tight text-ink">{children}</h1>
  return (
    <>
      {back && <BackArrow to={back} />}
      <div className="flex min-w-0 flex-1">
        {LIBRARY_SECTIONS.some(({ to }) => to === pathname) ? (
          <button
            type="button"
            onClick={bar?.openSections}
            aria-haspopup="dialog"
            aria-expanded={bar?.sectionsOpen}
            className="-ml-2 flex h-10 min-w-0 items-center gap-1 rounded-control px-2"
          >
            {heading}
            <ChevronDownIcon
              className={`mt-0.5 size-4 shrink-0 text-ink-faint transition-transform duration-150 motion-reduce:transition-none ${bar?.sectionsOpen ? 'rotate-180' : ''}`}
            />
          </button>
        ) : (
          heading
        )}
      </div>
    </>
  )
}

/** A page's search, in the place of its title. */
function SearchField({ search, extra }: { search: PageSearch; extra?: ReactNode }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const { label, text, setText, opened, open, close } = search
  return (
    <div className="-ml-2.5 flex h-10 min-w-0 flex-1 animate-appear items-center">
      <BarSearchField
        ref={inputRef}
        label={label}
        value={text}
        onChange={setText}
        onBack={close}
        extra={extra}
        autoFocus={opened}
        // With a text that came in the address, it is opened by this.
        onFocus={open}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          // The page has narrowed already: only the keyboard is in the way.
          if (event.key === 'Enter') event.currentTarget.blur()
          if (event.key === 'Escape') close()
        }}
      />
    </div>
  )
}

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
      className="-ml-2.5 flex size-10 shrink-0 items-center justify-center rounded-full text-ink"
    >
      <ChevronLeftIcon className="size-5" />
    </Link>
  )
}
