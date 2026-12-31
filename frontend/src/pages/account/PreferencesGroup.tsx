import { Link } from 'react-router-dom'

import { COMMANDS } from '../../commands/catalogue'
import { keyText } from '../../commands/keys'
import { Section } from '../../components/Section'
import { Select } from '../../components/Select'
import { Switch } from '../../components/Switch'
import { ThemeSwitch } from '../../components/ThemeSwitch'
import { SortDirectionIcon } from '../../components/icons'
import { usePhone } from '../../hooks/usePhone'
import { usePreference, useUpdatePreferences } from '../../queries/useSession'
import { DATE_FORMAT_OPTIONS } from '../../lib/format'
import {
  GAMES_SORT_FIELDS,
  SEARCH_KINDS,
  type CalendarView,
  type GamesSort,
  type GamesView,
  type PhoneGamesView,
  type SearchKind,
  type SortDir,
} from '../../types/auth'
import { useThemeChoice } from '../../theme/themeContext'

const PHONE_GAMES_VIEW_OPTIONS: { value: PhoneGamesView; label: string }[] = [
  { value: 'grid', label: 'Grid' },
  { value: 'sections', label: 'Sections' },
]

const GAMES_VIEW_OPTIONS: { value: GamesView; label: string }[] = [
  { value: 'table', label: 'Table' },
  ...PHONE_GAMES_VIEW_OPTIONS,
]

const CALENDAR_VIEW_OPTIONS: { value: CalendarView; label: string }[] = [
  { value: 'release', label: 'Release dates' },
  { value: 'logged', label: 'Logged dates' },
]

/** The view the Games page opens in: a phone has its own. The field shows
 * the one for this device, and its list has the other's too. */
function DefaultViewField() {
  const phone = usePhone()
  const updatePreferences = useUpdatePreferences()
  const onComputer = {
    value: usePreference('games_view'),
    onChange: (next: GamesView) => updatePreferences.mutate({ games_view: next }),
    options: GAMES_VIEW_OPTIONS,
  }
  const onPhone = {
    value: usePreference('games_view_phone'),
    onChange: (next: PhoneGamesView) => updatePreferences.mutate({ games_view_phone: next }),
    options: PHONE_GAMES_VIEW_OPTIONS,
  }
  const field = { label: 'Default Games view', className: 'w-auto' }

  return phone ? (
    <Select {...field} {...onPhone} second={{ title: 'On a computer', ...onComputer }} />
  ) : (
    <Select {...field} {...onComputer} second={{ title: 'On a phone', ...onPhone }} />
  )
}

/** The order the Games page opens in: a field, and beside it the button
 * that turns it around, drawn as the direction itself so that it does not
 * read as another dropdown. Another field
 * starts in its own first direction, as picking it on the page does. */
function DefaultSortField({
  field,
  dir,
  onChange,
}: {
  field: GamesSort
  dir: SortDir
  onChange: (sort: { games_sort?: GamesSort; games_sort_dir: SortDir }) => void
}) {
  const desc = dir === 'desc'

  return (
    <div className="flex items-end gap-1.5">
      <Select
        label="Default Games order"
        value={field}
        onChange={(next) =>
          onChange({
            games_sort: next,
            games_sort_dir: GAMES_SORT_FIELDS.find(({ value }) => value === next)?.descFirst ? 'desc' : 'asc',
          })
        }
        options={GAMES_SORT_FIELDS}
        className="w-auto"
      />
      <button
        type="button"
        onClick={() => onChange({ games_sort_dir: desc ? 'asc' : 'desc' })}
        aria-label={desc ? 'Descending: sort ascending' : 'Ascending: sort descending'}
        data-tooltip={desc ? 'Descending' : 'Ascending'}
        className="flex size-9 shrink-0 items-center justify-center rounded-control bg-field text-ink-muted shadow-field transition-colors duration-75 hover:text-ink"
      >
        <SortDirectionIcon desc={desc} className="size-4" />
      </button>
    </div>
  )
}

/** Which kinds the global search looks through, as toggles: the account
 * stores the ones left out, and the last one still on cannot be turned
 * off, so that the search box always searches something. */
