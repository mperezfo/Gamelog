import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'

import { BarButton } from '../components/BarButton'
import { Button } from '../components/Button'
import { CountryFlag } from '../components/CountryFlag'
import { DiscardPrompt } from '../components/DiscardPrompt'
import { HighlightMatch } from '../components/HighlightMatch'
import { IgdbLinks } from '../components/IgdbLinks'
import { igdbLinksOf } from '../lib/igdbLinks'
import { LookupForm } from '../components/LookupForm'
import { Empty } from '../components/Empty'
import { PencilIcon, PlusIcon, SlidersIcon, TrashIcon } from '../components/icons'
import { SearchBox } from '../components/SearchBox'
import { RowActions } from '../components/RowActions'
import { LookupIcon } from '../components/LookupIcon'
import { Loading } from '../components/Loading'
import { ErrorNotice } from '../components/Notice'
import { OptionRow } from '../components/OptionList'
import { PageContainer } from '../components/PageContainer'
import { PageHeader, PhoneHeader } from '../components/PageHeader'
import { PlatformBadge } from '../components/PlatformBadge'
import { Popover } from '../components/Popover'
import { SegmentedControl, type SegmentedOption } from '../components/SegmentedControl'
import { useUnsavedChangesContext } from '../hooks/unsavedChanges'
import { useArrowSelection } from '../hooks/useArrowSelection'
import { useConsoleSummary } from '../hooks/useConsoleSummary'
import { usePageSearch } from '../hooks/usePageSearch'
import { useSearchText } from '../hooks/useSearchText'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useFilterParams } from '../hooks/useFilterParams'
import { useNearItems } from '../hooks/useNearItems'
import { useOpening } from '../hooks/useOpening'
import { useGames } from '../queries/useGames'
import { useDeleteLookup, useLookups } from '../queries/useLookups'
import { useOffline } from '../queries/useOffline'
import { useSectionLink } from '../hooks/useSectionLink'
import { useReloadScroll } from '../hooks/useReloadScroll'
import { useTopBar } from '../hooks/useTopBar'
import { COMMANDS } from '../commands/catalogue'
import { useCommand, useCommands, useKeyHint } from '../commands/registry'
import { countryName } from '../lib/countries'
import { fuzzyMatch } from '../lib/fuzzy'
import { compareNames } from '../lib/gameSort'
import { focusAtEnd } from '../lib/keyboard'
import { showFailure } from '../lib/notice'
import type { Game } from '../types/game'
import { COUNTRY_FILTER_PARAM, isCompanyKind, KIND_NOUN, lookupGamesPath, seeGamesOf, type Lookup, type LookupKind } from '../types/lookup'
import { MenuLink } from '../components/MenuLink'

type SortMode = 'count' | 'name'

const SORT_OPTIONS: SegmentedOption<SortMode>[] = [
  { value: 'count', label: 'Count', tooltip: 'Sort by number of games' },
  { value: 'name', label: 'Name', tooltip: 'Sort alphabetically' },
]

/** The same with a line each to say it in. */
const PHONE_SORT_OPTIONS: { value: SortMode; label: string }[] = [
  { value: 'count', label: 'Most games first' },
  { value: 'name', label: 'Name' },
]

/** Which form is open: a record's, by id (the record itself is replaced
 * whenever the list is refetched), the create form's, or none. */
function formKey(editing: Lookup | 'new' | null): number | 'new' | null {
  return editing === 'new' ? 'new' : (editing?.id ?? null)
}

interface LookupPageProps {
  kind: LookupKind
  title: string
}

/** The ids a game carries for one kind (a platform is a single id, the
 * other three are lists), normalised to an array so both shapes can be
 * counted the same way. */
function idsOf(kind: LookupKind, game: Game): number[] {
  switch (kind) {
    case 'genres':
      return (game.genres ?? []).map((g) => g.id)
    case 'developers':
      return (game.developers ?? []).map((d) => d.id)
    case 'publishers':
      return (game.publishers ?? []).map((p) => p.id)
    case 'platforms':
      return game.platform_id != null ? [game.platform_id] : []
  }
}

/**
 * The table page shared by genres, developers, publishers and platforms: they
 * are the same id/name/icon shape, so one page parametrised by `kind` covers
 * all four rather than four near-identical files.
 */
