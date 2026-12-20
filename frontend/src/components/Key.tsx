import { Fragment, type ReactNode } from 'react'

import type { CommandSpec } from '../commands/catalogue'
import { alternatives, keyCaps, steps } from '../commands/keys'

/** A key of the keyboard in running text, drawn as the tooltips draw one. */
export function Key({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-control border border-line-strong px-1 align-[1px] font-sans text-[11px] leading-none text-ink">
      {children}
    </kbd>
  )
}

/** A command's keys in running text, as the catalogue has them: `G` `S`,
 * `Ctrl` `K` or `Ctrl` `P`. With `prefix`, only the key its sequence starts
 * with, `G`; with `onlyFirst`, only the first of its ways, `Ctrl` `K`. */
export function Keys({
  of,
  prefix = false,
  onlyFirst = false,
}: {
  of: CommandSpec
  prefix?: boolean
  onlyFirst?: boolean
}) {
  const all = alternatives(of.keys)
  return (onlyFirst ? all.slice(0, 1) : all).map((keys, index) => (
    <Fragment key={keys}>
      {index > 0 && ' or '}
      {keyCaps(prefix ? steps(keys)[0] : keys).map((key, step) => (
        <Fragment key={step}>
          {step > 0 && ' '}
          <Key>{key}</Key>
        </Fragment>
      ))}
    </Fragment>
  ))
}
