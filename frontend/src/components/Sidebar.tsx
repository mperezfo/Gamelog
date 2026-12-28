import { useEffect, useRef, type MouseEvent } from 'react'
import { matchPath, NavLink, useLocation, useNavigate } from 'react-router-dom'

import { useHealth, useOffline } from '../queries/useOffline'
import { useUnsavedChangesContext } from '../hooks/unsavedChanges'
import { useBackCloses } from '../hooks/useHistoryLayer'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { COMMANDS, type StaticCommand } from '../commands/catalogue'
import { alternatives, steps } from '../commands/keys'
import { useCommands, usePendingKeys } from '../commands/registry'
import { useRailExpansion } from '../hooks/useRailExpansion'
import { useSectionLink } from '../hooks/useSectionLink'
import { useLinkMenu } from '../hooks/useLinkMenu'
import { useLogout } from '../queries/useSession'
import type { User } from '../types/auth'
import type { Game } from '../types/game'
import { lookupGamesPath } from '../types/lookup'
import { Avatar } from './Avatar'
import { Button } from './Button'
import { Fade } from './Fade'
import { GlobalSearch } from './GlobalSearch'
import { HomeLink } from './HomeLink'
import { KeyHint } from './KeyHint'
import { Logo } from './Logo'
import { VersionLink } from './VersionLink'
import { SearchIcon, SidebarIcon, SignOutIcon } from './icons'

interface NavItem {
  to: string
  end?: boolean
  /** Its name, its icon, and the key that goes there once `G` waits for
   * one: the catalogue's. */
  command: StaticCommand
}

const MAIN_ITEMS: NavItem[] = [
  { to: '/', end: true, command: COMMANDS.goDashboard },
  { to: '/stats', command: COMMANDS.goStats },
]

const LIBRARY_ITEMS: NavItem[] = [
  { to: '/games', command: COMMANDS.goGames },
  { to: '/genres', command: COMMANDS.goGenres },
  { to: '/developers', command: COMMANDS.goDevelopers },
  { to: '/publishers', command: COMMANDS.goPublishers },
  { to: '/platforms', command: COMMANDS.goPlatforms },
]

/** The account's link, at the foot, drawn with its avatar and name. */
const ACCOUNT_ITEM: NavItem = { to: '/account', command: COMMANDS.goAccount }

/** The key the sections' sequences start with, `G`, which shows the rest
 * beside the links while it waits. */
const SECTIONS_PREFIX = steps(alternatives(COMMANDS.goDashboard.keys)[0])[0]

/** The key that goes to a section once `G` waits: its sequence's last. */
function sectionKey(item: NavItem) {
  return steps(alternatives(item.command.keys)[0]).at(-1)!
}

/** The attribute a link names its section's command with, for the command
 * to find it. */
const SECTION_ATTRIBUTE = 'data-section'

/** Clicks the sidebar's link to a section, as its keys do: going there is
 * the click in every way (asking first when changes would be left behind,
 * back to the top of the page already open). */
function clickSection(item: NavItem) {
  document.querySelector<HTMLElement>(`[${SECTION_ATTRIBUTE}="${CSS.escape(item.command.id)}"]`)?.click()
}

/** A link's key while `G` shows them, at the end of the row. */
function SectionKey({ shown, children }: { shown: boolean; children: string }) {
  return (
    <Fade className="ml-auto">{shown && <KeyHint>{children}</KeyHint>}</Fade>
  )
}

/** Every nav row of the main and library groups shares
 * this exact, unconditional padding: see the component doc comment for
 * why it never changes between collapsed and expanded.
 *
 * A fixed `h-8` rather than vertical padding, deliberately: padding would
 * size the row to its tallest child, and a label's 20px line box is taller
 * than the 16px icon, so every row grew by 4px the moment labels appeared,
 * shoving the whole list down. A fixed height is the same 32px either way,
 * which also keeps a collapsed row's highlight an exact 32×32 square. */
const NAV_ROW_CLASS = 'h-8 w-full items-center gap-2 rounded-control px-2'

interface SidebarProps {
  user: User
  open: boolean
  /** Opens the drawer below `sm`, for the keys `G` shows. */
  onOpen: () => void
  onClose: () => void
  onSelectGame: (game: Game) => void
  /** Whether the sidebar stays fully open (today's behaviour) or collapses
   * to an icon rail that expands on hover/focus: see useSidebarPinned.
   * Only affects `sm` and up: the mobile drawer (`open`, toggled from
   * AppShell's top bar) always shows the full sidebar regardless, since
   * there is nothing beside it for a rail to save room from. */
  pinned: boolean
  onTogglePinned: () => void
  /** Grows by one each time the search box should take focus (see
   * GlobalSearch's `focusRequest`). */
  searchFocusRequest?: number
}

