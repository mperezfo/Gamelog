import { useRef, useState } from 'react'

import { monthLabel, monthNames } from '../lib/calendar'
import { now } from '../lib/dates'
import { Dropdown } from './Dropdown'
import { ChevronDownIcon, ChevronUpIcon } from './icons'
import { Popover } from './Popover'

const MIN_YEAR = 1970
const maxYear = () => now().getFullYear() + 5

const MONTH_OPTIONS = monthNames().map((name, index) => ({ value: String(index), label: name }))

function isValidYear(value: string): boolean {
  if (!/^\d{4}$/.test(value)) return false
  const year = Number(value)
  return year >= MIN_YEAR && year <= maxYear()
}

interface MonthPickerProps {
  /** The first day of the month shown. */
  month: Date
  onChange: (month: Date) => void
}

/** The calendar's month and year as a button, which opens a month list and
 * a year field to jump straight to any month. The year can be typed, or
 * stepped with the arrows beside it or the arrow keys. */
export function MonthPicker({ month, onChange }: MonthPickerProps) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [yearDraft, setYearDraft] = useState(String(month.getFullYear()))
  const [yearInvalid, setYearInvalid] = useState(false)
  const pickerButtonRef = useRef<HTMLButtonElement>(null)

  function commitYearDraft() {
    if (!isValidYear(yearDraft)) {
      setYearInvalid(true)
      return
    }
    setYearInvalid(false)
    onChange(new Date(Number(yearDraft), month.getMonth(), 1))
  }

  function stepYear(delta: number) {
    const base = isValidYear(yearDraft) ? Number(yearDraft) : month.getFullYear()
    const year = Math.min(maxYear(), Math.max(MIN_YEAR, base + delta))
    setYearDraft(String(year))
    setYearInvalid(false)
    onChange(new Date(year, month.getMonth(), 1))
  }

  return (
    <div>
      <button
        ref={pickerButtonRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={pickerOpen}
        onClick={() => {
          // Opens on the year shown, whatever was left typed last time.
          if (!pickerOpen) {
            setYearDraft(String(month.getFullYear()))
            setYearInvalid(false)
          }
          setPickerOpen(!pickerOpen)
        }}
        className="text-sm font-medium text-ink hover:text-accent"
      >
        {monthLabel(month)}
      </button>

      <Popover
        anchorRef={pickerButtonRef}
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        aria-label="Pick a month"
        title="Go to month"
        className="flex items-center gap-1.5 p-2 in-data-sheet:gap-2 in-data-sheet:px-4 in-data-sheet:pt-0 in-data-sheet:pb-4"
      >
        <Dropdown
          aria-label="Month"
          value={String(month.getMonth())}
          onChange={(value) => {
            onChange(new Date(month.getFullYear(), Number(value), 1))
            // A year left half typed gives way to the one shown.
            setYearDraft(String(month.getFullYear()))
            setYearInvalid(false)
          }}
          options={MONTH_OPTIONS}
          className="h-8 rounded-control bg-field shadow-field px-2 text-sm text-ink in-data-sheet:h-11 in-data-sheet:flex-1 in-data-sheet:px-3 in-data-sheet:text-base"
        />
        <div className="relative flex in-data-sheet:flex-1">
          <input
            aria-label="Year"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={4}
            value={yearDraft}
            onChange={(event) => {
              setYearDraft(event.target.value.replace(/\D/g, ''))
              setYearInvalid(false)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitYearDraft()
              else if (event.key === 'ArrowUp') {
                event.preventDefault()
                if (isValidYear(yearDraft)) stepYear(1)
              } else if (event.key === 'ArrowDown') {
                event.preventDefault()
                if (isValidYear(yearDraft)) stepYear(-1)
              }
            }}
            onBlur={commitYearDraft}
            className={[
              'h-8 w-20 rounded-control bg-field shadow-field py-0 pl-2 pr-6 text-sm text-ink outline-none pointer-coarse:text-base',
              'in-data-sheet:h-11 in-data-sheet:w-full in-data-sheet:pl-3',
              yearInvalid ? 'ring-1 ring-danger' : '',
            ].join(' ')}
          />
          <div className="absolute inset-y-0 right-1 flex flex-col justify-center">
            <button
              type="button"
              aria-label="Next year"
              tabIndex={-1}
              disabled={!isValidYear(yearDraft)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => stepYear(1)}
              // Wider and taller to a finger than it looks, each into its
              // own half.
              className="relative flex h-3.5 w-4 items-center in-data-sheet:h-5 in-data-sheet:w-7 justify-center text-ink-faint before:absolute before:-inset-x-2 before:-top-2 before:bottom-0 hover:text-ink disabled:pointer-events-none disabled:opacity-30"
            >
              <ChevronUpIcon className="size-3" />
            </button>
            <button
              type="button"
              aria-label="Previous year"
              tabIndex={-1}
              disabled={!isValidYear(yearDraft)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => stepYear(-1)}
              className="relative flex h-3.5 w-4 items-center in-data-sheet:h-5 in-data-sheet:w-7 justify-center text-ink-faint before:absolute before:-inset-x-2 before:top-0 before:-bottom-2 hover:text-ink disabled:pointer-events-none disabled:opacity-30"
            >
              <ChevronDownIcon className="size-3" />
            </button>
          </div>
        </div>
      </Popover>
    </div>
  )
}