function SearchKindsField({ hidden, onChange }: { hidden: SearchKind[]; onChange: (hidden: SearchKind[]) => void }) {
  const shownCount = SEARCH_KINDS.length - hidden.length

  return (
    <div role="group" aria-label="Kinds of result to include in the search" className="flex flex-wrap gap-1.5">
      {SEARCH_KINDS.map(({ value, label }) => {
        const shown = !hidden.includes(value)
        const last = shown && shownCount === 1
        return (
          <button
            key={value}
            type="button"
            aria-pressed={shown}
            disabled={last}
            data-tooltip={last ? 'At least one must stay on' : undefined}
            onClick={() => onChange(shown ? [...hidden, value] : hidden.filter((kind) => kind !== value))}
            className={[
              'inline-flex items-center rounded-control px-2 py-1 text-xs font-medium transition-colors duration-75',
              shown
                ? 'bg-accent text-accent-ink disabled:cursor-default'
                : 'bg-sunken text-ink-muted enabled:hover:bg-hover enabled:hover:text-ink disabled:opacity-50',
            ].join(' ')}
          >
            {label}
          </button>
        )
      })}
    </div>
  )
}

/** How the application looks and opens, what the search looks through, and
 * whether the single-key shortcuts work: all of it travels with the account. */
export function PreferencesGroup() {
  const { theme, setTheme } = useThemeChoice()
  const updatePreferences = useUpdatePreferences()
  // Through their defaults, for an account cached before a setting existed.
  const dateFormat = usePreference('date_format')
  const gamesSort = usePreference('games_sort')
  const gamesSortDir = usePreference('games_sort_dir')
  const calendarView = usePreference('calendar_view')
  const searchHidden = usePreference('search_hidden')
  const keyboardShortcuts = usePreference('keyboard_shortcuts')
  const vimKeys = usePreference('vim_keys')

  return (
    <>
      <Section
        title="Appearance"
        description="These settings are saved to the account and apply on every device. The Games view can be different on a phone."
      >
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-ink-muted">Theme</span>
            <ThemeSwitch theme={theme} onChange={setTheme} />
          </div>
          <Select
            label="Date format"
            value={dateFormat}
            onChange={(next) => updatePreferences.mutate({ date_format: next })}
            options={DATE_FORMAT_OPTIONS}
            className="w-auto"
          />
          <DefaultViewField />
          <DefaultSortField
            field={gamesSort}
            dir={gamesSortDir}
            onChange={(sort) => updatePreferences.mutate(sort)}
          />
          <Select
            label="Default calendar view"
            value={calendarView}
            onChange={(next) => updatePreferences.mutate({ calendar_view: next })}
            options={CALENDAR_VIEW_OPTIONS}
            className="w-auto"
          />
        </div>
      </Section>

      <Section
        title="Search"
        description="Choose what a search of the whole library includes. The choice is saved to the account, like the other settings."
      >
        <SearchKindsField
          hidden={searchHidden}
          onChange={(hidden) => updatePreferences.mutate({ search_hidden: hidden })}
        />
      </Section>

      <Section
        title="Keyboard shortcuts"
        description={
          <>
            Single-key shortcuts, such as {keyText(COMMANDS.newGame.keys)} to add a game or{' '}
            {keyText(COMMANDS.search.keys)} to search. They work anywhere except in text fields.{' '}
            {keyText(COMMANDS.palette.keys)}, {keyText(COMMANDS.saveGame.keys)}, Esc, the arrow keys and Enter always
            work.{' '}
            {/* Every shortcut, in the guide: the list is kept there only. */}
            <Link to="/account/guide#shortcuts" className="whitespace-nowrap text-accent hover:underline">
              More
            </Link>
          </>
        }
      >
        {/* Its state beside it, the section's title above naming it. */}
        <Switch
          checked={keyboardShortcuts === 'on'}
          onChange={(on) => updatePreferences.mutate({ keyboard_shortcuts: on ? 'on' : 'off' })}
          aria-label="Keyboard shortcuts"
        >
          {keyboardShortcuts === 'on' ? 'On' : 'Off'}
        </Switch>
        {/* Single keys too, so they come and go with the rest. */}
        {keyboardShortcuts === 'on' && (
          <div className="mt-4 flex flex-col gap-1">
            <Switch checked={vimKeys === 'on'} onChange={(on) => updatePreferences.mutate({ vim_keys: on ? 'on' : 'off' })}>
              Vim-like keys
            </Switch>
            <p className="text-xs text-ink-faint">H, J, K and L work as the arrow keys. The guide lists the rest.</p>
          </div>
        )}
      </Section>
    </>
  )
}
