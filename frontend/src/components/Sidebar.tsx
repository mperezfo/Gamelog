import { useCallback, useEffect, useRef, useState, type FocusEvent, type MouseEvent, type ReactElement } from 'react'
import { matchPath, NavLink, useLocation, useNavigate } from 'react-router-dom'

import { errorMessage } from '../api/client'
import { useHealth } from '../hooks/useHealth'
import { useUnsavedChangesContext } from '../hooks/unsavedChanges'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { useOffline } from '../hooks/useOffline'
import { useCommands } from '../hooks/useCommand'
import { clickSection, SECTION_KEY_ATTRIBUTE, useSectionKeys } from '../hooks/useSectionKeys'
import { useSectionLink } from '../hooks/useSectionLink'
import { useLinkMenu } from '../hooks/useLinkMenu'
import { useLogout } from '../hooks/useSession'
import type { User } from '../types/auth'
import type { Game } from '../types/game'
import { LOOKUP_FILTER_PARAM } from '../types/lookup'
import { Avatar } from './Avatar'
import { Button } from './Button'
import { GlobalSearch } from './GlobalSearch'
import { HomeLink } from './HomeLink'
import { KeyHint } from './KeyHint'
import { Logo } from './Logo'
import {
  BriefcaseIcon,
  BuildingIcon,
  ChartIcon,
  DeviceIcon,
  HomeIcon,
  InfoIcon,
  SearchIcon,
  SidebarIcon,
  SignOutIcon,
  TableIcon,
  TagIcon,
} from './icons'
import { Notice } from './Notice'

interface NavItem {
  to: string
  label: string
  icon: (props: { className?: string }) => ReactElement
  end?: boolean
  /** The key that goes there after `G` (see useSectionKeys): fixed, so that
   * it can be pressed without looking once learnt. */
  shortcut: string
}

const MAIN_ITEMS: NavItem[] = [
  // H for home, its icon: D is Developers'.
  { to: '/', label: 'Dashboard', icon: HomeIcon, end: true, shortcut: 'h' },
  { to: '/stats', label: 'Stats', icon: ChartIcon, shortcut: 's' },
]

// Where two start alike, the one more often reached keeps the first letter.
const LIBRARY_ITEMS: NavItem[] = [
  { to: '/games', label: 'Games', icon: TableIcon, shortcut: 'g' },
  { to: '/genres', label: 'Genres', icon: TagIcon, shortcut: 'e' },
  { to: '/developers', label: 'Developers', icon: BuildingIcon, shortcut: 'd' },
  { to: '/publishers', label: 'Publishers', icon: BriefcaseIcon, shortcut: 'u' },
  { to: '/platforms', label: 'Platforms', icon: DeviceIcon, shortcut: 'p' },
]

/** The account link's key after `G`. */
const ACCOUNT_SHORTCUT = 'a'

/** A link's key while `G` shows them, at the end of the row. */
function SectionKey({ children }: { children: string }) {
  return <KeyHint className="ml-auto animate-[gl-appear_100ms_ease-out] motion-reduce:animate-none">{children}</KeyHint>
}

/** Every nav-style row (the main/library links, the account link) shares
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
 * From `sm` up it also has two modes: pinned (today's behaviour, always the
 * full 16rem) or collapsed to a narrow icon rail that expands back to the
 * full width on hover or keyboard focus, the same pattern most apps with a
 * persistent left nav use.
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
 * transitions, rather than something jumping or flickering into place.
 * An earlier version toggled `justify-center` on and off instead, which
 * is a discrete, unanimatable change, exactly what produced the flicker
 * this was rewritten to avoid.
 */