export function LookupPage({ kind, title }: LookupPageProps) {
  useDocumentTitle(title)
  const phone = useTopBar() !== null
  const list = useLookups(kind)
  const games = useGames()
  const offline = useOffline()
  const opening = useOpening()
  const [editing, setEditing] = useState<Lookup | 'new' | null>(null)
  // A form is a sheet on a phone, and in the page otherwise. One or the other
  // from opening until it is closed, even if the phone turns.
  const [inSheet, setInSheet] = useState(phone)
  if (!editing && inSheet !== phone) setInSheet(phone)
  // Whether the open form holds changes, and the form to open instead (or
  // none, for Cancel) while it asks whether to discard them.
  const [dirty, setDirty] = useState(false)
  const [pending, setPending] = useState<{ next: Lookup | 'new' | null } | null>(null)

  // Opens another form, or closes the open one, asking first only when its
  // changes would be lost, the way the game panel's close does. Asked once:
  // the answer comes before any other switch.
  function switchTo(next: Lookup | 'new' | null) {
    if (pending || formKey(next) === formKey(editing)) return
    if (dirty) setPending({ next })
    else setEditing(next)
  }

  function discard() {
    if (!pending) return
    setEditing(pending.next)
    setPending(null)
  }

  const prompt = pending && <DiscardPrompt onDiscard={discard} onKeep={() => setPending(null)} />

  // The commands written for any of the four name this one's kind.
  const noun = { one: KIND_NOUN[kind], many: title.toLowerCase() }
  // N opens the create form, unless a form is open already.
  useCommand(COMMANDS.newEntry, { run: () => setEditing('new'), enabled: !offline && editing === null, noun })
  const newEntryKey = useKeyHint(COMMANDS.newEntry)
  // Kept in the URL, same as GamesPage's own sort: a link built or bookmarked
  // with one of these open reproduces the same order, and each of the four
  // routes this page serves (genres, developers, publishers, platforms) gets
  // its own independent `?sort=` since they're separate paths.
  //
  // An explicit click always writes its mode out in full (`?sort=count`
  // included) rather than treating "count" as the unwritten default the
  // way most filters here do. Only the truly unvisited state (no `sort` at
  // all) falls back to count; once a link carries `?sort=count`, it keeps
  // meaning count even if a future change picks a different default.
  const [filters, setFilter] = useFilterParams({ sort: '', q: '' })
  const sortMode: SortMode = filters.sort === 'name' ? 'name' : 'count'
  const setSortMode = (mode: SortMode) => setFilter('sort', mode)
  useCommands([
    { command: COMMANDS.sortByName, run: () => setSortMode('name'), enabled: sortMode !== 'name' },
    { command: COMMANDS.sortByCount, run: () => setSortMode('count'), enabled: sortMode !== 'count' },
  ])

  const search = useSearchText(filters.q, (q) => setFilter('q', q, true))
  const debouncedSearch = search.debounced
  const pageRef = useRef<HTMLDivElement>(null)
  const phoneSearch = usePageSearch({
    label: `Search ${noun.many}`,
    text: search.text,
    setText: search.setText,
    shown: debouncedSearch,
    scroller: () => pageRef.current?.closest('main'),
  })
  // / puts the cursor in the search box, as on the Games page.
  const searchRef = useRef<HTMLDivElement>(null)
  useCommand(COMMANDS.searchList, {
    run: () => (phone ? phoneSearch.open() : focusAtEnd(searchRef.current?.querySelector('input'))),
    noun,
  })
  const searchKey = useKeyHint(COMMANDS.searchList)

  // How many of the signed-in account's own games carry each entry. Both the
  // list and the games it is tallied against are already this account's own
  // (see the backend's LookupRepository).
  const counts = useMemo(() => {
    const tally = new Map<number, number>()
    for (const game of games.data ?? []) {
      for (const id of idsOf(kind, game)) {
        tally.set(id, (tally.get(id) ?? 0) + 1)
      }
    }
    return tally
  }, [games.data, kind])

  const sorted = useMemo(() => {
    const more = (a: Lookup, b: Lookup) => (sortMode === 'count' ? (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) : 0)
    return [...(list.data ?? [])].sort((a, b) => more(a, b) || compareNames(a.name, b.name))
  }, [list.data, sortMode, counts])

  // What the search matched in each name, to draw it bold. While there is a
  // search the list is ranked by how well each name matches it (the name
  // starting with it first, see fuzzyMatch), and the chosen sort only breaks
  // ties: otherwise a weak match with more games would come before the
  // obvious one. The row being edited stays whatever is typed, so a search
  // never takes a form out from under its changes, unless it is in a sheet.
  const shown = useMemo(() => {
    const out: { item: Lookup; indices: number[]; score: number }[] = []
    for (const item of sorted) {
      const match = fuzzyMatch(debouncedSearch, item.name)
      if (match) out.push({ item, indices: match.indices, score: match.score })
      else if (!inSheet && formKey(editing) === item.id) out.push({ item, indices: [], score: -Infinity })
    }
    // A stable sort: equal scores keep the sorted order.
    if (debouncedSearch.trim()) out.sort((a, b) => b.score - a.score)
    return out
  }, [sorted, debouncedSearch, editing, inSheet])

  const searching = debouncedSearch.trim()
  useConsoleSummary(
    list.data && games.data ? `${kind} ${searching}` : null,
    `Showing ${kind}`,
    searching
      ? { count: shown.length, total: sorted.length, search: searching }
      : { count: sorted.length, unused: sorted.filter((item) => !counts.get(item.id)).length },
  )

  // The page scrolls the shell's own `main` (see AppShell), found from
  // inside it. The order of the list depends on the games as well, when it
  // is by count.
  useReloadScroll(() => pageRef.current?.closest('main'), list.data != null && games.data != null)

  // The arrow keys move through the list.
  const listRef = useRef<HTMLElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  // The same function every time, or both would be empty for a moment in
  // each render, such as when a row's form takes focus.
  const setList = useCallback((node: HTMLElement | null) => {
    listRef.current = node
    mainRef.current = node?.closest('main') ?? null
  }, [])
  useArrowSelection({
    items: listRef,
    scroller: mainRef,
    search: searchRef,
    settled: search.text === debouncedSearch,
    isList: true,
  })

  const form = editing && (
    <LookupForm
      key={formKey(editing)}
      kind={kind}
      item={editing === 'new' ? undefined : editing}
      onDone={() => setEditing(null)}
      onCancel={() => switchTo(null)}
      onDirtyChange={setDirty}
      prompt={prompt}
      inSheet={inSheet}
    />
  )
  const formTitle = `${editing === 'new' ? 'New' : 'Edit'} ${noun.one}`

  return (
    <PageContainer ref={pageRef}>
      {phone ? (
        <PhoneHeader title={title} search={phoneSearch}>
          <OrderButton value={sortMode} onChange={setSortMode} />
        </PhoneHeader>
      ) : (
        <>
          <PageHeader title={title} className="mb-3">
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium text-ink-faint select-none">Sort by</span>
                <SegmentedControl
                  aria-label="Sort by"
                  options={SORT_OPTIONS}
                  value={sortMode}
                  onChange={setSortMode}
                  className="h-8"
                />
              </div>
              <Button
                variant="primary"
                onClick={() => switchTo('new')}
                disabled={offline}
                data-tooltip={`Create a ${KIND_NOUN[kind]}`}
                {...newEntryKey}
              >
                <PlusIcon className="-ml-0.75 size-4" />
                New
              </Button>
            </div>
          </PageHeader>

          {/* Kept in reach at the top of a long list as it scrolls. */}
          <div className="sticky top-0 z-10 -mx-(--page-pad) mb-3 bg-canvas px-(--page-pad) py-2">
            <SearchBox
              ref={searchRef}
              label={`Search ${noun.many}`}
              value={search.text}
              onChange={search.setText}
              aria-keyshortcuts={searchKey['aria-keyshortcuts']}
              className="w-64"
            />
          </div>
        </>
      )}

      <Popover
        anchorRef={pageRef}
        open={inSheet && editing !== null}
        onClose={() => switchTo(null)}
        aria-label={formTitle}
        title={formTitle}
      >
        {form}
      </Popover>

      {!offline && <ErrorNotice error={list.error} />}
      {list.isPending && <Loading />}

      {!inSheet && editing === 'new' && (
        <div className="form-card mb-4 rounded-control border border-line p-4">{form}</div>
      )}

      {list.data?.length === 0 && <Empty centred>Nothing here yet.</Empty>}
      {list.data && list.data.length > 0 && shown.length === 0 && (
        <Empty search centred>
          No {title.toLowerCase()} match “{debouncedSearch.trim()}”.
        </Empty>
      )}
      {shown.length > 0 && (
        <LookupList
          ref={setList}
          kind={kind}
          shown={shown}
          counts={counts}
          onEdit={switchTo}
          form={inSheet ? null : form}
          formId={inSheet ? null : formKey(editing)}
          opening={opening}
        />
      )}
    </PageContainer>
  )
}

