import { createContext, use, useCallback, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'

import { isInstalled } from '../lib/display'
import { LOOKUP_FILTER_PARAM, seeGamesOf, type Lookup, type LookupKind } from '../types/lookup'
import { LinkMenu } from './LinkMenu'

/** What stays as it is with a click: how the games are shown, where the
 * filters and the search are which. */
const KEPT_PARAMS = ['view', 'sort', 'sortDir']

interface Links {
  /** The page with only a record's games, or, there already, with all of
   * them: its address, and what a tooltip says of it. */
  linkFor: (kind: LookupKind, item: Lookup) => { to: string; tooltip: string }
  follow: (event: MouseEvent<HTMLAnchorElement>, to: string) => void
  openMenu: (event: MouseEvent<HTMLAnchorElement>, to: string, label: string) => void
}

const LinksContext = createContext<Links | null>(null)

/** Around a table of games, for the FilterLinks in it: what they share. A
 * library has well over a thousand of them, and a menu and a router's Link
 * for each, as a MenuLink has, would slow the table down. */
export function FilterLinks({ children }: { children: ReactNode }) {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const anchorRef = useRef<HTMLAnchorElement>(null)
  const [menu, setMenu] = useState({ open: false, to: '', label: '', point: { x: 0, y: 0 } })

  const linkFor = useMemo(() => {
    const kept = [...params].filter(([key]) => KEPT_PARAMS.includes(key))
    const single = [...params].length === kept.length + 1
    return (kind: LookupKind, item: Lookup) => {
      const key = LOOKUP_FILTER_PARAM[kind]
      const isOn = single && params.get(key) === item.slug
      return {
        to: `/games?${new URLSearchParams(isOn ? kept : [[key, item.slug], ...kept])}`,
        tooltip: isOn ? 'See all games' : seeGamesOf(kind, item.name),
      }
    }
  }, [params])
  const follow = useCallback(
    (event: MouseEvent<HTMLAnchorElement>, to: string) => {
      // Never the row's click as well, which opens the game.
      event.stopPropagation()
      // With a key held, the browser opens it in a tab or a window.
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      navigate(to)
    },
    [navigate],
  )
  const openMenu = useCallback((event: MouseEvent<HTMLAnchorElement>, to: string, label: string) => {
    // No tabs to open it in: the row's own menu instead (see useLinkMenu).
    if (isInstalled()) return
    event.preventDefault()
    event.stopPropagation()
    anchorRef.current = event.currentTarget
    setMenu({ open: true, to, label, point: { x: event.clientX, y: event.clientY } })
  }, [])
  const links = useMemo(() => ({ linkFor, follow, openMenu }), [linkFor, follow, openMenu])

  return (
    <LinksContext value={links}>
      {children}
      <LinkMenu
        to={menu.to}
        label={menu.label}
        menu={{ ...menu, anchorRef, source: 'mouse', close: () => setMenu((current) => ({ ...current, open: false })) }}
      />
    </LinksContext>
  )
}

/**
 * A platform, genre, developer or publisher of a game in a table, which
 * leaves only its games on the page. The rest of the row still opens the
 * game, and on a touch screen all of it does: the names are too small and
 * too close together there. Nor does Tab stop at it, on its way from row to
 * row.
 */
export function FilterLink({
  kind,
  item,
  tooltip: ownTooltip,
  children,
}: {
  kind: LookupKind
  item: Lookup
  /** In place of what a click does: the name, where only an icon shows. */
  tooltip?: string
  children: ReactNode
}) {
  const links = use(LinksContext)
  if (!links) return children
  const { to, tooltip } = links.linkFor(kind, item)
  return (
    <a
      href={to}
      data-tooltip={ownTooltip ?? tooltip}
      tabIndex={-1}
      onClick={(event) => links.follow(event, to)}
      onAuxClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => links.openMenu(event, to, item.name)}
      className="group/name inline-flex max-w-full pointer-coarse:pointer-events-none"
    >
      {children}
    </a>
  )
}
