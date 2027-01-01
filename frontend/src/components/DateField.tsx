import { useId, useRef, useState, type FocusEvent, type KeyboardEvent, type RefObject } from 'react'

import { useMediaQuery } from '../hooks/useMediaQuery'
import { pad2, today } from '../lib/dates'
import { MONTH_ABBREVIATIONS } from '../lib/format'
import type { DateFormat } from '../types/auth'
import { usePreference } from '../queries/useSession'
import { DatePicker } from './DatePicker'
import { Dropdown } from './Dropdown'
import { CalendarIcon, InfoIcon, XIcon } from './icons'
import { Popover } from './Popover'

interface DateFieldProps {
  label: string
  /** yyyy-mm-dd, or empty for no date. */
  value: string
  onChange: (value: string) => void
  /** More about the field, behind an info icon beside its label: in a tooltip
   * rather than a line under the field, so that nothing below moves when it
   * appears or disappears. */
  info?: string
  /** Offers today's date as a one-tap "Today" chip while the field is
   * empty. Only ever a suggestion: nothing is set until it is tapped. */
  suggestToday?: boolean
  /** "TBD": there is no date to enter yet, rather than one not entered.
   * Shown in place of the date, which the field keeps meanwhile. */
  undated?: boolean
  /** Offers "TBD" in the date picker, and a way back from it. */
  onUndatedChange?: (undated: boolean) => void
}

type SegmentKind = 'd' | 'm' | 'y'

/** Which order day/month/year are typed in, and what separates them,
 * matching how the account's date format reads: "31 Dec 2023" is day, month,
 * year, with nothing but the gap between segments; the three numeric formats
 * are separated by slashes, in the order each one names. */
const SEGMENT_ORDER: Record<DateFormat, SegmentKind[]> = {
  long: ['d', 'm', 'y'],
  ymd: ['y', 'm', 'd'],
  dmy: ['d', 'm', 'y'],
  mdy: ['m', 'd', 'y'],
}

const SEPARATOR: Record<DateFormat, string> = { long: '', ymd: '/', dmy: '/', mdy: '/' }

const SEGMENT_LENGTH: Record<SegmentKind, number> = { d: 2, m: 2, y: 4 }
const SEGMENT_MAX: Record<SegmentKind, number> = { d: 31, m: 12, y: 9999 }

const MONTH_OPTIONS = MONTH_ABBREVIATIONS.map((abbr, index) => ({ value: pad2(index + 1), label: abbr }))

/**
 * A date field built from three plain text inputs that only take digits (day,
 * month, year, ordered to match the account's date format) rather than one
 * `<input type="date">`.
 *
 * A native date input was tried first, its own text hidden behind a span
 * showing the date in the chosen format instead: the browser always renders a
 * date input's text in the OS locale, format setting or not, so hiding it was
 * the only way to show anything else. But hiding it also hid the browser's own
 * highlight of the segment being typed, which made editing hard to follow. A
 * click also still followed the browser's own (locale) order of segments, not
 * this field's, so a click on what was shown as the day could start editing
 * the month. Three real inputs fix both at once: each carries the normal text
 * selection highlight on focus, and their left-to-right order is simply
 * whichever order they were rendered in.
 *
 * 'long' writes its month as a name ("Dec"), not a number, so its month
 * segment is a Dropdown of the same twelve abbreviations formatDate uses (see
 * MONTH_ABBREVIATIONS) instead of a text box: the only place this field's
 * three segments aren't all the same shape.
 *
 * The calendar icon opens DatePicker, the app's own month calendar, rather
 * than the browser's: a pick from it lands in the segments through `value`,
 * like any other change from outside.
 */
