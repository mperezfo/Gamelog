import { createContext, use, useCallback, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'

import { useContextMenu, type ContextMenuState } from '../hooks/useContextMenu'
import { isInstalled } from '../lib/display'
import { LOOKUP_FILTER_PARAM, seeGamesOf, type Lookup, type LookupKind } from '../types/lookup'
import { Emoji } from './Emoji'
import { LinkMenu } from './LinkMenu'
import { LookupIcon } from './LookupIcon'

/** What stays as it is with a click: how the games are shown, where the
 * filters and the search are which. */
const KEPT_PARAMS = ['view', 'sort', 'sortDir']

interface Links {
  /** The page with only a record's games (`own`), and where a click goes:
   * that page, or, there already (`isOn`), the one with all of them, and what
   * a tooltip says of it. */
  linkFor: (kind: LookupKind, item: Lookup) => { own: string; to: string; tooltip: string; isOn: boolean }
  follow: (event: MouseEvent<HTMLAnchorElement>, to: string) => void
  openMenu: (menu: LinkMenuRequest, anchor: HTMLAnchorElement | null) => void
}

interface LinkMenuRequest extends Pick<ContextMenuState, 'source' | 'point'> {
  to: string
  item: Lookup
  /** See LinkMenu's `inPlace`. */
  inPlace: boolean
}

const LinksContext = createContext<Links | null>(null)

/** Around a table of games, for the FilterLinks in it: what they share. A
 * library has well over a thousand of them, and a menu and a router's Link
 * for each, as a MenuLink has, would slow the table down. */
export function FilterLinks({ children }: { children: ReactNode }) {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const anchorRef = useRef<HTMLAnchorElement>(null)
  const [open, setOpen] = useState(false)
  // Kept while the menu closes.
  const [request, setRequest] = useState<LinkMenuRequest | null>(null)

  const linkFor = useMemo(() => {
    const kept = [...params].filter(([key]) => KEPT_PARAMS.includes(key))
    const single = [...params].length === kept.length + 1
    return (kind: LookupKind, item: Lookup) => {
      const key = LOOKUP_FILTER_PARAM[kind]
      const isOn = single && params.get(key) === item.slug
      const own = `/games?${new URLSearchParams([[key, item.slug], ...kept])}`
      return {
        own,
        to: isOn ? `/games?${new URLSearchParams(kept)}` : own,
        tooltip: isOn ? 'See all games' : seeGamesOf(kind, item.name),
        isOn,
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
  const openMenu = useCallback<Links['openMenu']>((menu, anchor) => {
    anchorRef.current = anchor
    setRequest(menu)
    setOpen(true)
  }, [])
  const links = useMemo(() => ({ linkFor, follow, openMenu }), [linkFor, follow, openMenu])

  return (
    <LinksContext value={links}>
      {children}
      {request && (
        <LinkMenu
          to={request.to}
          label={request.item.name}
          menu={{ ...request, anchorRef, open, close: () => setOpen(false) }}
          // A finger never sees the tooltip.
          header={request.source === 'touch' && <ItemName item={request.item} />}
          inPlace={request.inPlace}
        />
      )}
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
export function FilterLink({ kind, item, children }: { kind: LookupKind; item: Lookup; children: ReactNode }) {
  const links = use(LinksContext)
  if (!links) return children
  const { to, tooltip } = links.linkFor(kind, item)
  return (
    <a
      href={to}
      data-tooltip={tooltip}
      tabIndex={-1}
      onClick={(event) => links.follow(event, to)}
      onAuxClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => {
        // No tabs to open it in: the row's own menu instead (see useLinkMenu).
        if (isInstalled()) return
        event.preventDefault()
        event.stopPropagation()
        const point = { x: event.clientX, y: event.clientY }
        links.openMenu({ source: 'mouse', point, to, item, inPlace: false }, event.currentTarget)
      }}
      className="group/name inline-flex max-w-full pointer-coarse:pointer-events-none"
    >
      {children}
    </a>
  )
}

/**
 * A FilterLink with only an icon. Its name is in the tooltip, and on a touch
 * screen in the menu that holding it opens. A tap opens the game there, as
 * on the rest of the row.
 */
export function IconFilterLink({ kind, item, children }: { kind: LookupKind; item: Lookup; children: ReactNode }) {
  const links = use(LinksContext)
  const link = links?.linkFor(kind, item)
  const { triggerProps } = useContextMenu<HTMLAnchorElement>(undefined, {
    controlled: {
      open: false,
      onOpen: (source, point, anchor) => {
        if (!links || !link) return
        // For a finger it is the way there, as a tap opens the game. So it is
        // in the installed app, which has no tabs (see useLinkMenu).
        const inPlace = !link.isOn && (source === 'touch' || isInstalled())
        links.openMenu({ source, point, to: link.own, item, inPlace }, anchor)
      },
      onClose: () => {},
    },
  })
  if (!links || !link) return children
  return (
    <a
      {...triggerProps}
      href={link.to}
      data-tooltip={item.name}
      tabIndex={-1}
      onClick={(event) => {
        if (window.matchMedia('(pointer: coarse)').matches) event.preventDefault()
        else links.follow(event, link.to)
      }}
      onAuxClick={(event) => event.stopPropagation()}
      className="group/name inline-flex max-w-full"
    >
      {children}
    </a>
  )
}

function ItemName({ item }: { item: Lookup }) {
  return (
    <span className="flex items-center gap-3 text-sm font-medium text-ink">
      {item.icon && <LookupIcon value={item.icon} color={item.color} />}
      <Emoji value={item.name} />
    </span>
  )
}
