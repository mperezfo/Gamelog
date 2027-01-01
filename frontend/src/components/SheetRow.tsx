import type { ComponentProps } from 'react'
import { Link, type LinkProps } from 'react-router-dom'

import { NavIcon } from './NavIcon'

type SheetRowProps = {
  /** One of NavIcon's. */
  icon: string
  label: string
  current: boolean
} & (LinkProps | (ComponentProps<'button'> & { to?: undefined }))

/** A row of the sheet that a title opens on a phone. The icon of the current
 * one is filled. */
export function SheetRow({ icon, label, current, ...props }: SheetRowProps) {
  const className = `flex h-12 w-full items-center gap-3 rounded-control px-3 text-base ${current ? 'font-medium text-ink' : 'text-ink-muted'}`
  const content = (
    <>
      <span className="flex w-9 shrink-0 justify-center">
        <NavIcon to={icon} filled={current} className={icon === '/games' ? 'size-[27px]' : 'size-6'} />
      </span>
      {label}
    </>
  )
  if (props.to === undefined) {
    return (
      <button type="button" {...props} aria-current={current || undefined} className={className}>
        {content}
      </button>
    )
  }
  return (
    <Link {...props} aria-current={current ? 'page' : undefined} className={className}>
      {content}
    </Link>
  )
}
