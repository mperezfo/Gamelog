import { useRef, useState, type ReactNode } from 'react'

import { usePreference } from '../queries/useSession'
import { today as todayKey } from '../lib/dates'
import { formatDate } from '../lib/format'
import { useFocusReturn } from '../hooks/useFocusReturn'
import { usePressToChoose } from '../hooks/usePressToChoose'
import { foldCase } from '../lib/fuzzy'
import { handleOptionKeys } from '../lib/optionKeys'
import {
  changesPlatform,
  defaultChoice,
  isEmpty,
  isLinkedToPlatform,
  orderPlatforms,
  platformName,
  recordName,
  resolve,
  resolvePlatform,
  type Choice,
  type IdentifyCurrent,
  type IdentifyResult,
} from '../lib/identify'
import type { Game } from '../types/game'
import type { Lookup } from '../types/lookup'
import type { CompanyMatch, GameCandidate, MatchTarget, PlatformMatch } from '../types/metadata'
import { Button } from './Button'
import { CountryFlag } from './CountryFlag'
import { Dropdown } from './Dropdown'
import { EasedHeight } from './EasedHeight'
import { Emoji } from './Emoji'
import { ChevronDownIcon, PlusIcon } from './icons'
import { InfoMark } from './Notice'
import { OptionRow, OptionSearch } from './OptionList'
import { Popover } from './Popover'
import { Reveal } from './Reveal'
import { Switch } from './Switch'

interface IdentifyConfirmProps {
  candidate: GameCandidate
  current: IdentifyCurrent
  /** Another game of the library linked to the same IGDB game, if any. */
  libraryGame?: Game
  onOpenGame: (game: Game) => void
  platforms: Lookup[]
  platformGames: ReadonlyMap<number, number>
  developers: Lookup[]
  publishers: Lookup[]
  onApply: (result: IdentifyResult) => void
  onCancel: () => void
}

/**
 * One section per field, each with a switch for whether IGDB's value goes in.
 * It starts on for a field that is empty and off for one that already has a
 * value, so that nothing set by hand is replaced without asking. Whatever
 * would be replaced is shown struck through, the same way a skipped company
 * is: struck through always means "goes away".
 */
