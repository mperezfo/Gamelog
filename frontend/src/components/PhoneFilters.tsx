import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { COMMANDS } from '../commands/catalogue'
import { useCommand } from '../commands/registry'
import { useCloseWatcher } from '../hooks/useCloseWatcher'
import { useTopBar } from '../hooks/useTopBar'
import { valueSummary } from '../lib/filterFields'
import { BarButton } from './BarButton'
import { FilterPills, FilterValues, type FilterBarProps } from './FilterBar'
import { FilterIcon } from './icons'
import { MenuStepBack, MenuStepRow, MenuSteps } from './MenuSteps'
import { Popover } from './Popover'

/**
 * The filters on a phone: an icon in the top bar, which opens a sheet with
 * every field and what is picked in it, and the active ones in a line of
 * their own, which slides out from under the bar.
 *
 * The line is laid over the page, which leaves its room at once (see
 * `.phone-column` in index.css): only the bar moves.
 */
export function PhoneFilters({
  fields,
  values,
  onChange,
  onClear,
  summary,
}: FilterBarProps & {
  onClear: () => void
  /** How many games are left, or empty until they have loaded. */
  summary: string
}) {
  const bar = useTopBar()
  const buttonRef = useRef<HTMLButtonElement>(null)
  // What the sheet shows: the values of a field, or every field for ''.
  const [step, setStep] = useState<string | null>(null)
  // Opened from a filter of the line, that one is all there is to change.
  const [single, setSingle] = useState(false)
  const active = fields.filter((field) => values[field.key]).length

  useCommand(COMMANDS.addFilter, { run: () => open('') })
  // Back from the values of a field goes to the fields.
  useCloseWatcher(Boolean(step) && !single, () => setStep(''))

  function open(key: string) {
    setSingle(key !== '')
    setStep(key)
  }
  const close = () => setStep(null)

  // Its room at the top of the page (see `.phone-column` in index.css).
  const below = bar?.below
  const filtered = active > 0
  useLayoutEffect(() => {
    const column = below?.closest('.phone-column')
    if (!filtered || !column) return
    column.setAttribute('data-filtered', '')
    return () => column.removeAttribute('data-filtered')
  }, [below, filtered])

  // The one just picked, at the end, is brought into sight.
  const lineRef = useRef<HTMLDivElement>(null)
  const lastActive = useRef(active)
  useEffect(() => {
    const line = lineRef.current
    if (line && active > lastActive.current) line.scrollTo({ left: line.scrollWidth, behavior: 'smooth' })
    lastActive.current = active
  }, [active])

  function renderStep(key: string) {
    const field = fields.find((f) => f.key === key)
    if (!field) {
      return (
        <>
          <div className="flex h-9 items-center justify-between px-4 text-[13px] text-ink-faint tabular-nums">
            <span>{summary}</span>
            {active > 0 && (
              <button type="button" onClick={onClear} className="-mr-2 h-9 rounded-control px-2 font-medium text-accent">
                Clear all
              </button>
            )}
          </div>
          <div className="p-1 pb-2">
            {fields.map((f) => (
              <MenuStepRow key={f.key} onClick={() => setStep(f.key)} value={values[f.key] && valueSummary(f, values)}>
                {f.label}
              </MenuStepRow>
            ))}
          </div>
        </>
      )
    }
    return (
      <>
        <MenuStepBack onClick={() => setStep('')}>{field.label}</MenuStepBack>
        <FilterValues
          field={field}
          values={values}
          onChange={(key, next) => {
            // Picked again, a single value goes, as one of several does.
            onChange(key, field.kind === 'single' && next === values[key] ? '' : next)
            if (field.kind === 'single') setStep(single ? null : '')
          }}
          onDone={close}
        />
      </>
    )
  }

  return (
    <>
      <BarButton ref={buttonRef} aria-label="Filter" aria-haspopup="dialog" aria-expanded={step !== null} onClick={() => open('')}>
        <FilterIcon className="size-5.5" />
      </BarButton>
      <Popover anchorRef={buttonRef} open={step !== null} onClose={close} aria-label="Filters">
        <MenuSteps step={step ?? ''} renderStep={renderStep} />
      </Popover>
      {below &&
        createPortal(
          <div
            inert={!filtered}
            className={[
              'absolute inset-x-0 top-full border-b border-line bg-canvas',
              'transition-[translate] duration-200 ease-move motion-reduce:transition-none',
              filtered ? '' : '-translate-y-full',
            ].join(' ')}
          >
            <div
              ref={lineRef}
              className="page-pad-x flex h-11.5 gap-1.5 overflow-x-auto pb-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              <FilterPills fields={fields} values={values} onChange={onChange} onOpen={open} />
            </div>
          </div>,
          below,
        )}
    </>
  )
}