/**
 * The permanent left rail: where every view lives.
 *
 * Fixed and overlaying on a phone (toggled from the top bar in AppShell),
 * static and always visible from `sm` up: a sidebar with nothing to hide
 * behind a hamburger on a screen wide enough for it.
 *
 * From `sm` up it also has two modes: pinned (always the full 16rem) or
 * collapsed to a narrow icon rail that expands back to the full width on
 * hover or keyboard focus, the same pattern most apps with a persistent left
 * nav use.
 *
 * Every row's padding is a *constant* (see NAV_ROW_CLASS), deliberately
 * never conditioned on whether the rail is collapsed. The collapsed rail's
 * own width (`w-14`) is chosen so that padding, alone, centers a plain icon
 * exactly: container padding + row padding + icon width already sums to
 * the rail's width, with nothing left over. That means an icon never has
 * to jump between a "centered" layout and a "left-aligned" one: it never
 * moves at all. The only thing that changes on hover/focus is whether a
 * label is *rendered* next to it, which the row's own `overflow-hidden`
 * (from the `<aside>` down) simply reveals or hides as the width
 * transitions, rather than something jumping or flickering into place
 * (toggling `justify-center` instead would be a discrete change, which
 * cannot be animated and flickers).
 */
export function Sidebar({ user, open, onOpen, onClose, onSelectGame, pinned, onTogglePinned, searchFocusRequest }: SidebarProps) {
  const isDesktop = useMediaQuery('(min-width: 640px)')
  // `G`'s keys beside the links, in a sidebar that opens for them: the
  // rail widens as on hover, and a closed drawer comes out, to go back in
  // if nothing is picked (picking a link closes it anyway).
  const showingKeys = usePendingKeys() === SECTIONS_PREFIX
  const drawerForKeys = useRef(false)
  useEffect(() => {
    if (showingKeys) {
      if (isDesktop || open) return
      drawerForKeys.current = true
      onOpen()
    } else if (drawerForKeys.current) {
      drawerForKeys.current = false
      onClose()
    }
    // Not on `onOpen` and `onClose`, new on every render of the shell.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showingKeys, isDesktop, open])
  // The phone's drawer closes like a sheet: Back closes it rather than
  // leaving the page under it, and so does Escape, from anywhere but a
  // field, where it has a use of its own.
  const drawerOpen = open && !isDesktop
  const drawerHistory = useBackCloses(drawerOpen, onClose)
  // Closes it on the way to a page, or to the game panel. A link to the
  // page already open goes nowhere, and closes it as Back would, leaving
  // no step behind for Back to stop on.
  function closeToGo(stays = false) {
    if (!stays) drawerHistory.forget()
    onClose()
  }
  useEffect(() => {
    if (!drawerOpen) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, [data-popover]')) return
      onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [drawerOpen, onClose])
  const { asideRef, expanded: railExpanded, railHandlers, onMenuOpenChange: handleMenuOpenChange, collapse } =
    useRailExpansion()
  const expanded = pinned || railExpanded || showingKeys
  // Mobile's drawer has nothing beside it to save room from, so it always
  // shows full content regardless of the desktop pin/collapse preference.
  const showFull = !isDesktop || expanded

  const unsaved = useUnsavedChangesContext()
  const navigate = useNavigate()

  // Every section, by the same click as the link, its keys beside it in
  // the palette; the one open now keeps them, back to its top, and no row
  // there, as NavLink tells it. And the guide, which has no link here.
  const { pathname } = useLocation()
  const elsewhere = (to: string, end?: boolean) => !matchPath({ path: to, end: end ?? false }, pathname)
  useCommands([
    ...[...MAIN_ITEMS, ...LIBRARY_ITEMS, ACCOUNT_ITEM].map((item) => ({
      command: item.command,
      run: () => clickSection(item),
      listed: elsewhere(item.to, item.end),
      icon: item === ACCOUNT_ITEM ? <Avatar avatarUrl={user.avatar_url} className="size-4" /> : undefined,
    })),
    {
      command: COMMANDS.guide,
      run: () => unsaved.requestLeave(() => navigate('/guide')),
      enabled: elsewhere('/guide'),
    },
    { command: COMMANDS.collapseSidebar, run: onTogglePinned, enabled: isDesktop && pinned },
    { command: COMMANDS.expandSidebar, run: onTogglePinned, enabled: isDesktop && !pinned },
  ])

  /** Collapsing has to clear the hover and focus the click itself just
   * created, or the rail stays open on its own account: the button keeps
   * focus, and the pointer is still inside the sidebar it was clicked in.
   * The pointer ends up outside the narrow rail anyway (the button sits at
   * the far end of the wide one), so the next move back over it re-expands
   * normally. */
  function handleTogglePinned(event: MouseEvent<HTMLElement>) {
    event.currentTarget.blur()
    collapse()
    onTogglePinned()
  }

  return (
    <>
      {/* Always mounted so that it can fade in and out with the drawer;
          pointer-events-none keeps it from swallowing taps while closed. */}
      <div
        className={[
          'fixed inset-0 z-30 bg-black/30 transition-opacity duration-150 ease-out motion-reduce:transition-none sm:hidden',
          open ? 'opacity-100' : 'pointer-events-none opacity-0',
        ].join(' ')}
        onClick={onClose}
        aria-hidden="true"
      />

      {/*
        Always fixed to the viewport, never a flex sibling of the page
        content: that is what keeps its own height independent of how tall
        the page is, so a long dashboard never drags the sidebar's scroll
        along with it. AppShell offsets the content by its collapsed-or-not
        resting width instead: the wider hover/focus reveal is
        deliberately not reserved, so it overlaps the page like a flyout
        rather than shoving content sideways every time the pointer
        crosses it.
      */}
      <aside
        ref={asideRef}
        {...railHandlers}
        // A closed drawer is only off screen: out of reach of Tab and of a
        // screen reader too.
        inert={!isDesktop && !open}
        className={[
          // An *outset* shadow rather than a real `border-r`, and rather
          // than an inset one: a real border is part of the box model even
          // under border-box sizing (it quietly ate 1px off the content
          // width), while an inset line is painted over the last pixel of
          // the sidebar's own surface, so the surface a centred icon can
          // actually sit in was 55px wide while everything was centred in
          // 56px, leaving every icon a pixel closer to the divider than to
          // the left edge. Painted outside the box, the full 56px is
          // surface and the divider sits on the page's own margin.
          //
          // The shadow is only there while the sidebar is on screen. A
          // closed mobile drawer is parked at -translate-x-full, which ends
          // exactly at x=0, so its outset shadow would be the 1px line left
          // showing on the viewport's left edge.
          'pad-top-safe pad-bottom-safe fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col overflow-hidden bg-chrome sm:shadow-[1px_0_0_0_var(--color-line)]',
          // `translate`, not `transform`: Tailwind v4 implements
          // translate-x-* with the standalone `translate` property, which a
          // `transform` transition does not cover. Listing the wrong one is
          // what made the mobile drawer jump instead of sliding.
          'transition-[translate,width] duration-150 ease-out motion-reduce:transition-none sm:translate-x-0',
          open ? 'translate-x-0 shadow-[1px_0_0_0_var(--color-line)]' : '-translate-x-full',
          pinned ? '' : expanded ? 'sm:w-64' : 'sm:w-14',
        ].join(' ')}
      >
        <div className="flex h-12 shrink-0 items-center gap-2 px-5 text-ink">
          {/* The version tag stays outside, a link of its own. This link's
              4px of padding is taken back by its margin, so the logo sits
              exactly where it did and the focus ring has room around it. It
              never gets narrower than the logo (min-w-6): while the rail
              widens, only the name gives way, and the version tag cannot
              slide over the logo and take the click meant for it. */}
          <HomeLink className="-m-1 min-w-6 p-1" onNavigate={closeToGo}>
            <Logo className="size-4 shrink-0" />
            {showFull && <span className="truncate text-sm font-semibold tracking-tight">Gamelog</span>}
          </HomeLink>
          {showFull && <VersionTag />}
        </div>

        {/* The real search box can never actually shrink down to icon
            size: its own left/right padding (for the icon and the text)
            already adds up to more than the whole collapsed rail, so
            nothing could make it fit there no matter how this is styled.
            It stays mounted and in its normal place regardless (only
            faded to invisible), so the page's "f" shortcut can still
            focus it; the icon shown in its place is purely decorative
            (`pointer-events-none`), so a click anywhere on it passes
            straight through to the real, currently-invisible input
            underneath rather than needing a separate click handler of its
            own to hand focus off. That matters here specifically: hovering
            the rail to reach the icon already starts expanding the
            sidebar, which would have unmounted a real button mid-click
            before its own onClick ever ran. */}
        <div className="relative shrink-0 px-3 pt-2">
          <div className={showFull ? '' : 'opacity-0'}>
            <GlobalSearch
              focusRequest={searchFocusRequest}
              onReveal={onOpen}
              onSelect={(game) => {
                onSelectGame(game)
                closeToGo()
              }}
              // The Games page filtered to it, the address its filter bar
              // builds, asking first like the links below when that leaves
              // changes behind.
              onSelectLookup={(kind, item) => {
                closeToGo()
                unsaved.requestLeave(() => navigate(lookupGamesPath(kind, item)))
              }}
            />
          </div>
          {!showFull && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-ink-faint" aria-hidden="true">
              <SearchIcon className="size-4" />
            </div>
          )}
        </div>

        <nav className="scrollbar-persistent flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-2">
          <NavGroup
            items={MAIN_ITEMS}
            onNavigate={closeToGo}
            showFull={showFull}
            showKeys={showingKeys}
            onMenuOpenChange={handleMenuOpenChange}
          />
          <NavGroup
            label="Library"
            items={LIBRARY_ITEMS}
            onNavigate={closeToGo}
            showFull={showFull}
            showKeys={showingKeys}
            onMenuOpenChange={handleMenuOpenChange}
          />
        </nav>

        <SidebarFooter
          user={user}
          showFull={showFull}
          showKey={showingKeys}
          showToggle={isDesktop}
          pinned={pinned}
          onTogglePinned={handleTogglePinned}
          onNavigate={closeToGo}
          onMenuOpenChange={handleMenuOpenChange}
        />
      </aside>
    </>
  )
}

/** The deployed version, from GET /api/health. Silent while unknown, rather
 * than showing a placeholder that would just be replaced a moment later.
 *
 * The backend reports "dev" when it has no git tag or commit hash to report
 * instead (i.e. running locally under `air`, not a real deployment), so
 * that one value gets a loud red pill instead of the quiet version string,
 * as a standing reminder this isn't prod. */
function VersionTag() {
  const { data } = useHealth()
  if (!data?.version) return null

  if (data.version === 'dev') {
    return (
      <span
        className="ml-auto shrink-0 rounded-full bg-danger/15 px-1.5 py-0.5 text-[11px] font-medium tracking-wide text-danger uppercase"
        data-tooltip="Development environment"
      >
        dev
      </span>
    )
  }

  return (
    <div className="ml-auto min-w-0 text-[11px] text-ink-faint">
      {/* The padding makes room for the focus ring, as on the logo's link.
          The touch area grows to about 44px each way, but not to the left:
          the logo's link is right there while the rail widens. */}
      <VersionLink
        version={data.version}
        className="-m-1 p-1 transition-colors duration-75 before:-inset-y-2.5 before:-right-3 before:left-0 hover:text-ink"
      />
    </div>
  )
}

function NavGroup({
  label,
  items,
  onNavigate,
  showFull,
  showKeys,
  onMenuOpenChange,
}: {
  label?: string
  items: NavItem[]
  /** Closes the drawer on a phone. */
  onNavigate: (stays: boolean) => void
  showFull: boolean
  showKeys: boolean
  onMenuOpenChange: (open: boolean) => void
}) {
  return (
    <div className="flex flex-col gap-0.5">
      {/* The heading's box is always here, at the same height, whether or
          not there is room to read it: it used to appear only once
          expanded, which shoved every row under it down by its own height
          the instant the sidebar was hovered. Collapsed, it holds a
          hairline instead, which is what a section heading amounts to when
          there's no room for its words. */}
      {label && (
        <div className="flex h-5 items-center px-2">
          {showFull ? (
            <span className="truncate text-[11px] font-medium tracking-wide text-ink-faint uppercase">{label}</span>
          ) : (
            <span className="h-px w-full bg-line" aria-hidden="true" />
          )}
        </div>
      )}
      {items.map((item) => (
        <NavRow
          key={item.to}
          item={item}
          showFull={showFull}
          showKey={showKeys}
          onNavigate={onNavigate}
          onMenuOpenChange={onMenuOpenChange}
        />
      ))}
    </div>
  )
}

/** One of the sidebar's links, with a menu of its own to open it in a new
 * tab or copy it (see useLinkMenu). */
function NavRow({
  item,
  showFull,
  showKey,
  onNavigate,
  onMenuOpenChange,
}: {
  item: NavItem
  showFull: boolean
  showKey: boolean
  onNavigate: (stays: boolean) => void
  onMenuOpenChange: (open: boolean) => void
}) {
  const { label, icon: Icon } = item.command
  const linkMenu = useLinkMenu(item.to, label, { onOpenChange: onMenuOpenChange })
  const { linkHandlers } = useSectionLink()
  return (
    <>
      <NavLink
        {...linkMenu.triggerProps}
        to={item.to}
        end={item.end}
        {...{ [SECTION_ATTRIBUTE]: item.command.id }}
        {...linkHandlers(item.to, onNavigate)}
        data-tooltip={showFull ? undefined : label}
        aria-label={showFull ? undefined : label}
        className={({ isActive }) =>
          [
            'flex text-sm fade-after',
            NAV_ROW_CLASS,
            isActive ? 'bg-sunken font-medium text-ink' : 'text-ink-muted hover:bg-hover hover:text-ink',
          ].join(' ')
        }
      >
        <Icon className="size-4 shrink-0" />
        {showFull && <span className="truncate">{label}</span>}
        <SectionKey shown={showKey}>{sectionKey(item)}</SectionKey>
      </NavLink>
      {linkMenu.menu}
    </>
  )
}

function SidebarFooter({
  user,
  showFull,
  showKey,
  showToggle,
  pinned,
  onTogglePinned,
  onNavigate,
  onMenuOpenChange,
}: {
  user: User
  showFull: boolean
  showKey: boolean
  showToggle: boolean
  pinned: boolean
  onTogglePinned: (event: MouseEvent<HTMLElement>) => void
  /** Closes the drawer on a phone, as the other links do. */
  onNavigate: (stays: boolean) => void
  onMenuOpenChange: (open: boolean) => void
}) {
  const signOut = useLogout()
  const { linkHandlers } = useSectionLink()
  const linkMenu = useLinkMenu('/account', user.name, { onOpenChange: onMenuOpenChange })
  // Signing out needs the server to end the session, so it waits for it
  // like any other change.
  const offline = useOffline()
  useCommands([{ command: COMMANDS.signOut, run: () => signOut.mutate(), enabled: !offline }])

  return (
    <div className="shrink-0 border-t border-line px-3 py-3">
      <div className="flex items-center gap-1">
        <NavLink
          {...linkMenu.triggerProps}
          to={ACCOUNT_ITEM.to}
          {...{ [SECTION_ATTRIBUTE]: ACCOUNT_ITEM.command.id }}
          {...linkHandlers(ACCOUNT_ITEM.to, onNavigate)}
          data-tooltip={showFull ? undefined : user.name}
          aria-label={showFull ? undefined : user.name}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-control px-0.5 py-1.5 text-sm text-ink-muted transition-colors duration-75 hover:bg-hover hover:text-ink"
        >
          {({ isActive }) => (
            <>
              {/* The active mark is a ring around just the photo, not a
                  rectangle behind the whole row: a photo is already
                  circular, so a rectangular highlight around it always
                  read as an odd, mismatched shape. */}
              <span className={`flex shrink-0 items-center justify-center rounded-full p-0.5 ${isActive ? 'ring-2 ring-accent/50' : ''}`}>
                <Avatar avatarUrl={user.avatar_url} />
              </span>
              {showFull && (
                <span className={`min-w-0 flex-1 truncate ${isActive ? 'font-medium text-ink' : ''}`}>{user.name}</span>
              )}
              <SectionKey shown={showKey}>{sectionKey(ACCOUNT_ITEM)}</SectionKey>
            </>
          )}
        </NavLink>
        {linkMenu.menu}
        {showFull && showToggle && (
          <Button
            variant="ghost"
            className="px-2!"
            data-tooltip={pinned ? COMMANDS.collapseSidebar.label : COMMANDS.expandSidebar.label}
            aria-label={pinned ? COMMANDS.collapseSidebar.label : COMMANDS.expandSidebar.label}
            onClick={onTogglePinned}
          >
            <SidebarIcon className="size-4" />
          </Button>
        )}
        {showFull && (
          <Button
            variant="ghost"
            className="px-2!"
            data-tooltip="Sign out"
            aria-label="Sign out"
            onClick={() => signOut.mutate()}
            disabled={signOut.isPending || offline}
          >
            <SignOutIcon className="size-4" />
          </Button>
        )}
      </div>
    </div>
  )
}