export function IdentifyConfirm({
  candidate,
  current,
  libraryGame,
  onOpenGame,
  platforms,
  platformGames,
  developers,
  publishers,
  onApply,
  onCancel,
}: IdentifyConfirmProps) {
  const dateFormat = usePreference('date_format')
  const [developerChoices, setDeveloperChoices] = useState(() => candidate.developers.map(defaultChoice))
  const [publisherChoices, setPublisherChoices] = useState(() => candidate.publishers.map(defaultChoice))

  const igdbTitle = candidate.name.trim()
  const currentTitle = current.title.trim()
  // The form never has an empty title by the time Identify runs, so the
  // title is only ever replaced on request.
  const [applyTitle, setApplyTitle] = useState(false)

  // A game IGDB does not know the day of, and has not seen out yet, has
  // its release date TBD: rather than the end of the year or quarter IGDB
  // gives in place of a day, Identify offers that. Only for a game the form
  // has no past date for: the release date of a game already out is chosen
  // on purpose. On when IGDB has a year or quarter still to come, and the
  // form no date; off when IGDB knows nothing, which an old game can be.
  const igdbDay = candidate.release_date?.slice(0, 10) ?? ''
  const today = todayKey()
  const igdbUndated = !candidate.release_date_exact && (igdbDay === '' || igdbDay > today)
  const igdbDate = igdbUndated ? '' : igdbDay
  const offerTBD =
    igdbUndated && !current.releaseDateTBD && (current.releaseDate === '' || current.releaseDate > today)
  const [applyTBD, setApplyTBD] = useState(igdbDay !== '' && current.releaseDate === '')
  const [applyDate, setApplyDate] = useState(current.releaseDate === '')
  const [applyDevelopers, setApplyDevelopers] = useState(current.developers.length === 0)
  const [applyPublishers, setApplyPublishers] = useState(current.publishers.length === 0)

  // IGDB's platforms, the ones the library already has first, by how many
  // games it has on them: a game is likelier logged where most others are.
  const igdbPlatforms = orderPlatforms(candidate.platforms, platformGames)
  const [igdbPlatform, setIgdbPlatform] = useState<PlatformMatch | undefined>(
    () => igdbPlatforms.find((p) => p.match && p.match.id === current.platformId) ?? igdbPlatforms[0],
  )
  const [platformChoice, setPlatformChoice] = useState<Choice>(() => defaultChoice(igdbPlatform))
  const [applyPlatform, setApplyPlatform] = useState(current.platform === '')
  const platformResolution = igdbPlatform && resolvePlatform(igdbPlatform, platformChoice, platforms)

  const developerResolution = resolve(candidate.developers, developerChoices)
  const publisherResolution = resolve(candidate.publishers, publisherChoices)

  const result: IdentifyResult = {}
  // Picking a game is saying that this is the game, switches or not.
  if (candidate.igdb_id !== current.igdbId) {
    result.igdbId = candidate.igdb_id
    result.igdbName = candidate.name
  }
  if (applyTitle && igdbTitle && igdbTitle !== currentTitle) result.title = igdbTitle
  if (applyDate && igdbDate && igdbDate !== current.releaseDate) result.releaseDate = igdbDate
  if (offerTBD && applyTBD) result.releaseDateTBD = true
  if (applyPlatform && platformResolution && changesPlatform(platformResolution, current.platformId)) {
    result.platform = platformResolution
  }
  // Skipping every company applies nothing, rather than clearing the field.
  if (applyDevelopers && !isEmpty(developerResolution)) result.developers = developerResolution
  if (applyPublishers && !isEmpty(publisherResolution)) result.publishers = publisherResolution
  const changesSomething = Object.keys(result).length > 0
  const onlyLinks =
    result.igdbId !== undefined && Object.keys(result).every((key) => key === 'igdbId' || key === 'igdbName')

  const date = (value: string) => formatDate(value, dateFormat)

  return (
    <div className="flex flex-col gap-4">
      {/* Only said, never in the way: two entries for one IGDB game can be
          deliberate. Titles are never compared, since remakes, ports and
          sequels share them; the IGDB game is what tells. */}
      {libraryGame && (
        // The icon sets it apart from the fields below. No strip as on a
        // Notice: the panel is already the same tint.
        <p className="flex gap-1 text-[13px] text-ink-muted">
          <InfoMark />
          <span className="min-w-0">
            Already in the library as{' '}
            <button
              type="button"
              onClick={() => onOpenGame(libraryGame)}
              className="font-medium text-ink underline underline-offset-2"
            >
              “<Emoji value={libraryGame.title} />”
            </button>
          </span>
        </p>
      )}

      <InlineSection
        label="Title"
        // Nothing to decide when it is the same title already.
        toggle={igdbTitle !== currentTitle ? { checked: applyTitle, onChange: setApplyTitle } : undefined}
        current={currentTitle}
        next={igdbTitle}
      />

      {offerTBD ? (
        <InlineSection
          label="Release date"
          toggle={{ checked: applyTBD, onChange: setApplyTBD }}
          current={current.releaseDate && date(current.releaseDate)}
          next="TBD"
        />
      ) : (
        <InlineSection
          label="Release date"
          // Nothing to decide when IGDB has no date, or the same one.
          toggle={
            igdbDate && igdbDate !== current.releaseDate ? { checked: applyDate, onChange: setApplyDate } : undefined
          }
          current={current.releaseDateTBD ? 'TBD' : current.releaseDate && date(current.releaseDate)}
          next={igdbDate && date(igdbDate)}
        />
      )}

      <PlatformSection
        igdbPlatforms={igdbPlatforms}
        selected={igdbPlatform}
        onSelect={(platform) => {
          setIgdbPlatform(platform)
          setPlatformChoice(defaultChoice(platform))
        }}
        choice={platformChoice}
        onChoiceChange={setPlatformChoice}
        records={platforms}
        current={current.platform}
        // Struck through only when it would actually change.
        replaced={Boolean(platformResolution && changesPlatform(platformResolution, current.platformId, true))}
        apply={applyPlatform}
        onApplyChange={setApplyPlatform}
      />

      <CompanySection
        label="Developers"
        companies={candidate.developers}
        choices={developerChoices}
        onChoicesChange={setDeveloperChoices}
        records={developers}
        current={current.developers}
        apply={applyDevelopers}
        onApplyChange={setApplyDevelopers}
      />
      <CompanySection
        label="Publishers"
        companies={candidate.publishers}
        choices={publisherChoices}
        onChoicesChange={setPublisherChoices}
        records={publishers}
        current={current.publishers}
        apply={applyPublishers}
        onApplyChange={setApplyPublishers}
      />

      <div className="flex items-center gap-2">
        <Button variant="primary" disabled={!changesSomething} onClick={() => onApply(result)}>
          Apply
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
        {/* Otherwise an Apply with every switch off would seem to do
            nothing at all. */}
        {onlyLinks && <span className="min-w-0 text-xs text-ink-faint">Only links the game to IGDB</span>}
      </div>
    </div>
  )
}