/** The order of the list, in a phone's top bar. */
function OrderButton({ value, onChange }: { value: SortMode; onChange: (mode: SortMode) => void }) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  return (
    <>
      <BarButton ref={buttonRef} aria-label="Order" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <SlidersIcon className="size-5.5" />
      </BarButton>
      <Popover anchorRef={buttonRef} open={open} onClose={() => setOpen(false)} aria-label="Order" title="Order" className="p-1 pt-0 pb-2">
        {PHONE_SORT_OPTIONS.map((option) => (
          <OptionRow
            key={option.value}
            label={option.label}
            active={option.value === value}
            onClick={() => {
              onChange(option.value)
              setOpen(false)
            }}
          />
        ))}
      </Popover>
    </>
  )
}

/** A row, in pixels: the height of its buttons and the room around them. */
const ROW_HEIGHT = 53

interface Shown {
  item: Lookup
  /** Characters of the name the search matched. */
  indices: number[]
}

/** The list itself. On its own, so that scrolling, which draws whole the rows
 * near the screen (see useNearItems), draws nothing else of the page. */
function LookupList({
  ref,
  kind,
  shown,
  counts,
  onEdit,
  form,
  formId,
  opening,
}: {
  ref: (list: HTMLElement | null) => void
  kind: LookupKind
  shown: Shown[]
  counts: Map<number, number>
  onEdit: (item: Lookup) => void
  /** The form that takes the place of the row it edits, and that row's id. */
  form: ReactNode
  formId: number | 'new' | null
  /** See useOpening. */
  opening: boolean
}) {
  const count = opening ? Math.ceil(window.innerHeight / ROW_HEIGHT) : Infinity
  const ownRef = useRef<HTMLUListElement>(null)
  const isNear = useNearItems(ownRef, shown, count)
  const setList = useCallback(
    (list: HTMLUListElement | null) => {
      ownRef.current = list
      ref(list)
    },
    [ref],
  )
  return (
    <ul ref={setList} data-arrows="list" className="flex flex-col">
      {shown.slice(0, count).map(({ item, indices }, index) =>
        formId === item.id ? (
          <li key={item.id} className="border-b border-line py-3 last:border-0">
            {form}
          </li>
        ) : (
          <LookupRow
            key={item.id}
            kind={kind}
            item={item}
            highlight={indices}
            count={counts.get(item.id) ?? 0}
            onEdit={() => onEdit(item)}
            near={isNear(index)}
          />
        ),
      )}
    </ul>
  )
}