export function Sidebar({ user, open, onOpen, onClose, onSelectGame, pinned, onTogglePinned, searchFocusRequest }: SidebarProps) {
  const isDesktop = useMediaQuery('(min-width: 640px)')
  // `G`'s keys beside the links, in a sidebar that opens for them: the
  // rail widens as on hover, and a closed drawer comes out, to go back in
  // if nothing is picked (picking a link closes it anyway).
  const showingKeys = useSectionKeys()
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
  // Hover and keyboard focus are tracked separately, not folded into one
  // "interacting" flag: typing in the search box can easily outlast the
  // pointer staying over the sidebar (reading results while the mouse
  // drifts off, say), and a single flag cleared by mouseleave would collapse
  // the rail out from under a still-focused search box.
  const [hovering, setHovering] = useState(false)
  const [focusWithin, setFocusWithin] = useState(false)
  // A link's menu covers the page while it is open (see ContextMenu), which
  // takes the pointer, and with it the hover, off the rail: it stays open
  // under its menu until that closes.
  const [menuOpen, setMenuOpen] = useState(false)
  // Once the menu closes, the rail goes back to following the pointer and
  // the focus, though neither has told it anything meanwhile: the pointer
  // may have left the rail with no mouseleave to say so (the menu's shield
  // was over it), and Escape puts focus back on the link, which would hold
  // the rail open until something else is clicked. So the pointer's last
  // place is kept, and the rail stays open only if it is over it. The focus
  // is only kept if it is being moved with the keyboard (see
  // useInputModality), as it would be after opening the menu with the
  // menu key.
  const asideRef = useRef<HTMLElement>(null)
  const pointerRef = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => {
    function handleMouseMove(event: globalThis.MouseEvent) {
      pointerRef.current = { x: event.clientX, y: event.clientY }
    }
    document.addEventListener('mousemove', handleMouseMove, { capture: true, passive: true })
    return () => document.removeEventListener('mousemove', handleMouseMove, { capture: true })
  }, [])
  const handleMenuOpenChange = useCallback((open: boolean) => {
    setMenuOpen(open)
    if (open) return
    const point = pointerRef.current
    const rect = asideRef.current?.getBoundingClientRect()
    setHovering(
      Boolean(point && rect && point.x >= rect.left && point.x < rect.right && point.y >= rect.top && point.y < rect.bottom),
    )
    if (document.documentElement.dataset.input === 'keyboard') return
    setFocusWithin(false)
    // Let go of the link too, as after a click (see blurAfterClick): left
    // focused, it is focused again whenever the window comes back from
    // another one, which would open the rail by itself.
    const focused = document.activeElement
    if (focused instanceof HTMLElement && asideRef.current?.contains(focused)) focused.blur()
  }, [])

  const expanded = pinned || hovering || focusWithin || menuOpen || showingKeys
  // Mobile's drawer has nothing beside it to save room from, so it always
  // shows full content regardless of the desktop pin/collapse preference.
  const showFull = !isDesktop || expanded

  // A tab sent to the background takes no mouseleave with it: a middle
  // click that opens a section in a new tab, say, would come back to a rail
  // still expanded with the pointer long gone. Moving over the rail again
  // brings the hover back (see onMouseMove below).
  useEffect(() => {
    function handleVisibilityChange() {
      if (document.hidden) setHovering(false)
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange)
  }, [])

  function handleBlur(event: FocusEvent<HTMLElement>) {
    if (!event.currentTarget.contains(event.relatedTarget)) setFocusWithin(false)
  }

  // A click's own focus otherwise lingers on the link it landed on, which
  // kept the rail pinned open (by mouse-independent `:focus-within`) until
  // something else happened to be clicked. Blurring right after navigating
  // lets the rail retract on its own the moment the pointer also leaves,
  // same as it would have if the click had never focused anything.
  // A middle click, which opens the link in a new tab, fires `auxclick`
  // rather than `click`, and needs the same.
  function blurAfterClick(event: MouseEvent<HTMLElement>) {
    event.currentTarget.blur()
  }

  const unsaved = useUnsavedChangesContext()
  const navigate = useNavigate()
  const { guardLeave, scrollIfCurrent } = useSectionLink()

  // The palette's way to every other section, by the same click as `G`'s
  // keys, which it shows beside each, as NavLink tells the one open now;
  // and to the guide, which has no link here.
  const { pathname } = useLocation()
  const elsewhere = (to: string, end?: boolean) => !matchPath({ path: to, end: end ?? false }, pathname)
  useCommands([
    ...[...MAIN_ITEMS, ...LIBRARY_ITEMS]
      .filter((item) => elsewhere(item.to, item.end))
      .map((item) => ({
        id: `goto-${item.to}`,
        group: 'goto' as const,
        label: item.label,
        icon: <item.icon className="size-4" />,
        keys: ['G', item.shortcut.toUpperCase()],
        run: () => clickSection(item.shortcut),
      })),
    ...(elsewhere('/account')
      ? [
          {
            id: 'goto-account',
            group: 'goto' as const,
            label: 'Account',
            icon: <Avatar avatarUrl={user.avatar_url} className="size-4" />,
            keys: ['G', ACCOUNT_SHORTCUT.toUpperCase()],
            run: () => clickSection(ACCOUNT_SHORTCUT),
          },
        ]
      : []),
    ...(elsewhere('/guide')
      ? [
          {
            id: 'guide',
            group: 'app' as const,
            label: 'User guide',
            icon: <InfoIcon className="size-4" />,
            run: () => unsaved.requestLeave(() => navigate('/guide')),
          },
        ]
      : []),
    ...(isDesktop
      ? [
          {
            id: 'sidebar',
            group: 'app' as const,
            label: pinned ? 'Collapse the sidebar' : 'Expand the sidebar',
            icon: <SidebarIcon className="size-4" />,
            run: onTogglePinned,
          },
        ]
      : []),
  ])

  /** Collapsing has to clear the hover and focus the click itself just
   * created, or the rail stays open on its own account: the button keeps
   * focus, and the pointer is still inside the sidebar it was clicked in.
   * The pointer ends up outside the narrow rail anyway (the button sits at
   * the far end of the wide one), so the next move back over it re-expands
   * normally. */
  function handleTogglePinned(event: MouseEvent<HTMLElement>) {
    event.currentTarget.blur()
    setHovering(false)
    setFocusWithin(false)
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
        onMouseEnter={(event) => setHovering(event.currentTarget.contains(event.target as Node))}
        onMouseLeave={() => setHovering(false)}
        // Only ever a change after the tab was hidden with the pointer over
        // the rail: otherwise it is already true, and setting it again does
        // nothing. A link's menu, and the shield over the page around it,
        // are drawn elsewhere but belong to the rail in React's tree, so
        // their events bubble up here: the pointer over them is not over
        // the rail, and no mouseleave would ever say so once they are gone.
        onMouseMove={(event) => setHovering(event.currentTarget.contains(event.target as Node))}
        onFocus={(event) => {
          if (event.currentTarget.contains(event.target)) setFocusWithin(true)
        }}
        onBlur={handleBlur}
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
          {/* The version tag stays outside, plain text. The link's 4px of
              padding is taken back by its margin, so the logo sits exactly
              where it did and the focus ring has room around it. It never
              gets narrower than the logo (min-w-6): while the rail widens,
              only the name gives way, and the version tag cannot slide over
              the logo and take the click meant for it. */}
          <HomeLink
            className="-m-1 min-w-6 p-1"
            onClick={(event) => {
              onClose()
              blurAfterClick(event)
            }}
            onAuxClick={blurAfterClick}
          >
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
              onSelect={(game) => {
                onSelectGame(game)
                onClose()
              }}
              // The Games page filtered to it, the address its filter bar
              // builds, asking first like the links below when that leaves
              // changes behind.
              onSelectLookup={(kind, item) => {
                onClose()
                unsaved.requestLeave(() => navigate(`/games?${LOOKUP_FILTER_PARAM[kind]}=${encodeURIComponent(item.slug)}`))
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
            onNavigate={onClose}
            showFull={showFull}
            showKeys={showingKeys}
            onNavClick={blurAfterClick}
            onLeave={guardLeave}
            onReselect={scrollIfCurrent}
            onMenuOpenChange={handleMenuOpenChange}
          />
          <NavGroup
            label="Library"
            items={LIBRARY_ITEMS}
            onNavigate={onClose}
            showFull={showFull}
            showKeys={showingKeys}
            onNavClick={blurAfterClick}
            onLeave={guardLeave}
            onReselect={scrollIfCurrent}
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
          onNavClick={blurAfterClick}
          onLeave={guardLeave}
          onReselect={scrollIfCurrent}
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
    <span className="ml-auto truncate text-[11px] text-ink-faint">
      {data.version}
    </span>
  )
}

function NavGroup({
  label,
  items,
  onNavigate,
  showFull,
  showKeys,
  onNavClick,
  onLeave,
  onReselect,
  onMenuOpenChange,
}: {
  label?: string
  items: NavItem[]
  onNavigate: () => void
  showFull: boolean
  showKeys: boolean
  onNavClick: (event: MouseEvent<HTMLElement>) => void
  onLeave: (event: MouseEvent<HTMLAnchorElement>, to: string) => void
  onReselect: (to: string) => void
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
          onClick={(event) => {
            onLeave(event, item.to)
            onReselect(item.to)
            onNavigate()
            onNavClick(event)
          }}
          onAuxClick={onNavClick}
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
  onClick,
  onAuxClick,
  onMenuOpenChange,
}: {
  item: NavItem
  showFull: boolean
  showKey: boolean
  onClick: (event: MouseEvent<HTMLAnchorElement>) => void
  onAuxClick: (event: MouseEvent<HTMLElement>) => void
  onMenuOpenChange: (open: boolean) => void
}) {
  const linkMenu = useLinkMenu(item.to, item.label, { onOpenChange: onMenuOpenChange })
  return (
    <>
      <NavLink
        {...linkMenu.triggerProps}
        to={item.to}
        end={item.end}
        {...{ [SECTION_KEY_ATTRIBUTE]: item.shortcut }}
        onClick={onClick}
        onAuxClick={onAuxClick}
        data-tooltip={showFull ? undefined : item.label}
        aria-label={showFull ? undefined : item.label}
        className={({ isActive }) =>
          [
            'flex text-sm transition-colors duration-75',
            NAV_ROW_CLASS,
            isActive ? 'bg-sunken font-medium text-ink' : 'text-ink-muted hover:bg-hover hover:text-ink',
          ].join(' ')
        }
      >
        <item.icon className="size-4 shrink-0" />
        {showFull && <span className="truncate">{item.label}</span>}
        {showKey && <SectionKey>{item.shortcut}</SectionKey>}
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
  onNavClick,
  onLeave,
  onReselect,
  onMenuOpenChange,
}: {
  user: User
  showFull: boolean
  showKey: boolean
  showToggle: boolean
  pinned: boolean
  onTogglePinned: (event: MouseEvent<HTMLElement>) => void
  onNavClick: (event: MouseEvent<HTMLElement>) => void
  onLeave: (event: MouseEvent<HTMLAnchorElement>, to: string) => void
  onReselect: (to: string) => void
  onMenuOpenChange: (open: boolean) => void
}) {
  const signOut = useLogout()
  const linkMenu = useLinkMenu('/account', user.name, { onOpenChange: onMenuOpenChange })
  // Signing out needs the server to end the session, so it waits for it
  // like any other change.
  const offline = useOffline()
  useCommands(offline ? [] : [
          {
            id: 'sign-out',
            group: 'app',
            label: 'Sign out',
            icon: <SignOutIcon className="size-4" />,
            run: () => signOut.mutate(),
            last: true,
          },
        ])

  return (
    <div className="flex shrink-0 flex-col gap-1 border-t border-line px-3 py-3">
      <div className="flex items-center gap-1">
        <NavLink
          {...linkMenu.triggerProps}
          to="/account"
          {...{ [SECTION_KEY_ATTRIBUTE]: ACCOUNT_SHORTCUT }}
          onClick={(event) => {
            onLeave(event, '/account')
            onReselect('/account')
            onNavClick(event)
          }}
          onAuxClick={onNavClick}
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
              {showKey && <SectionKey>{ACCOUNT_SHORTCUT}</SectionKey>}
            </>
          )}
        </NavLink>
        {linkMenu.menu}
        {showFull && showToggle && (
          <Button
            variant="ghost"
            className="px-2!"
            data-tooltip={pinned ? 'Collapse sidebar' : 'Expand sidebar'}
            aria-label={pinned ? 'Collapse sidebar' : 'Expand sidebar'}
            aria-pressed={pinned}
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
      {signOut.isError && <Notice tone="error">{errorMessage(signOut.error)}</Notice>}
    </div>
  )
}