interface ConfirmSectionProps {
  label: string
  /** The switch for whether IGDB's value goes in. Left out when there is
   * nothing to decide. */
  toggle?: { checked: boolean; onChange: (checked: boolean) => void }
  /** What the field keeps while the switch is off, shown next to the label
   * in place of the section's body. */
  kept?: string
  children: ReactNode
}

function ConfirmSection({ label, toggle, kept, children }: ConfirmSectionProps) {
  const open = toggle?.checked ?? true

  return (
    <div className="flex flex-col">
      <div className="flex h-5 items-baseline gap-3">
        <span className="shrink-0 text-[13px] font-medium text-ink-muted">{label}</span>
        <span
          className={[
            'min-w-0 flex-1 truncate text-sm text-ink transition-opacity duration-150',
            open ? 'opacity-0' : 'opacity-100',
          ].join(' ')}
          aria-hidden={open}
        >
          {/* Never empty: an empty span has no baseline of its own, and the
              header would line the label up on its bottom edge instead,
              lifting it above where it sits beside a value. A zero-width
              space keeps a line of text there either way. */}
          {kept || '​'}
        </span>
        {toggle && (
          <span className="self-center">
            <Switch checked={toggle.checked} onChange={toggle.onChange}>
              <span className="sr-only">Use IGDB’s {label.toLowerCase()}</span>
            </Switch>
          </span>
        )}
      </div>
      <Reveal open={open}>
        <div className="pt-1.5">{children}</div>
      </Reveal>
    </div>
  )
}

interface InlineSectionProps {
  label: string
  toggle?: { checked: boolean; onChange: (checked: boolean) => void }
  /** What the field holds now, already formatted; empty for nothing. */
  current: string
  /** IGDB's value, already formatted; empty when IGDB has none. */
  next: string
}

/**
 * A section whose value is a single line (the title, the release date): the
 * value sits next to its label, the replaced one struck through before the
 * new one, and only drops below the label when the two do not fit side by
 * side. The switch stays put in the top corner either way.
 */
