import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigationType, useSearchParams } from 'react-router-dom'

import { COMMANDS } from '../commands/catalogue'
import { CommandsProvider } from '../commands/CommandsProvider'
import { useCommands } from '../commands/registry'
import { useConsoleGreeting } from '../hooks/useConsoleGreeting'
import { GAME_PARAM, useGameModal } from '../hooks/useGameModal'
import { useScrollbarWidth } from '../hooks/useScrollbarWidth'
import { useHidingBar } from '../hooks/useHidingBar'
import { usePhone } from '../hooks/usePhone'
import { usePageKeyboard } from '../hooks/usePageKeyboard'
import { useScrollToTop } from '../hooks/useScrollToTop'
import { useSectionCommands } from '../hooks/useSectionCommands'
import { useUnsavedChangesContext } from '../hooks/unsavedChanges'
import { useGames } from '../queries/useGames'
import { useOffline } from '../queries/useOffline'
import { useSidebarPinned } from '../hooks/useSidebarPinned'
import { TopBarContext } from '../hooks/useTopBar'
import { useLogout } from '../queries/useSession'
import { isInstalled } from '../lib/display'
import { showFailure } from '../lib/notice'
import { recalledScroll, rememberScroll, restoreScroll } from '../lib/scrollMemory'
import { useThemeChoice } from '../theme/themeContext'
import type { User } from '../types/auth'
import type { Game } from '../types/game'
import { BottomBar } from './BottomBar'
import { Button } from './Button'
import { CommandPalette } from './CommandPalette'
import { CoverPinch } from './CoverPinch'
import { DiscardPrompt } from './DiscardPrompt'
import { GameMenuHost } from './GameContextMenu'
import { NoticeBar } from './NoticeBar'
import { GamePanel } from './GamePanel'
import { OfflineBanner } from './OfflineBanner'
import { PullToSearch } from './PullToSearch'
import { SearchScreen } from './SearchScreen'
import { SectionSheet } from './SectionSheet'
import { Sidebar } from './Sidebar'
import { ThemeSwitch } from './ThemeSwitch'
import { UnsavedChangesProvider } from './UnsavedChangesProvider'

interface AppShellProps {
  user: User
  children: ReactNode
}

/**
 * The frame around every view that needs a session.
 *
 * A regular account gets the library sidebar. The admin owns no library, so
 * it gets a bare top bar instead: there is nothing behind Games, Genres or a
 * calendar for it to navigate to, and a sidebar full of links to screens
 * that do not exist for it would be furniture at best and confusing at worst.
 */
export function AppShell({ user, children }: AppShellProps) {
  if (user.is_admin) {
    return <AdminShell user={user}>{children}</AdminShell>
  }

  return (
    <UnsavedChangesProvider>
      <CommandsProvider>
        <LibraryShell user={user}>{children}</LibraryShell>
      </CommandsProvider>
    </UnsavedChangesProvider>
  )
}

/** The query parameter an address can carry to start somewhere: see
 * LibraryShell's `?focus=search`. */
const FOCUS_PARAM = 'focus'

/**
 * From `sm` up, the sidebar, fixed beside the page. On a phone, a bar above
 * the page, which the page fills in (see PageHeader), and the sections along
 * the bottom.
 */