export function DateField({
  label,
  value,
  onChange,
  info,
  suggestToday = false,
  undated = false,
  onUndatedChange,
}: DateFieldProps) {
  const id = useId()
  // The last `info` there was, so that the icon can fade out with its text
  // rather than vanish the moment `info` goes. A field that has never had any
  // never renders the icon at all.
  const [lastInfo, setLastInfo] = useState(info)
  if (info && info !== lastInfo) setLastInfo(info)
  // The same for the Today button: mounted from the first time it is
  // offered, and from then on only faded in and out.
  const offeringToday = suggestToday && !value
  const [todayOffered, setTodayOffered] = useState(offeringToday)
  if (offeringToday && !todayOffered) setTodayOffered(true)
  const dateFormat = usePreference('date_format')
  const order = SEGMENT_ORDER[dateFormat]
  const separator = SEPARATOR[dateFormat]
  const monthIsName = dateFormat === 'long'

  const splitValue = (v: string) => (v ? (v.split('-') as [string, string, string]) : ['', '', ''])
  const [[initialYear, initialMonth, initialDay]] = useState(() => splitValue(value))
  const [day, setDay] = useState(initialDay)
  const [month, setMonth] = useState(initialMonth)
  const [year, setYear] = useState(initialYear)

  // Re-splits the segments whenever `value` changes: switching to another
  // game, the calendar picker, a discard. `syncedFrom` is the last value that
  // was split. A typed date comes back here through `value` too, but splitting
  // it gives the segments already shown: commit() (below) sends a value only
  // when all three are complete or all three are empty, never in the middle of
  // one. The initial split above already covers the very first render, so this
  // only ever fires for a later change.
  //
  // Done during render rather than in an effect (React's own documented way to
  // adjust state for a prop change), so the segments never paint a stale value
  // for a frame first.
  const [syncedFrom, setSyncedFrom] = useState(value)
  if (value !== syncedFrom) {
    setSyncedFrom(value)
    const [y, m, d] = splitValue(value)
    setYear(y)
    setMonth(m)
    setDay(d)
  }

  const dayRef = useRef<HTMLInputElement>(null)
  const monthRef = useRef<HTMLInputElement>(null)
  const monthSelectRef = useRef<HTMLButtonElement>(null)
  const yearRef = useRef<HTMLInputElement>(null)
  const fieldRef = useRef<HTMLDivElement>(null)
  const pickerButtonRef = useRef<HTMLButtonElement>(null)
  const [picking, setPicking] = useState(false)
  const refs: Record<SegmentKind, RefObject<HTMLInputElement | null>> = { d: dayRef, m: monthRef, y: yearRef }

  /** Writes a date out once all three segments are complete, or clears it
   * once all three are empty; a partial combination (typing the day, not
   * the month yet) commits nothing either way. A day past the end of its
   * month (31/02) is brought down to the month's last one. */
  function commit(next: Record<SegmentKind, string>) {
    if (next.d.length === 2 && next.m.length === 2 && next.y.length === 4) {
      const last = daysInMonth(Number(next.y), Number(next.m))
      const d = Number(next.d) > last ? String(last) : next.d
      if (d !== next.d) setDay(d)
      onChange(`${next.y}-${next.m}-${d}`)
    } else if (next.d === '' && next.m === '' && next.y === '') {
      onChange('')
    }
  }

  function focusSegment(kind: SegmentKind) {
    const el = kind === 'm' && monthIsName ? monthSelectRef.current : refs[kind].current
    el?.focus()
    if (el instanceof HTMLInputElement) el.select()
  }

  const SETTERS: Record<SegmentKind, (v: string) => void> = { d: setDay, m: setMonth, y: setYear }
  const VALUES: Record<SegmentKind, string> = { d: day, m: month, y: year }

  function handleSegmentInput(kind: SegmentKind, raw: string) {
    const digits = raw.replace(/\D/g, '').slice(0, SEGMENT_LENGTH[kind])
    SETTERS[kind](digits)

    const next = { d: day, m: month, y: year, [kind]: digits } as Record<SegmentKind, string>
    commit(next)

    // Auto-advance once a segment is as long as it can be, so typing a full
    // date never needs the mouse or a manual Tab.
    if (digits.length === SEGMENT_LENGTH[kind]) {
      const index = order.indexOf(kind)
      const clamped =
        kind === 'y' ? digits : String(Math.max(1, Math.min(SEGMENT_MAX[kind], Number(digits)))).padStart(2, '0')
      if (clamped !== digits) {
        SETTERS[kind](clamped)
        commit({ ...next, [kind]: clamped })
      }
      const nextKind = order[index + 1]
      if (nextKind) focusSegment(nextKind)
    }
  }

  function handleMonthNameChange(raw: string) {
    setMonth(raw)
    commit({ d: day, m: raw, y: year })
    const index = order.indexOf('m')
    const nextKind = order[index + 1]
    if (nextKind) focusSegment(nextKind)
  }

  /** Zero-pads a segment that has a single digit when it loses focus. Without
   * this, typing "3" and then tabbing or clicking away would leave it as "3",
   * which never satisfies commit()'s two-digit check (see above), so the date
   * would silently not be saved. Only day/month need this: year commits at
   * four digits and isn't padded.
   *
   * Reads the segment's value off the blur event itself rather than off
   * `VALUES[kind]`/component state: typing a segment's second digit calls
   * focusSegment() to auto-advance in the same tick, and that focus() call
   * fires this segment's blur *synchronously*, before React has re-rendered
   * with the just-typed digit, so the closure here still has the state from
   * before that keystroke, one digit short, and would wrongly treat a
   * completed two-digit segment ("12") as a lone "1" and pad it down to "01".
   * The DOM input's own value is never stale like that: the browser already
   * wrote the second keystroke into it before either the change or the blur
   * handler ran. */
  function handleSegmentBlur(kind: SegmentKind, event: FocusEvent<HTMLInputElement>) {
    if (kind === 'y') return
    const raw = event.currentTarget.value
    if (raw.length !== 1) return
    // A lone 0 is no day or month: it becomes 01, as 00 typed in full does.
    const padded = raw === '0' ? '01' : raw.padStart(2, '0')
    SETTERS[kind](padded)
    commit({ d: day, m: month, y: year, [kind]: padded })
  }

  function handleSegmentKeyDown(kind: SegmentKind) {
    return (event: KeyboardEvent<HTMLInputElement>) => {
      const index = order.indexOf(kind)
      if (event.key === 'Backspace' && VALUES[kind] === '' && index > 0) {
        focusSegment(order[index - 1])
      } else if (event.key === 'ArrowLeft' && index > 0) {
        event.preventDefault()
        focusSegment(order[index - 1])
      } else if (event.key === 'ArrowRight' && index < order.length - 1) {
        event.preventDefault()
        focusSegment(order[index + 1])
      }
    }
  }

  const PLACEHOLDER: Record<SegmentKind, string> = { d: 'DD', m: 'MM', y: 'YYYY' }
  // Wider on a touch screen, where the text is 16px (see Field).
  const WIDTH: Record<SegmentKind, string> = {
    d: 'w-6 pointer-coarse:w-7',
    m: 'w-6 pointer-coarse:w-7',
    y: 'w-10 pointer-coarse:w-12',
  }
  // The accessible name of each part is the field's label followed by the name
  // of the part. Without it, a screen reader would read out only the
  // placeholder ("DD").
  const SEGMENT_NAME: Record<SegmentKind, string> = { d: 'day', m: 'month', y: 'year' }
  // The TBD pill's tooltip says how it is pressed.
  const touch = useMediaQuery('(pointer: coarse)')

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <label htmlFor={id} className="text-[13px] font-medium text-ink-muted">
            {label}
          </label>
          {lastInfo && (
            <span
              tabIndex={0}
              role="img"
              aria-label={lastInfo}
              data-tooltip={lastInfo}
              // Hidden rather than unmounted, to fade. `invisible` takes it
              // out of reach of the pointer and the keyboard too, and only
              // once the fade is over, since visibility switches at the end
              // of a transition towards hidden. `starting:` fades it in the
              // first time too, when it mounts already shown.
              className={[
                'cursor-help rounded-full text-ink-faint transition-[opacity,visibility] duration-150 ease-out motion-reduce:transition-none starting:opacity-0',
                'focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:outline-none',
                info ? 'visible opacity-100' : 'invisible opacity-0',
              ].join(' ')}
            >
              <InfoIcon className="size-3.5" />
            </span>
          )}
        </div>
        {/* Beside the label rather than inside the field: two date fields
            share a row from 400px wide, where the segments and the calendar
            icon already fill the field. Styled like NewMark. Its padding makes
            it easier to tap, and a negative margin of the same size keeps the
            row from getting any taller than the label, which would put this
            field out of line with its neighbour. It fades like the info icon
            beside the label. */}
        {todayOffered && (
          <button
            type="button"
            onClick={() => onChange(today())}
            className={[
              '-m-1.5 rounded-control p-1.5 text-[10px] leading-none font-semibold tracking-wide text-accent uppercase',
              'transition-[color,opacity,visibility] duration-150 ease-out hover:text-accent-strong motion-reduce:transition-none starting:opacity-0',
              'focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:outline-none',
              offeringToday ? 'visible opacity-100' : 'invisible opacity-0',
            ].join(' ')}
            aria-label={`Set the ${label.toLowerCase()} to today`}
          >
            Today
          </button>
        )}
      </div>
      <div
        ref={fieldRef}
        className="relative flex h-9 items-center gap-1 rounded-control bg-field shadow-field pr-7 pl-2.5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40"
      >
        {undated ? (
          // A pill like those in the developer field. Pressing it removes TBD:
          // the date the field had comes back, ready to be typed over.
          <button
            type="button"
            onClick={() => {
              onUndatedChange?.(false)
              requestAnimationFrame(() => focusSegment(order[0]))
            }}
            className="group/tbd -ml-1 inline-flex items-center gap-1 rounded-[4px] bg-hover px-1.5 py-0.5 text-xs font-medium text-ink focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:outline-none"
            aria-label={`${label}: to be determined. Set a date`}
            data-tooltip={`To be determined. ${touch ? 'Tap' : 'Click'} to set a date`}
          >
            TBD
            <XIcon className="size-3 text-ink-faint transition-colors duration-75 group-hover/tbd:text-ink" />
          </button>
        ) : (
          order.map((kind, index) => (
            <span key={kind} className="flex items-center gap-1">
              {index > 0 && separator && <span className="text-sm text-ink-faint">{separator}</span>}

              {kind === 'm' && monthIsName ? (
                <Dropdown
                  id={kind === order[0] ? id : undefined}
                  ref={monthSelectRef}
                  aria-label={`${label}, month`}
                  value={month}
                  onChange={handleMonthNameChange}
                  options={MONTH_OPTIONS}
                  placeholder="MMM"
                  chevron={false}
                  className="w-9 text-sm text-ink"
                />
              ) : (
                <input
                  id={kind === order[0] ? id : undefined}
                  ref={refs[kind]}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder={PLACEHOLDER[kind]}
                  aria-label={`${label}, ${SEGMENT_NAME[kind]}`}
                  value={VALUES[kind]}
                  onChange={(event) => handleSegmentInput(kind, event.target.value)}
                  onFocus={(event) => event.currentTarget.select()}
                  onKeyDown={handleSegmentKeyDown(kind)}
                  onBlur={(event) => handleSegmentBlur(kind, event)}
                  className={[
                    WIDTH[kind],
                    'bg-transparent text-center text-sm text-ink outline-none placeholder:text-ink-faint disabled:opacity-50 pointer-coarse:text-base',
                  ].join(' ')}
                />
              )}
            </span>
          ))
        )}

        <button
          ref={pickerButtonRef}
          type="button"
          onClick={() => setPicking((open) => !open)}
          // A pixel above the middle: the calendar's body, which is what
          // the eye goes by, sits in the lower part of its box, and its
          // bottom then lines up with the digits' baseline.
          className="absolute top-1/2 right-2.5 -mt-px -translate-y-1/2 text-ink-faint transition-colors duration-75 enabled:hover:text-ink-muted disabled:opacity-50"
          aria-label={`Open the date picker for the ${label.toLowerCase()}`}
          data-tooltip="Pick a date"
          aria-haspopup="dialog"
          aria-expanded={picking}
        >
          <CalendarIcon className="size-3.5" />
        </button>
      </div>

      <Popover
        anchorRef={fieldRef}
        triggerRef={pickerButtonRef}
        open={picking}
        onClose={() => setPicking(false)}
        aria-label={`Pick the ${label.toLowerCase()}`}
        title={label}
      >
        <DatePicker
          value={undated ? '' : value}
          onPick={(next) => {
            setPicking(false)
            pickerButtonRef.current?.focus()
            onChange(next)
          }}
          undated={undated}
          onUndatedChange={
            onUndatedChange &&
            ((next) => {
              setPicking(false)
              pickerButtonRef.current?.focus()
              onUndatedChange(next)
            })
          }
        />
      </Popover>
    </div>
  )
}

/** How many days a month (1 to 12) has in a year. */
function daysInMonth(year: number, month: number): number {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}