interface LookupRowProps {
  kind: LookupKind
  item: Lookup
  /** Characters of the name the search matched. */
  highlight: number[]
  count: number
  onEdit: () => void
}

/** `near` is false for a row far from the screen: its name and its count
 * alone, in the same room. */
function LookupRow({ near, ...row }: LookupRowProps & { near: boolean }) {
  const { kind, item, highlight, count } = row
  const igdb = igdbLinksOf(kind, item)
  const links = near && igdb.ids.length > 0 && <IgdbLinks links={igdb} />
  const navigate = useNavigate()
  // A form open in another row may hold changes.
  const unsaved = useUnsavedChangesContext()
  const { guardLeave } = useSectionLink()
  const gamesPath = lookupGamesPath(kind, item)
  const countryPath = isCompanyKind(kind) ? `/games?${COUNTRY_FILTER_PARAM[kind]}=${item.country}` : ''

  return (
    <li
      // Selected with the arrow keys, Enter opens its games, as the count
      // does. Clear of the search box pinned over the list.
      onKeyDown={(event) => {
        // Not with Enter still held down from the action that led here.
        if (event.key !== 'Enter' || event.repeat || event.target !== event.currentTarget) return
        if (count > 0) unsaved.requestLeave(() => navigate(gamesPath))
      }}
      className="group scroll-mt-14 scroll-mb-3 border-b border-line last:border-0"
    >
      <div className="flex items-center justify-between gap-3 py-2.5">
        {/* On the baseline, so that the count and the IGDB mark, smaller
            than the name, line up with its letters rather than its box. A
            platform's badge is a box of its own, centred instead. */}
        <span className={['flex min-w-0 gap-2', kind === 'platforms' ? 'items-center' : 'items-baseline'].join(' ')}>
          {kind === 'platforms' ? (
            <span className="flex min-w-0 items-center gap-1">
              <PlatformBadge platform={item} highlight={highlight} />
              {links}
            </span>
          ) : (
            <span className="flex min-w-0 items-center gap-2 text-sm text-ink">
              {near && item.icon && <span aria-hidden="true"><LookupIcon value={item.icon} color={item.color} /></span>}
              {near && isCompanyKind(kind) && item.country && count > 0 ? (
                // Not a stop for the Tab key, which would have two in each row.
                <MenuLink
                  to={countryPath}
                  onClick={(event) => guardLeave(event, countryPath)}
                  label={countryName(item.country)}
                  aria-label={countryName(item.country)}
                  data-tooltip={`See games by ${kind} from ${countryName(item.country)}`}
                  tabIndex={-1}
                  className="shrink-0"
                >
                  <CountryFlag code={item.country} decorative />
                </MenuLink>
              ) : (
                near && item.country && <CountryFlag code={item.country} />
              )}
              {/* The link to IGDB hangs off the name itself, the way an
                  external link is usually marked, rather than trailing the
                  count. */}
              <span className="flex min-w-0 items-center gap-1">
                <span className="truncate">
                  <HighlightMatch text={item.name} indices={highlight} />
                </span>
                {links}
              </span>
            </span>
          )}
          {near && count > 0 ? (
            <MenuLink
              to={gamesPath}
              onClick={(event) => guardLeave(event, gamesPath)}
              label={item.name}
              data-tooltip={seeGamesOf(kind, item.name)}
              className="shrink-0 text-xs text-ink-faint underline decoration-line-strong underline-offset-2 hover:text-ink hover:decoration-ink-faint"
            >
              {count}
            </MenuLink>
          ) : (
            <span className="shrink-0 text-xs text-ink-faint">{count}</span>
          )}
        </span>

        {near ? <LookupActions {...row} /> : <span className="h-8" />}
      </div>
    </li>
  )
}