function LibraryShell({ user, children }: AppShellProps) {
  const phone = usePhone()
  const [searchBy, setSearchBy] = useState<'tap' | 'pull' | null>(null)
  const searchOpen = searchBy !== null
  const [sectionsOpen, setSectionsOpen] = useState(false)
  const barRef = useRef<HTMLDivElement>(null)
  const [barSlot, setBarSlot] = useState<HTMLElement | null>(null)
  const [barBelow, setBarBelow] = useState<HTMLElement | null>(null)
  const [sidebarPinned, setSidebarPinned] = useSidebarPinned()
  // The single instance of the game panel for the whole shell: every page
  // and the sidebar search open it through the same `?modal=` state (see
  // useGameModal), so there is never more than one on screen at once.
  const modal = useGameModal()
  const unsaved = useUnsavedChangesContext()
  const games = useGames()
  // What the panel last showed while open, and on which page. The panel keeps
  // showing it while it slides out, since Back removes `?modal=` from the
  // address before the panel starts to move. When another page opens instead
  // ("Open full page"), that page takes the panel's place at once.
  const [shownPanel, setShownPanel] = useState<{ game?: Game; pathname: string } | null>(null)
  // The open game, when its title has been changed elsewhere, and its address
  // with it: the panel stays open, and the address is corrected below.
  const renamed = modal.missing ? games.data?.find((game) => game.id === shownPanel?.game?.id) : undefined
  const panelGame = modal.game ?? renamed
  const panelOpen = Boolean(panelGame || modal.creating)
  // Turned on its side, a phone can be too wide for the search screen and the
  // list of sections. Both are closed here: otherwise they would open again by
  // themselves once the phone is upright.
  if (!phone && (searchOpen || sectionsOpen)) {
    setSearchBy(null)
    setSectionsOpen(false)
  }
  const openSearch = useCallback(() => setSearchBy('tap'), [])
  const pullSearch = useCallback(() => setSearchBy('pull'), [])
  const closeSearch = useCallback(() => setSearchBy(null), [])
  const topBar = useMemo(
    () => ({
      slot: barSlot,
      below: barBelow,
      openSearch,
      openSections: () => setSectionsOpen(true),
      sectionsOpen,
      searching: searchOpen,
      covered: panelOpen || searchOpen,
    }),
    [barSlot, barBelow, openSearch, sectionsOpen, panelOpen, searchOpen],
  )
  const { pathname, key } = useLocation()
  const navigationType = useNavigationType()
  useConsoleGreeting(user, games.data?.length)
  useSectionCommands(user)
  // The sidebar's box has them otherwise.
  useCommands([
    { command: COMMANDS.search, run: openSearch, enabled: phone },
    { command: COMMANDS.searchFromDashboard, run: openSearch, enabled: phone && pathname === '/' },
  ])

  if (panelOpen && (shownPanel?.game !== panelGame || shownPanel?.pathname !== pathname)) {
    setShownPanel({ game: panelGame, pathname })
  }
  if (!panelOpen && shownPanel && shownPanel.pathname !== pathname) setShownPanel(null)
  const panelExiting = !panelOpen && shownPanel !== null && shownPanel.pathname === pathname

  // `main` is the same element whatever the route, and would otherwise keep
  // the last section's scroll: a section is entered at its top, unless Back
  // or Forward returns to it, which finds it where it was left. Only on a
  // change of page, not on the first one, which starts there anyway and may
  // be putting back where a reload left it (see useReloadScroll); an effect
  // run twice on mounting, as React's strict mode does, would otherwise
  // undo that.
  const mainRef = useRef<HTMLElement>(null)
  // On the column around `main`, which the prompt above it reads too.
  const columnRef = useRef<HTMLDivElement>(null)
  const pageRef = useRef<HTMLDivElement>(null)
  useScrollbarWidth(mainRef, '--gutter', columnRef)
  const keyboardUp = usePageKeyboard(columnRef)
  // Asked from a section's link on its way out of another, or for the
  // browser's Back (see unsavedChanges). The game panel asks in its own
  // place while it covers the page.
  const asksFirst = unsaved.leaving && !panelOpen
  useHidingBar(columnRef, barRef, { phone, held: asksFirst })
  // Read as it scrolls: by the time a page is left, `main` holds the next.
  const mainTop = useRef(0)
  useEffect(() => {
    const main = mainRef.current
    if (!main) return
    const handleScroll = () => {
      mainTop.current = main.scrollTop
    }
    main.addEventListener('scroll', handleScroll, { passive: true })
    return () => main.removeEventListener('scroll', handleScroll)
  }, [])
  const enteredKey = useRef(key)
  const enteredPath = useRef(pathname)
  useLayoutEffect(() => {
    // Written down against the entry being left: for another page, or for
    // the game panel opening over this one.
    if (enteredKey.current === key) return
    rememberScroll(enteredKey.current, mainTop.current)
    enteredKey.current = key
    if (enteredPath.current === pathname) return
    enteredPath.current = pathname
    const main = mainRef.current
    if (!main) return
    const target = navigationType === 'POP' ? recalledScroll(key) : undefined
    if (target === undefined) main.scrollTop = 0
    else restoreScroll(main, target)
    mainTop.current = main.scrollTop
  }, [key, pathname, navigationType])

  // And back to the top when a link to this very page is clicked (see
  // useSectionLink). A page that scrolls a region of its own instead,
  // like Games, does the same for it.
  useScrollToTop(() => mainRef.current)

  // `?focus=search`, the address of the installed app's Search shortcut
  // (see manifest.webmanifest): the search box, focused, or a phone's search
  // screen. The parameter is taken out of the address first, so that a reload
  // or Back does not open the search again. The search screen adds a step to
  // the history, so it opens only once the address no longer has the parameter.
  const [searchParams, setSearchParams] = useSearchParams()
  const focusSearch = searchParams.get(FOCUS_PARAM) === 'search'
  const [searchFocusRequest, setSearchFocusRequest] = useState(0)
  const [focusSearchSeen, setFocusSearchSeen] = useState(false)
  if (focusSearch !== focusSearchSeen) {
    setFocusSearchSeen(focusSearch)
    if (!focusSearch) {
      if (phone) openSearch()
      else setSearchFocusRequest((count) => count + 1)
    }
  }
  useEffect(() => {
    if (!focusSearch) return
    setSearchParams(
      (params) => {
        params.delete(FOCUS_PARAM)
        return params
      },
      { replace: true },
    )
  }, [focusSearch, setSearchParams])

  useEffect(() => {
    if (renamed) modal.openGame(renamed)
  })

  // A `?modal=` for a game that is not there, such as an old link's. Not one
  // whose panel is on its way out: saving a new title changes the game's
  // address a moment before the panel is out of it.
  const gameMissing = modal.missing && !shownPanel
  useEffect(() => {
    if (!gameMissing) return
    showFailure('Game not found. It may have been deleted or renamed.')
    setSearchParams(
      (params) => {
        params.delete(GAME_PARAM)
        return params
      },
      { replace: true },
    )
  }, [gameMissing, setSearchParams])

  const notices = (
    <>
      <OfflineBanner />
      {asksFirst && (
        <div className="page-pad-x shrink-0 pt-3 max-sm:py-3">
          <DiscardPrompt onDiscard={unsaved.discard} onKeep={unsaved.keep} />
        </div>
      )}
    </>
  )

  return (
    <div className="h-dvh overflow-hidden max-sm:[--bottom-bar:3.25rem]">
      {/* Out of reach while the game panel covers it, so that Tab stays in
          the panel, as it does in a dialog. */}
      <div className="contents" inert={panelOpen}>
        {!phone && (
          <Sidebar
            user={user}
            onSelectGame={modal.openGame}
            pinned={sidebarPinned}
            onTogglePinned={() => setSidebarPinned(!sidebarPinned)}
            searchFocusRequest={searchFocusRequest}
          />
        )}

        {/* The sidebar is fixed and out of flow, so its width is reserved
            here by hand instead of by a flex row sharing height with it.
            Only its resting width (16rem pinned, 3.5rem collapsed): the wider
            hover/focus reveal a collapsed sidebar gets is deliberately not
            reserved, so it overlaps the page like a flyout instead of
            shoving content sideways every time the pointer crosses it. */}
        <div
          ref={columnRef}
          className={`flex h-dvh min-w-0 flex-col ${sidebarPinned ? 'sm:pl-64' : 'sm:pl-14'} ${phone ? 'phone-column relative' : ''}`}
        >
          {phone && isInstalled() && <PullToSearch pageRef={pageRef} onOpen={pullSearch} />}

          {/* All that moves as the page is pulled down. */}
          <div ref={pageRef} className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            {phone ? (
              <>
                <header ref={barRef} className="top-bar absolute inset-x-0 top-0 z-20 border-b border-line">
                  <div className="pad-top-safe relative z-10 bg-canvas">
                    <div ref={setBarSlot} className="page-pad-x flex h-13 items-center" />
                    {notices}
                  </div>
                  <div ref={setBarBelow} />
                </header>
                {/* Under the clock and the battery, with or without the bar. */}
                <div className="absolute inset-x-0 top-0 z-20 h-[env(safe-area-inset-top)] bg-canvas" />
              </>
            ) : (
              notices
            )}

            {/* min-h-0 is what lets a flex item actually shrink to this bounded
                height instead of growing to fit its content; without it, a tall
                page silently pushes main past the viewport instead of scrolling
                inside it. A page like GamesPage that manages its own internal
                scroll region sets h-full and never triggers this one at all.
                The scrollbar's room is kept on both sides, so that a page does
                not shift when it starts to scroll and sits as far from either
                edge. */}
            <main ref={mainRef} className="min-h-0 min-w-0 flex-1 overflow-y-auto page-scroll scrollbar-persistent sm:pad-bottom-safe [scrollbar-gutter:stable_both-edges]">
              <TopBarContext value={phone ? topBar : null}>{children}</TopBarContext>
            </main>
          </div>

          {phone && !keyboardUp && <BottomBar user={user} />}
        </div>

        <SectionSheet anchorRef={barRef} open={sectionsOpen} onClose={() => setSectionsOpen(false)} />
        <SearchScreen
          open={searchOpen}
          pulled={searchBy === 'pull'}
          covered={panelOpen}
          onClose={closeSearch}
          onSelectGame={modal.openGame}
        />
      </div>

      {(panelOpen || panelExiting) && (
        <GamePanel
          game={panelOpen ? panelGame : shownPanel?.game}
          onClose={modal.close}
          closing={!panelOpen}
          onExited={() => setShownPanel(null)}
        />
      )}
      {/* Every game's menu, from wherever it was asked for (see useGameMenu). */}
      <GameMenuHost />
      {/* Started again on another page: it is about a cover of this one. */}
      {isInstalled() && <CoverPinch key={pathname} />}
      <CommandPalette pageCovered={panelOpen} />
      <NoticeBar />
    </div>
  )
}

