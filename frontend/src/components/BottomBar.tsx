import { use, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { CommandsContext, commandFor } from '../commands/registry'
import { useGameModal } from '../hooks/useGameModal'
import { useSectionLink } from '../hooks/useSectionLink'
import { LIBRARY_SECTIONS } from '../lib/sections'
import { useOffline } from '../queries/useOffline'
import type { User } from '../types/auth'
import { KIND_NOUN, type LookupKind } from '../types/lookup'
import { Avatar } from './Avatar'
import { PlusIcon } from './icons'
import { NavIcon } from './NavIcon'

const ITEM = 'flex h-full min-w-0 flex-1 items-center justify-center transition-colors duration-100'

/** The sections of a phone along the bottom, in reach of a thumb, with what
 * creates something in the middle: a game, or on the page of a list, an
 * entry of it. The sections of the library are one, whose title opens the
 * rest (see SectionSheet). */
export function BottomBar({ user }: { user: User }) {
  const { pathname } = useLocation()
  const modal = useGameModal()
  const offline = useOffline()
  const commands = use(CommandsContext)
  const kind = pathname.slice(1)
  const isList = kind in KIND_NOUN
  const inLibrary = pathname.startsWith('/games') || LIBRARY_SECTIONS.some(({ to }) => to === pathname)
  const inAccount = pathname.startsWith('/account') || pathname === '/guide'

  function create() {
    // The page's own form, which N opens too.
    if (isList && commands) commandFor(commands, 'N')?.run()
    else modal.openNew()
  }

  return (
    <nav aria-label="Main" className="pad-bottom-safe shrink-0 border-t border-line">
      <div className="mx-auto flex h-13 max-w-md items-center px-2">
        <Item to="/" label="Dashboard" current={pathname === '/'}>
          <NavIcon to="/" filled={pathname === '/'} className="size-[26px]" />
        </Item>
        {/* The gamepad is wider than tall, and looks smaller than the others
            at their size. */}
        <Item to="/games" label="Library" current={inLibrary}>
          <NavIcon to="/games" filled={inLibrary} className="size-[30px]" />
        </Item>
        <button
          type="button"
          onClick={create}
          disabled={offline}
          aria-label={`New ${isList ? KIND_NOUN[kind as LookupKind] : 'game'}`}
          data-tap-icon=""
          className={`${ITEM} text-ink disabled:opacity-45`}
        >
          <span className="flex size-10 items-center justify-center rounded-full bg-sunken">
            <PlusIcon className="size-5.5" />
          </span>
        </button>
        <Item to="/stats" label="Stats" current={pathname === '/stats'}>
          <NavIcon to="/stats" filled={pathname === '/stats'} className="size-[26px]" />
        </Item>
        <Item to="/account" label="Account" current={inAccount}>
          <span className={`rounded-full ${inAccount ? 'outline-2 outline-offset-2 outline-ink' : ''}`}>
            <Avatar avatarUrl={user.avatar_url} className="size-[26px]" />
          </span>
        </Item>
      </div>
    </nav>
  )
}

function Item({ to, label, current, children }: { to: string; label: string; current: boolean; children: ReactNode }) {
  const { linkHandlers } = useSectionLink()
  return (
    <Link
      to={to}
      {...linkHandlers(to)}
      aria-label={label}
      aria-current={current ? 'page' : undefined}
      data-tap-icon=""
      className={`${ITEM} ${current ? 'text-ink' : 'text-ink-muted'}`}
    >
      {children}
    </Link>
  )
}