function InlineSection({ label, toggle, current, next }: InlineSectionProps) {
  const replacing = toggle?.checked ?? false

  let value: ReactNode
  if (replacing) {
    // Short of room, only the struck-through value gives way: what is about
    // to go in matters more than what is about to go, which keeps just
    // enough of itself (3ch, past the gap) to show that something goes.
    value = (
      <>
        {current && <Replaced className="min-w-[3ch]">{current}</Replaced>}
        <span
          className={['truncate text-ink', current ? 'max-w-[calc(100%-3ch-0.5rem)] shrink-0' : 'min-w-0'].join(' ')}
        >
          {next}
        </span>
      </>
    )
  } else if (!next) {
    value = (
      <>
        {current && <span className="min-w-0 truncate text-ink">{current}</span>}
        <span className="shrink-0 text-ink-faint">Not on IGDB</span>
      </>
    )
  } else {
    value = current ? (
      <span className="min-w-0 truncate text-ink">{current}</span>
    ) : (
      <span className="text-ink-faint">—</span>
    )
  }

  return (
    // Inline flow around a floated switch rather than flex: the switch only
    // takes room from the first line, so a value that drops below the label
    // gets the full width of the line it lands on.
    <div className="leading-6">
      {toggle && (
        <span className="float-right ml-3 flex h-6 items-center">
          <Switch checked={toggle.checked} onChange={toggle.onChange}>
            <span className="sr-only">Use IGDB’s {label.toLowerCase()}</span>
          </Switch>
        </span>
      )}
      <span className="mr-3 text-[13px] font-medium text-ink-muted">{label}</span>
      {/* Keyed by what it shows, so that switching fades the new value in
          rather than swapping it in a single frame. */}
      <span
        key={replacing ? 'replacing' : 'keeping'}
        className="inline-flex max-w-full min-w-0 animate-appear items-baseline gap-2 align-baseline text-sm"
      >
        {value}
      </span>
    </div>
  )
}

function Muted({ children }: { children: ReactNode }) {
  return <p className="text-sm text-ink-faint">{children}</p>
}

/** A value the section would replace. */
function Replaced({ children, className = 'min-w-0' }: { children: ReactNode; className?: string }) {
  return <s className={`truncate text-ink-faint decoration-ink-faint ${className}`}>{children}</s>
}

interface PlatformSectionProps {
  igdbPlatforms: PlatformMatch[]
  selected: PlatformMatch | undefined
  onSelect: (platform: PlatformMatch) => void
  choice: Choice
  onChoiceChange: (choice: Choice) => void
  records: Lookup[]
  /** The form's platform, by name; empty for none. */
  current: string
  /** Whether the form's platform would be replaced. */
  replaced: boolean
  apply: boolean
  onApplyChange: (apply: boolean) => void
}

/**
 * The platform the game is logged on: one of IGDB's (a game only has one),
 * and where it goes in the library, laid out like a company's row with the
 * IGDB side picked rather than given.
 */
function PlatformSection({
  igdbPlatforms,
  selected,
  onSelect,
  choice,
  onChoiceChange,
  records,
  current,
  replaced,
  apply,
  onApplyChange,
}: PlatformSectionProps) {
  return (
    <ConfirmSection
      label="Platform"
      toggle={selected ? { checked: apply, onChange: onApplyChange } : undefined}
      kept={current || undefined}
    >
      {!selected ? (
        <Muted>Not on IGDB</Muted>
      ) : (
        <div className="flex flex-col gap-1.5">
          {current && replaced && (
            <p className="flex text-sm">
              <Replaced>{current}</Replaced>
            </p>
          )}
          {/* IGDB's side reads as plain text, like a company's name, and only
              the library's side is a field. The IGDB side takes no more room
              than its name. */}
          <div className="flex items-center gap-2">
            <div className="min-w-0">
              {igdbPlatforms.length === 1 ? (
                <span className="block truncate text-sm text-ink" data-tooltip={`${selected.name} on IGDB`}>
                  {selected.name}
                </span>
              ) : (
                <Dropdown
                  aria-label="Platform on IGDB"
                  value={String(selected.igdb_platform_id)}
                  onChange={(value) => {
                    const platform = igdbPlatforms.find((p) => String(p.igdb_platform_id) === value)
                    if (platform) onSelect(platform)
                  }}
                  options={igdbPlatforms.map((platform) => ({
                    value: String(platform.igdb_platform_id),
                    label: platform.name,
                  }))}
                  className="h-8 max-w-full rounded-control text-sm text-ink transition-colors duration-75 hover:text-ink-muted"
                />
              )}
            </div>
            <Leader />
            <RecordChoice
              // Remounted per IGDB platform, so that a search typed for one
              // does not linger for the next.
              key={selected.igdb_platform_id}
              match={selected.match}
              createName={platformName(selected)}
              isLinked={(id) =>
                isLinkedToPlatform(
                  records.find((r) => r.id === id),
                  selected,
                )
              }
              linkTitle="Will be linked to this IGDB platform when the game is saved"
              skippable={false}
              choice={choice}
              records={records}
              onChange={onChoiceChange}
            />
          </div>
        </div>
      )}
    </ConfirmSection>
  )
}