function AdminShell({ user, children }: AppShellProps) {
  const { theme, setTheme } = useThemeChoice()
  const signOut = useLogout()
  const offline = useOffline()
  const mainRef = useRef<HTMLElement>(null)
  const shellRef = useRef<HTMLDivElement>(null)
  useScrollbarWidth(mainRef, '--gutter', shellRef)
  useConsoleGreeting(user)

  return (
    <div ref={shellRef} className="flex h-dvh flex-col overflow-hidden">
      <header className="pad-top-safe shrink-0 border-b border-line">
        <div className="page-pad-x flex h-12 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-sm font-semibold tracking-tight text-ink">Gamelog</span>
            <span className="truncate text-[13px] text-ink-faint">{user.name}</span>
          </div>

          <div className="flex items-center gap-1.5">
            <ThemeSwitch theme={theme} onChange={setTheme} />
            <Button
              variant="ghost"
              onClick={() => signOut.mutate()}
              pending={signOut.isPending}
              disabled={offline}
            >
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <OfflineBanner />

      <main ref={mainRef} className="pad-bottom-safe min-h-0 min-w-0 flex-1 overflow-y-auto page-scroll scrollbar-persistent [scrollbar-gutter:stable_both-edges]">{children}</main>

      <NoticeBar />
    </div>
  )
}
