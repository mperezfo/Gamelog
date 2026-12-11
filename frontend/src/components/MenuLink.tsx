import type { Ref } from 'react'
import { Link, type LinkProps } from 'react-router-dom'

import { useLinkMenu } from '../hooks/useLinkMenu'

/**
 * A link to one of the app's pages with the app's menu for a link (see
 * useLinkMenu) on a right-click or a long press, in place of the browser's.
 */
export function MenuLink({
  label,
  ref,
  onMenuOpenChange,
  keepFocus,
  ...props
}: LinkProps & {
  /** Names the menu for assistive technology: what the link is. */
  label: string
  ref?: (node: HTMLAnchorElement | null) => void
  /** See useLinkMenu's `onOpenChange`. */
  onMenuOpenChange?: (open: boolean) => void
  /** See ContextMenu's `keepFocus`. */
  keepFocus?: boolean
}) {
  const to = typeof props.to === 'string' ? props.to : ''
  const { triggerProps, menu } = useLinkMenu(to, label, { ref, onOpenChange: onMenuOpenChange, keepFocus })
  return (
    <>
      <Link {...props} {...(triggerProps as { ref?: Ref<HTMLAnchorElement> })} />
      {menu}
    </>
  )
}