interface CompanySectionProps {
  label: string
  companies: CompanyMatch[]
  choices: Choice[]
  onChoicesChange: (choices: Choice[]) => void
  records: Lookup[]
  current: string[]
  apply: boolean
  onApplyChange: (apply: boolean) => void
}

function CompanySection({
  label,
  companies,
  choices,
  onChoicesChange,
  records,
  current,
  apply,
  onApplyChange,
}: CompanySectionProps) {
  const currentNames = current.join(', ')

  return (
    <ConfirmSection
      label={label}
      toggle={companies.length > 0 ? { checked: apply, onChange: onApplyChange } : undefined}
      kept={currentNames || undefined}
    >
      {companies.length === 0 ? (
        <Muted>Not on IGDB</Muted>
      ) : (
        <div className="flex flex-col gap-1.5">
          {currentNames && (
            <p className="flex text-sm">
              <Replaced>{currentNames}</Replaced>
            </p>
          )}
          <ul className="flex flex-col gap-1.5">
            {companies.map((company, index) => {
              const skipped = choices[index].kind === 'skip'
              return (
                <li key={company.igdb_company_id} className="flex items-center gap-2">
                  <span
                    className={[
                      'min-w-0 truncate text-sm transition-colors duration-150',
                      skipped ? 'text-ink-faint line-through decoration-ink-faint' : 'text-ink',
                    ].join(' ')}
                    data-tooltip={`${company.name} on IGDB`}
                  >
                    {company.name}
                  </span>
                  {company.country && <CountryFlag code={company.country} />}
                  <Leader />
                  <RecordChoice
                    match={company.match}
                    createName={recordName(company.name)}
                    isLinked={(id) => company.match?.reason === 'linked' && company.match.id === id}
                    linkTitle="Will be linked to this IGDB company when the game is saved"
                    choice={choices[index]}
                    records={records}
                    onChange={(choice) => onChoicesChange(choices.map((c, i) => (i === index ? choice : c)))}
                  />
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </ConfirmSection>
  )
}

interface RecordChoiceProps {
  /** The record IGDB's company or platform was matched to, if any. */
  match: MatchTarget | null
  /** What a new record would be called. */
  createName: string
  /** Whether a record is linked to this IGDB company or platform already. */
  isLinked: (id: number) => boolean
  /** What the `link` mark says on hover. */
  linkTitle: string
  /** Whether Skip is on offer: it is for a company, one of several, but not
   * for a platform, which its section's switch already leaves out. */
  skippable?: boolean
  choice: Choice
  records: Lookup[]
  onChange: (choice: Choice) => void
}

/**
 * Where one company or platform goes: a record of the library (the one it
 * was matched to comes first), a new record named as on IGDB, or nowhere.
 * Searchable, since a library's developers can run into the hundreds (see
 * MultiSelectDropdown).
 */
function RecordChoice({
  match,
  createName,
  isLinked,
  linkTitle,
  skippable = true,
  choice,
  records,
  onChange,
}: RecordChoiceProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const triggerRef = useRef<HTMLButtonElement>(null)

  const returnFocus = useFocusReturn(open)

  function close(refocus = false) {
    setOpen(false)
    setQuery('')
    if (refocus) returnFocus(triggerRef.current)
  }

  const { panelRef, triggerProps: pressProps } = usePressToChoose({ open, onOpen: () => setOpen(true), onClose: close })

  const matchId = match?.id
  const foldedQuery = foldCase(query.trim())
  const ordered = [...records.filter((r) => r.id === matchId), ...records.filter((r) => r.id !== matchId)]
  const filtered = ordered.filter((record) => foldCase(record.name).includes(foldedQuery))

  // `byKeyboard` as in Dropdown: only then does focus go back.
  function pick(next: Choice, byKeyboard: boolean) {
    onChange(next)
    close(byKeyboard)
  }

  // The trigger never repeats IGDB's name, already on the left: it only
  // says where it goes.
  let label: ReactNode
  if (choice.kind === 'existing') {
    // A record not yet linked to this IGDB company or platform gets linked
    // on save, which is worth saying; one already linked to it is simply the
    // record.
    const linking = !isLinked(choice.id)
    label = (
      <span className="flex min-w-0 items-baseline gap-1.5">
        <span className="truncate">
          <Emoji value={records.find((r) => r.id === choice.id)?.name ?? match?.name ?? ''} />
        </span>
        {linking && <LinkMark title={linkTitle}>link</LinkMark>}
      </span>
    )
  } else if (choice.kind === 'create') {
    label = (
      <>
        <PlusIcon className="size-3.5 shrink-0 text-accent" />
        <span className="truncate">Create new</span>
      </>
    )
  } else {
    label = <span className="truncate text-ink-faint">Skip</span>
  }

  const isSelected = (next: Choice) =>
    next.kind === choice.kind && (next.kind !== 'existing' || (choice.kind === 'existing' && next.id === choice.id))

  return (
    <div className="w-36 shrink-0 sm:w-52">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        {...pressProps}
        className="group/trigger flex h-8 w-full items-center gap-1.5 rounded-control bg-surface px-2.5 text-left text-sm text-ink"
      >
        <span className="flex min-w-0 flex-1 items-center gap-1.5">{label}</span>
        <ChevronDownIcon className="size-3.5 shrink-0 text-ink-faint transition-colors duration-75 group-hover/trigger:text-ink" />
      </button>

      <Popover
        ref={panelRef}
        anchorRef={triggerRef}
        open={open}
        onClose={close}
        onKeyDown={handleOptionKeys}
        placement="bottom-end"
        aria-label="Where it goes in the library"
        title="Where it goes in the library"
        className="w-56 overflow-hidden"
      >
        <OptionSearch value={query} onChange={(event) => setQuery(event.target.value)} />
        <EasedHeight>
          <div className="max-h-52 overflow-y-auto p-1 in-data-sheet:max-h-sheet-list">
            <OptionRow
              fixed
              tabIndex={-1}
              label={`Create “${createName}”`}
              icon={<PlusIcon className="size-3.5 shrink-0 text-accent" />}
              active={isSelected({ kind: 'create' })}
              onClick={(event) => pick({ kind: 'create' }, event.detail === 0)}
            />
            {skippable && (
              <OptionRow
                fixed
                tabIndex={-1}
                label="Skip"
                active={isSelected({ kind: 'skip' })}
                onClick={(event) => pick({ kind: 'skip' }, event.detail === 0)}
              />
            )}
            {filtered.length > 0 && <div className="mx-1 my-1 border-t border-line" />}
            {filtered.map((record) => (
              <OptionRow
                key={record.id}
                tabIndex={-1}
                label={record.name}
                active={isSelected({ kind: 'existing', id: record.id })}
                onClick={(event) => pick({ kind: 'existing', id: record.id }, event.detail === 0)}
              />
            ))}
          </div>
        </EasedHeight>
      </Popover>
    </div>
  )
}

/**
 * The dotted line from what IGDB says to where it goes in the library, the
 * way a table of contents leads from a chapter to its page: it reads as
 * "this one is that one" without a word, and fills the gap between the two
 * sides whatever their widths. At least a few dots long, so that it never
 * disappears next to a long name.
 */
function Leader() {
  return <span aria-hidden="true" className="min-w-4 flex-1 self-center border-t-2 border-dotted border-line-strong" />
}

/** A small accent word next to a name, about its link to IGDB. */
export function LinkMark({ title, children }: { title: string; children: ReactNode }) {
  return (
    // On the baseline its capitals are shorter than the name's and read as
    // sitting low; lifted by a pixel (measured), they centre on the name's
    // capitals instead.
    <span
      data-tooltip={title}
      className="relative -top-[1px] shrink-0 text-[10px] leading-none font-semibold tracking-wide text-accent uppercase"
    >
      {children}
    </span>
  )
}