/** A row's buttons: edit and delete. */
function LookupActions({ kind, item, count, onEdit }: LookupRowProps) {
  const remove = useDeleteLookup(kind)
  const offline = useOffline()
  const inUse = count > 0 ? `used by ${count} ${count === 1 ? 'game' : 'games'}` : null
  return (
    <RowActions name={item.name} disabled={offline}>
      <Button
        variant="ghost"
        className="px-2"
        data-tooltip="Edit"
        aria-label={`Edit ${item.name}`}
        onClick={onEdit}
        disabled={offline}
      >
        <PencilIcon />
      </Button>
      {/* At once: the notice it leaves undoes it (see useDeleteLookup).
          One a game uses cannot go, and says why, when pressed too: it is
          not `disabled`, which would keep the keyboard from reaching it. */}
      <Button
        variant="danger"
        className="px-2 aria-disabled:cursor-not-allowed aria-disabled:*:opacity-45 aria-disabled:hover:bg-transparent!"
        data-tooltip={inUse ? `Can't be deleted: ${inUse}` : 'Delete'}
        aria-label={`Delete ${item.name}`}
        aria-disabled={inUse !== null || undefined}
        onClick={() => (inUse ? showFailure(`${item.name} can't be deleted: ${inUse}.`) : remove.mutate(item))}
        disabled={offline || remove.isPending}
      >
        <TrashIcon />
      </Button>
    </RowActions>
  )
}
