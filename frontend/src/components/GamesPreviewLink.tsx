import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

import type { Game } from '../types/game'
import { useHoverPreview } from '../hooks/useHoverPreview'
import { GamesPreview } from './GamesPreview'
import { MenuLink } from './MenuLink'
import { Popover } from './Popover'

interface GamesPreviewLinkProps {
  /** The Games page showing the same games. */
  to: string
  /** What the games are, for the preview's heading. */
  label: string
  /** The games to pick from, and which of them are this link's. */
  games: Game[]
  test: (game: Game) => boolean
  /** See GamesPreview. */
  detail?: (game: Game) => ReactNode
  order?: (a: Game, b: Game) => number
  onOpenGame: (game: Game) => void
  tooltip: string
  className: string
  'aria-label': string
  children: ReactNode
}

/**
 * A link to the Games page that, pointed at with a mouse, also previews the
 * games it leads to in a popup right below it, so that they can be looked
 * over without leaving the page. A click still follows the link, a
 * right-click opens the app's menu for a link (over the preview, which
 * stays), and a game in the preview opens its panel. A touch screen has no
 * hover, so there it is only the link.
 *
 * The preview is drawn into `document.body` but is still this component's
 * child in React's tree, and React sends enter and leave events along that
 * tree: moving from the link into the preview is not leaving either, here or
 * in anything around it (the row the link belongs to stays previewed).
 */
export function GamesPreviewLink({
  to,
  label,
  games,
  test,
  detail,
  order,
  onOpenGame,
  tooltip,
  className,
  'aria-label': ariaLabel,
  children,
}: GamesPreviewLinkProps) {
  const anchorRef = useRef<HTMLAnchorElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  // The link's menu keeps the preview as it is while it is open.
  const [menuOpen, setMenuOpen] = useState(false)
  const preview = useHoverPreview<true>({ held: menuOpen })
  const open = preview.open !== null

  // Where the pointer last was while the menu was open. The menu is drawn
  // inside this link as far as React knows, so moving onto it is not
  // leaving the link, or the row around it; and once it closes, nothing
  // says the pointer is somewhere else until it moves again.
  const pointerRef = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => {
    if (!menuOpen) return
    function track(event: PointerEvent) {
      if (event.pointerType === 'mouse') pointerRef.current = { x: event.clientX, y: event.clientY }
    }
    document.addEventListener('pointermove', track, true)
    return () => document.removeEventListener('pointermove', track, true)
  }, [menuOpen])

  const handleMenuOpenChange = useCallback((menuIsOpen: boolean) => {
    setMenuOpen(menuIsOpen)
    if (menuIsOpen) {
      pointerRef.current = null
      return
    }
    // Once the menu is gone, the pointer leaves the link for whatever is
    // under it now, as it would have on its way there: the preview and the
    // row are let go of, unless that is the preview itself. So is focus,
    // which the menu left on the link: after an Escape it would count as
    // the keyboard's and keep the arrow up.
    requestAnimationFrame(() => {
      const point = pointerRef.current
      const link = anchorRef.current
      if (!point || !link) return
      const under = document.elementFromPoint(point.x, point.y)
      if (under && link.contains(under)) return
      link.dispatchEvent(
        new PointerEvent('pointerout', {
          bubbles: true,
          pointerType: 'mouse',
          clientX: point.x,
          clientY: point.y,
          relatedTarget: under,
        }),
      )
      if (document.activeElement === link && !previewRef.current?.contains(under)) link.blur()
    })
  }, [])

  return (
    <span className="contents" onPointerEnter={(event) => preview.enter(true, event)} onPointerLeave={preview.leave}>
      <MenuLink
        ref={(node) => {
          anchorRef.current = node
        }}
        to={to}
        label={label}
        onMenuOpenChange={handleMenuOpenChange}
        // Focus moving into the menu would close the preview and let go of
        // the row, as moving anywhere else does.
        keepFocus
        onClick={preview.close}
        // The preview says it better while it shows.
        data-tooltip={open ? undefined : tooltip}
        aria-label={ariaLabel}
        aria-expanded={open}
        className={className}
        // Kept in sight while the pointer is over the preview or the menu,
        // which are not over the row as far as CSS knows.
        style={open || menuOpen ? { opacity: 1 } : undefined}
      >
        {children}
      </MenuLink>
      <Popover hover anchorRef={anchorRef} open={open} onClose={preview.close} placement="bottom-end" aria-label={`Games: ${label}`}>
        <div ref={previewRef} className="contents">
          <GamesPreview
            heading={label}
            games={open ? games.filter(test) : []}
            detail={detail}
            order={order}
            onOpenGame={(game) => {
              preview.close()
              onOpenGame(game)
            }}
          />
        </div>
      </Popover>
    </span>
  )
}
