import type { ComponentProps, ReactNode } from 'react'

import { useMediaQuery } from '../hooks/useMediaQuery'
import type { NotLoaded } from '../lib/notLoaded'
import { CheckIcon, PlusIcon } from './icons'
import { Emoji } from './Emoji'
import { Empty } from './Empty'

/** The pieces every pick-one-or-several list in the app is made of (the
 * Dropdown, the filter popovers, the developer, publisher and country
 * pickers, Identify's choices), so that they all read and feel the same:
 * a search field on top, the rows, and a quiet line when nothing matches. */

const ROW = [
  'flex w-full items-center rounded-control px-2 py-1.5 text-left text-sm fade-after',
  'in-data-sheet:min-h-11 in-data-sheet:px-3 in-data-sheet:text-[15px]',
].join(' ')

interface OptionRowProps extends Omit<ComponentProps<'button'>, 'children'> {
  label: string
  /** Before the label, such as a flag. */
  icon?: ReactNode
  /** Something after the label that is never cut, such as NewMark: the
   * label truncates first. */
  marker?: ReactNode
  /** The current choice: shown with a check, and not dimmed like the rest. */
  active: boolean
  /** In the list whatever is searched for, so Enter in the search field does
   * not pick it (see handleOptionKeys). */
  fixed?: boolean
}

/** One row of a list: the label, and a check when it is chosen. */
export function OptionRow({ label, icon, marker, active, fixed, className = '', ...props }: OptionRowProps) {
  return (
    <button
      type="button"
      data-option={fixed ? 'fixed' : ''}
      className={[
        ROW,
        'justify-between gap-2 focus-visible:bg-hover focus-visible:outline-none',
        active ? 'text-ink' : 'text-ink-muted hover:bg-hover hover:text-ink',
        className,
      ].join(' ')}
      {...props}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        {icon}
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="truncate">
            <Emoji value={label} />
          </span>
          {marker}
        </span>
      </span>
      {active && <CheckIcon className="size-3.5 shrink-0 text-accent" />}
    </button>
  )
}

/** The search field at the top of a list, focused as it opens. Not on a touch
 * screen, where it would bring the keyboard up over the list: tapping the
 * field searches. */
export function OptionSearch({
  placeholder = 'Search…',
  extra,
  ...props
}: ComponentProps<'input'> & {
  /** A control inside the field, on the right (see SearchToggle). */
  extra?: ReactNode
}) {
  const touch = useMediaQuery('(pointer: coarse)')
  return (
    <div className="flex shrink-0 items-center border-b border-line in-data-sheet:h-11">
      <input
        autoComplete="off"
        spellCheck={false}
        data-autofocus={touch ? undefined : ''}
        placeholder={placeholder}
        aria-label={placeholder.replace(/…$/, '')}
        className="min-w-0 flex-1 bg-transparent px-2.5 py-2 text-sm text-ink outline-none placeholder:text-ink-faint pointer-coarse:text-base in-data-sheet:h-full in-data-sheet:px-4"
        {...props}
      />
      {extra && <span className="mr-2 animate-appear in-data-sheet:mr-3">{extra}</span>}
    </div>
  )
}

/** In place of the rows, when the search leaves none or the list is not there
 * yet. */
export function NoMatches({ notLoaded }: { notLoaded?: NotLoaded }) {
  return (
    <div className="px-2">
      <Empty search notLoaded={notLoaded}>
        No matches.
      </Empty>
    </div>
  )
}

/** The row that makes what was typed a new option. */
export function CreateRow({ name, ...props }: { name: string } & Omit<ComponentProps<'button'>, 'children'>) {
  return (
    <button
      type="button"
      data-option=""
      className={`${ROW} gap-1.5 text-accent hover:bg-hover focus-visible:bg-hover focus-visible:outline-none`}
      {...props}
    >
      <PlusIcon className="size-3.5 shrink-0" />
      <span className="truncate">{`Create “${name}”`}</span>
    </button>
  )
}
