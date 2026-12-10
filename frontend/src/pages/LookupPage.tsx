import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { errorMessage } from '../api/client'
import { igdbPage } from '../api/metadata'
import { Button } from '../components/Button'
import { ColorField } from '../components/ColorField'
import { CountryField } from '../components/CountryField'
import { CountryFlag } from '../components/CountryFlag'
import { DiscardPrompt } from '../components/DiscardPrompt'
import { Emoji } from '../components/Emoji'
import { Field } from '../components/Field'
import { HighlightMatch } from '../components/HighlightMatch'
import { IconField } from '../components/IconField'
import { IgdbLink } from '../components/IgdbLink'
import { ExternalLinkIcon, MoreIcon, PencilIcon, PlusIcon, SearchIcon, TrashIcon, XIcon } from '../components/icons'
import { LookupIcon } from '../components/LookupIcon'
import { Notice } from '../components/Notice'
import { PageContainer } from '../components/PageContainer'
import { PlatformBadge } from '../components/PlatformBadge'
import { Popover } from '../components/Popover'
import { SlidingThumb } from '../components/SlidingThumb'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useFilterParams } from '../hooks/useFilterParams'
import { useGames } from '../hooks/useGames'
import { useIgdbNames, useMetadataCapabilities } from '../hooks/useMetadata'
import { useCreateLookup, useDeleteLookup, useLookups, useUpdateLookup } from '../hooks/useLookups'
import { useUnsavedChanges } from '../hooks/unsavedChanges'
import { useRevealStyle, type RevealStyle } from '../lib/protoReveal'
import { ProtoRevealPicker } from '../components/ProtoRevealPicker'
import { useOffline } from '../hooks/useOffline'
import { useReloadScroll } from '../hooks/useReloadScroll'
import { useShortcut } from '../hooks/useShortcut'
import { fuzzyMatch } from '../lib/fuzzy'
import type { Game } from '../types/game'
import type { IgdbNamed } from '../types/metadata'
import { LOOKUP_FILTER_PARAM, MAX_LOOKUP_NAME, type Lookup, type LookupKind } from '../types/lookup'

/** The IGDB records a developer, publisher or platform is linked to, what
 * kind they are, and the names the server has for them. Genres have none. */
function igdbLinksOf(kind: LookupKind, item: Lookup): IgdbLinkSet {
  const names = item.igdb_names ?? []
  if (kind === 'platforms') return { kind: 'platforms', ids: item.igdb_platform_ids ?? [], names }
  if (kind === 'genres') return NO_IGDB_LINKS
  return { kind: 'companies', ids: item.igdb_company_ids ?? [], names }
}

type IgdbLinkKind = 'companies' | 'platforms'

interface IgdbLinkSet {
  kind: IgdbLinkKind
  ids: number[]
  names: IgdbNamed[]
}

const NO_IGDB_LINKS: IgdbLinkSet = { kind: 'companies', ids: [], names: [] }

/**
 * What IGDB calls each record of links, by id: the server's copy, which
 * comes with the record and so is there at once, brought up to date by
 * asking IGDB itself once `check` is true (which also updates the copy for
 * next time). Only once per session, and only where IGDB is configured: an
 * answer that never comes, or a failure, leaves the copy as it is.
 */
function useIgdbLinkNames(links: IgdbLinkSet, check: boolean): Map<number, string> {
  const capabilities = useMetadataCapabilities()
  const fresh = useIgdbNames(links.kind, links.ids, check && links.ids.length > 0 && Boolean(capabilities.data?.identify))
  return new Map([...links.names, ...(fresh.data ?? [])].map((record) => [record.id, record.name]))
}

/** One IGDB record of a kind, for the copy around the links. */
const IGDB_NOUN: Record<IgdbLinkKind, { one: string; many: string }> = {
  companies: { one: 'company', many: 'companies' },
  platforms: { one: 'platform', many: 'platforms' },
}

/** One record of a kind, for the copy around it. */
const KIND_NOUN: Record<LookupKind, string> = {
  genres: 'genre',
  developers: 'developer',
  publishers: 'publisher',
  platforms: 'platform',
}

/** Developers and publishers have a country, where the other two have an
 * icon. */
function hasCountry(kind: LookupKind): boolean {
  return kind === 'developers' || kind === 'publishers'
}

type SortMode = 'count' | 'name'

/** Which form is open: a record's, by id (the record itself is replaced
 * whenever the list is refetched), the create form's, or none. */
function formKey(editing: Lookup | 'new' | null): number | 'new' | null {
  return editing === 'new' ? 'new' : (editing?.id ?? null)
}

/**
 * The IGDB link of a row in the list. It opens a small menu naming the IGDB
 * records the row is linked to as IGDB does, even when there is only one:
 * the name says which record the link goes to before it is followed. One
 * standing for several (Nintendo and its EPD groups, say, or a "VR"
 * platform) says how many next to its glyph, so that it shows in the list at
 * a glance.
 */
function IgdbLinks({ links }: { links: IgdbLinkSet }) {
  const { kind, ids } = links
  const capabilities = useMetadataCapabilities()
  const [open, setOpen] = useState(false)
  // Checked against IGDB as soon as the pointer or the focus reaches the
  // glyph, so that a name IGDB has changed is usually corrected before the
  // menu opens.
  const [wanted, setWanted] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const names = useIgdbLinkNames(links, wanted || open)
  const count = ids.length > 1 && (
    <span aria-hidden="true" className="-mt-0.5 ml-px text-[9px] leading-none font-medium tabular-nums">
      {ids.length}
    </span>
  )

  if (!capabilities.data?.identify) {
    return (
      <span className="inline-flex shrink-0 items-start text-ink-faint">
        <IgdbLink kind={kind} id={ids[0]} name={ids.length === 1 ? names.get(ids[0]) : undefined} />
        {count}
      </span>
    )
  }

  // One link is named, as everywhere else an IGDB link shows; several are
  // counted, and named in the menu.
  const name = ids.length === 1 ? names.get(ids[0]) : undefined
  const label = name
    ? `${name} on IGDB`
    : ids.length === 1
      ? 'Linked to IGDB'
      : `Linked to ${ids.length} IGDB ${IGDB_NOUN[kind].many}`

  return (
    <span className="inline-flex shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        onPointerEnter={() => setWanted(true)}
        onFocus={() => setWanted(true)}
        data-tooltip={label}
        aria-label={label}
        aria-expanded={open}
        className="inline-flex items-start text-ink-faint transition-colors duration-75 hover:text-ink"
      >
        <ExternalLinkIcon className="size-3" />
        {count}
      </button>
      <Popover
        anchorRef={triggerRef}
        open={open}
        onClose={() => setOpen(false)}
        aria-label={`IGDB ${IGDB_NOUN[kind].many}`}
        className="flex w-max max-w-[min(20rem,70vw)] flex-col p-1"
      >
        {ids.map((id) => (
          <a
            key={id}
            href={igdbPage(kind, id)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="flex items-center justify-between gap-3 rounded-control px-2 py-1.5 text-sm text-ink-muted transition-colors duration-75 hover:bg-hover hover:text-ink"
          >
            <span className="truncate">
              {names.get(id) ?? `${IGDB_NOUN[kind].one} ${id}`}
            </span>
            <ExternalLinkIcon className="size-3 shrink-0 text-ink-faint" />
          </a>
        ))}
      </Popover>
    </span>
  )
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
  const list = useLookups(kind)
  const games = useGames()
  const offline = useOffline()
  const [editing, setEditing] = useState<Lookup | 'new' | null>(null)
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

  // N opens the create form, unless a form is open already.
  useShortcut('n', () => setEditing('new'), !offline && editing === null)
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

  // Local and written back debounced, for the reason GamesPage gives for
  // its own search box; `q` only seeds it, so a reload keeps the search.
  const [search, setSearch] = useState(filters.q)
  const debouncedSearch = useDebouncedValue(search, 150)

  useEffect(() => {
    setFilter('q', debouncedSearch)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch])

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
    const items = [...(list.data ?? [])]
    if (sortMode === 'name') {
      items.sort((a, b) => a.name.localeCompare(b.name))
    } else {
      items.sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || a.name.localeCompare(b.name))
    }
    return items
  }, [list.data, sortMode, counts])

  // What the search matched in each name, to draw it bold. While there is a
  // search the list is ranked by how well each name matches it (the name
  // starting with it first, see fuzzyMatch), and the chosen sort only breaks
  // ties: otherwise a weak match with more games would come before the
  // obvious one. The row being edited stays whatever is typed, so a search
  // never takes a form out from under its changes.
  const shown = useMemo(() => {
    const out: { item: Lookup; indices: number[]; score: number }[] = []
    for (const item of sorted) {
      const match = fuzzyMatch(debouncedSearch, item.name)
      if (match) out.push({ item, indices: match.indices, score: match.score })
      else if (formKey(editing) === item.id) out.push({ item, indices: [], score: -Infinity })
    }
    // A stable sort: equal scores keep the sorted order.
    if (debouncedSearch.trim()) out.sort((a, b) => b.score - a.score)
    return out
  }, [sorted, debouncedSearch, editing])

  // The page scrolls the shell's own `main` (see AppShell), found from
  // inside it. The order of the list depends on the games as well, when it
  // is by count.
  const pageRef = useRef<HTMLHeadingElement>(null)
  useReloadScroll(() => pageRef.current?.closest('main'), list.data != null && games.data != null)

  return (
    <PageContainer>
      <ProtoRevealPicker />
      <div className="mb-3 flex items-center justify-between gap-2">
        <h1 ref={pageRef} className="text-lg font-semibold tracking-tight text-ink">{title}</h1>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-medium text-ink-faint select-none">Sort by</span>
            <div className="relative flex h-8 items-center gap-0.5 rounded-control bg-sunken p-0.5">
              <SlidingThumb selected={sortMode} />
              <button
                type="button"
                onClick={() => setSortMode('count')}
                aria-pressed={sortMode === 'count'}
                data-selected={sortMode === 'count'}
                data-no-tap
                data-tooltip="Sort by number of games"
                className={[
                  'relative h-full rounded-[3px] px-2.5 text-xs font-medium transition-colors duration-75',
                  sortMode === 'count' ? 'text-ink' : 'text-ink-faint hover:text-ink-muted',
                ].join(' ')}
              >
                Count
              </button>
              <button
                type="button"
                onClick={() => setSortMode('name')}
                aria-pressed={sortMode === 'name'}
                data-selected={sortMode === 'name'}
                data-no-tap
                data-tooltip="Sort alphabetically"
                className={[
                  'relative h-full rounded-[3px] px-2.5 text-xs font-medium transition-colors duration-75',
                  sortMode === 'name' ? 'text-ink' : 'text-ink-faint hover:text-ink-muted',
                ].join(' ')}
              >
                Name
              </button>
            </div>
          </div>
          <Button
            variant="primary"
            onClick={() => switchTo('new')}
            disabled={offline}
            data-tooltip={`Create a ${KIND_NOUN[kind]}`}
            data-tooltip-kbd="N"
            aria-keyshortcuts="n"
          >
            <PlusIcon className="size-4" />
            New
          </Button>
        </div>
      </div>

      {/* Kept in reach at the top of a long list as it scrolls. */}
      <div className="sticky top-0 z-10 -mx-4 mb-3 bg-canvas px-4 py-2">
        <div className="relative sm:w-64">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-faint" />
          <Field
            label=""
            aria-label={`Search ${title.toLowerCase()}`}
            autoComplete="off"
            spellCheck={false}
            placeholder={`Search ${title.toLowerCase()}…`}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className={`pl-7 ${search ? 'pr-9' : ''}`}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute top-1/2 right-2 flex size-5 -translate-y-1/2 items-center justify-center rounded-full text-ink-faint transition-colors duration-75 hover:bg-hover hover:text-ink"
            >
              <XIcon className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      {list.isError && !offline && <Notice tone="error">{errorMessage(list.error)}</Notice>}
      {list.isPending && <p className="text-[13px] text-ink-faint">Loading…</p>}

      {editing === 'new' && (
        <div className="mb-4 rounded-control border border-line bg-raised p-4">
          <LookupForm
            kind={kind}
            onDone={() => setEditing(null)}
            onCancel={() => switchTo(null)}
            onDirtyChange={setDirty}
            prompt={prompt}
          />
        </div>
      )}

      {list.data && (
        <ul className="flex flex-col">
          {list.data.length === 0 && !list.isPending && (
            <p className="py-6 text-[13px] text-ink-faint">Nothing here yet.</p>
          )}
          {list.data.length > 0 && shown.length === 0 && (
            <p className="py-6 text-[13px] text-ink-faint">
              No {title.toLowerCase()} match “{debouncedSearch.trim()}”.
            </p>
          )}
          {shown.map(({ item, indices }) =>
            formKey(editing) === item.id ? (
              <li key={item.id} className="border-b border-line py-3 last:border-0">
                <LookupForm
                  kind={kind}
                  item={item}
                  onDone={() => setEditing(null)}
                  onCancel={() => switchTo(null)}
                  onDirtyChange={setDirty}
                  prompt={prompt}
                />
              </li>
            ) : (
              <LookupRow
                key={item.id}
                kind={kind}
                item={item}
                highlight={indices}
                count={counts.get(item.id) ?? 0}
                onEdit={() => switchTo(item)}
              />
            ),
          )}
        </ul>
      )}
    </PageContainer>
  )
}

/** How the actions come out on a phone, beside the dots they come from
 * (PROTOTYPE: one stays): what the room they grow into does, and what each
 * button does, the second a beat after the first where they take turns.
 * Hidden, they are also out of reach of a tap and of Tab, once they have
 * finished going. */
const REVEAL: Record<
  RevealStyle,
  { room: string; grow?: (shown: boolean) => string; button: (shown: boolean, index: number) => string }
> = {
  // Uncovered by the room as it opens, like a curtain.
  wipe: {
    room: 'overflow-hidden',
    button: (shown) => (shown ? 'visible' : 'invisible delay-200'),
  },
  // The room opens first, then they fade in; going, the other way round.
  fade: {
    room: '',
    grow: (shown) => (shown ? '' : 'delay-150'),
    button: (shown) => (shown ? 'visible opacity-100 delay-150' : 'invisible opacity-0'),
  },
  // Out from under the dots, sliding left as they fade in.
  slide: {
    room: '',
    button: (shown) => (shown ? 'visible translate-x-0 opacity-100' : 'invisible translate-x-6 opacity-0'),
  },
  // Growing from half their size, one after the other.
  pop: {
    room: '',
    button: (shown, index) =>
      shown ? `visible scale-100 opacity-100 ${index ? 'delay-75' : ''}` : 'invisible scale-50 opacity-0',
  },
}

function LookupRow({
  kind,
  item,
  highlight,
  count,
  onEdit,
}: {
  kind: LookupKind
  item: Lookup
  /** Characters of the name the search matched. */
  highlight: number[]
  count: number
  onEdit: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  const remove = useDeleteLookup(kind)
  const offline = useOffline()
  const links = igdbLinksOf(kind, item)
  // A phone's row with its actions brought out (see below), until a tap
  // somewhere else.
  const [revealed, setRevealed] = useState(false)
  const revealStyle = useRevealStyle()
  const revealButton = (index: number) =>
    [
      // On a box around the button: the button's own `transition-colors`,
      // for its hover, would take the place of this one.
      'flex transition-[opacity,translate,scale,visibility] duration-200 ease-out motion-reduce:transition-none',
      REVEAL[revealStyle].button(revealed, index),
      'sm:visible sm:translate-x-0 sm:scale-100 sm:opacity-100 sm:delay-0',
    ].join(' ')
  const rowRef = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (!revealed) return
    function handlePress(event: PointerEvent) {
      if (!rowRef.current?.contains(event.target as Node)) setRevealed(false)
    }
    document.addEventListener('pointerdown', handlePress)
    return () => document.removeEventListener('pointerdown', handlePress)
  }, [revealed])

  return (
    <li ref={rowRef} className="group border-b border-line last:border-0">
      <div className="flex items-center justify-between gap-3 py-2.5">
        {/* On the baseline, so that the count and the IGDB mark, smaller
            than the name, line up with its letters rather than its box. A
            platform's badge is a box of its own, centred instead. */}
        <span className={['flex min-w-0 gap-2', kind === 'platforms' ? 'items-center' : 'items-baseline'].join(' ')}>
          {kind === 'platforms' ? (
            <span className="flex min-w-0 items-center gap-1">
              <PlatformBadge platform={item} highlight={highlight} />
              {links.ids.length > 0 && <IgdbLinks links={links} />}
            </span>
          ) : (
            <span className="flex min-w-0 items-center gap-2 text-sm text-ink">
              {item.icon && <span aria-hidden="true"><LookupIcon value={item.icon} color={item.color} /></span>}
              {item.country && <CountryFlag code={item.country} />}
              {/* The link to IGDB hangs off the name itself, the way an
                  external link is usually marked, rather than trailing the
                  count. */}
              <span className="flex min-w-0 items-center gap-1">
                <span className="truncate">
                  <HighlightMatch text={item.name} indices={highlight} />
                </span>
                {links.ids.length > 0 && <IgdbLinks links={links} />}
              </span>
            </span>
          )}
          {count > 0 ? (
            <Link
              to={`/games?${LOOKUP_FILTER_PARAM[kind]}=${encodeURIComponent(item.slug)}`}
              className="shrink-0 text-xs text-ink-faint underline decoration-line-strong underline-offset-2 hover:text-ink hover:decoration-ink-faint"
            >
              {count}
            </Link>
          ) : (
            <span className="shrink-0 text-xs text-ink-faint">{count}</span>
          )}
        </span>

        {/* On a wider screen, while the row is pointed at or focused. A
            phone has no hover: there the three dots bring them out, beside
            themselves, and turn into a cross to put them away. */}
        <div className="flex shrink-0 items-center">
          {/* The room for them opens and closes as they come and go, so that
              nothing beside them jumps: a grid column growing from nothing
              to their width. */}
          <div
            className={[
              'grid transition-[grid-template-columns] duration-200 ease-out motion-reduce:transition-none sm:grid-cols-[1fr]',
              revealed ? 'grid-cols-[1fr]' : 'grid-cols-[0fr]',
              REVEAL[revealStyle].grow?.(revealed) ?? '',
            ].join(' ')}
          >
            <div
              className={[
                // Room for the buttons' focus rings, where it clips them.
                '-m-0.5 flex min-w-0 items-center justify-end gap-0.5 p-0.5',
                REVEAL[revealStyle].room,
                'sm:overflow-visible sm:opacity-0 sm:transition-opacity sm:group-focus-within:opacity-100 sm:group-hover:opacity-100',
              ].join(' ')}
            >
              <span className={revealButton(0)}>
                <Button
                  variant="ghost"
                  className="px-2"
                  data-tooltip="Rename"
                  aria-label={`Rename ${item.name}`}
                  onClick={() => {
                    setRevealed(false)
                    onEdit()
                  }}
                  disabled={offline}
                >
                  <PencilIcon />
                </Button>
              </span>
              <span className={revealButton(1)}>
                <Button
                  variant="danger"
                  className="px-2"
                  data-tooltip="Delete"
                  aria-label={`Delete ${item.name}`}
                  onClick={() => {
                    setRevealed(false)
                    setConfirming(true)
                  }}
                  disabled={offline}
                >
                  <TrashIcon />
                </Button>
              </span>
            </div>
          </div>
          <Button
            variant="ghost"
            className="px-2 sm:hidden"
            aria-label={revealed ? 'Hide the actions' : `Actions for ${item.name}`}
            aria-expanded={revealed}
            onClick={() => setRevealed((shown) => !shown)}
            disabled={offline}
          >
            {/* The dots turn into the cross, and back. */}
            <span className="relative flex size-4">
              <span
                className={`absolute inset-0 flex transition-[opacity,rotate] duration-200 ease-out motion-reduce:transition-none ${revealed ? 'rotate-90 opacity-0' : 'opacity-100'}`}
              >
                <MoreIcon />
              </span>
              <span
                className={`absolute inset-0 flex transition-[opacity,rotate] duration-200 ease-out motion-reduce:transition-none ${revealed ? 'opacity-100' : '-rotate-90 opacity-0'}`}
              >
                <XIcon />
              </span>
            </span>
          </Button>
        </div>
      </div>

      {confirming && (
        <div className="flex flex-col gap-2 pb-3 sm:max-w-[420px]">
          <p className="text-[13px] leading-relaxed text-ink-muted">
            Deleting <span className="font-medium text-ink"><Emoji value={item.name} /></span> is refused while any
            game still uses it.
          </p>
          {remove.isError && <Notice tone="error">{errorMessage(remove.error)}</Notice>}
          <div className="flex gap-2">
            <Button
              variant="danger"
              className="border border-danger/30"
              disabled={remove.isPending || offline}
              onClick={() => remove.mutate(item.id, { onSuccess: () => setConfirming(false) })}
            >
              {remove.isPending ? 'Deleting…' : 'Delete'}
            </Button>
            <Button onClick={() => setConfirming(false)}>Cancel</Button>
          </div>
        </div>
      )}
    </li>
  )
}

function LookupForm({
  kind,
  item,
  onDone,
  onCancel,
  onDirtyChange,
  prompt,
}: {
  kind: LookupKind
  item?: Lookup
  /** Saved: the form closes. */
  onDone: () => void
  /** Cancel or Escape: the page closes the form, or asks first (see
   * LookupPage's switchTo). */
  onCancel: () => void
  /** Reports whether the form holds changes, and that it holds none once it
   * is gone. */
  onDirtyChange: (dirty: boolean) => void
  /** The page's question before discarding the changes, in place of the
   * action row. */
  prompt: ReactNode
}) {
  const [name, setName] = useState(item?.name ?? '')
  const [icon, setIcon] = useState(item?.icon ?? '')
  const [country, setCountry] = useState(item?.country ?? '')
  // A platform or a genre's icon with none is drawn in the theme's own grey.
  const savedColor = item?.color ?? ''
  const [color, setColor] = useState(savedColor)
  const links = item ? igdbLinksOf(kind, item) : NO_IGDB_LINKS
  // IGDB links to forget on Save, struck through until then.
  const [unlinking, setUnlinking] = useState<number[]>([])
  const actionsRef = useRef<HTMLDivElement>(null)

  // A form opened and left as it was is as disposable as no form at all.
  const dirty =
    name !== (item?.name ?? '') ||
    icon !== (item?.icon ?? '') ||
    country !== (item?.country ?? '') ||
    color !== savedColor ||
    unlinking.length > 0
  useUnsavedChanges(dirty)

  useEffect(() => {
    onDirtyChange(dirty)
  }, [dirty, onDirtyChange])
  useEffect(() => () => onDirtyChange(false), [onDirtyChange])

  // The question can come from a button far from the form (New, at the top
  // of a long list), so it is brought into view.
  const asking = Boolean(prompt)
  useEffect(() => {
    if (asking) actionsRef.current?.scrollIntoView({ block: 'nearest' })
  }, [asking])

  const create = useCreateLookup(kind)
  const update = useUpdateLookup(kind)
  const saving = create.isPending || update.isPending
  const error = create.error ?? update.error
  const offline = useOffline()

  // What IGDB calls each linked record, for the tooltip of its id, since
  // the id alone says nothing about which record it is. Checked against
  // IGDB as the form opens.
  const igdbNames = useIgdbLinkNames(links, true)

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    const input = hasCountry(kind)
      ? { name: name.trim(), country: country || null }
      : kind === 'platforms'
        ? { name: name.trim(), color: color || null }
        : { name: name.trim(), icon: icon.trim() || null, color: color || null }

    if (item) {
      update.mutate({ id: item.id, input, unlink: unlinking }, { onSuccess: onDone })
    } else {
      create.mutate(input, { onSuccess: onDone })
    }
  }

  return (
    <form
      onSubmit={submit}
      // An Escape in one of the form's own popovers (country, emoji, colour)
      // closes that popover alone, and never gets here.
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
        event.preventDefault()
        onCancel()
      }}
      className="flex flex-col gap-3 sm:max-w-[360px]"
    >
      <div className="flex gap-3">
        <Field
          label="Name"
          value={name}
          spellCheck={false}
          onChange={(event) => setName(event.target.value)}
          autoFocus
          required
          maxLength={MAX_LOOKUP_NAME}
          className="flex-1"
        />
        {kind === 'platforms' ? (
          <ColorField label="Color" value={color} onChange={setColor} name={name} />
        ) : hasCountry(kind) ? (
          <CountryField label="Country" value={country} onChange={setCountry} />
        ) : (
          // Only one of the app's icons takes a colour: an emoji has its own. The
          // colour picked stays in the form while an emoji is chosen, and
          // comes back with an icon.
          <IconField label="Icon" value={icon} color={color} onChange={setIcon} onColorChange={setColor} />
        )}
      </div>
      {item && kind !== 'genres' && (
        // A link is made, or moved, from a game's Identify: here it can only
        // be dropped, on Save like the rest of the form.
        //
        // Inline rather than a flex row, so that the ids read as part of the
        // sentence. Each id is a small pill, like the filter pills on Games,
        // so that its × plainly belongs to it.
        <p className="text-xs leading-relaxed text-ink-faint">
          {links.ids.length > 0 ? (
            <>
              Linked to IGDB as {links.ids.length === 1 ? IGDB_NOUN[links.kind].one : IGDB_NOUN[links.kind].many}
              {links.ids.map((id) => {
                const dropped = unlinking.includes(id)
                return (
                  <Fragment key={id}>
                    {' '}
                    <span className="inline-flex h-[18px] items-center rounded-control bg-sunken pr-px pl-1 leading-[14px]">
                      {dropped ? (
                        <s className="tabular-nums decoration-ink-faint">{id}</s>
                      ) : (
                        <IgdbLink
                          kind={links.kind}
                          id={id}
                          name={igdbNames.get(id)}
                          className="text-ink-muted tabular-nums [&_svg]:-translate-y-px"
                        >
                          {id}
                        </IgdbLink>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setUnlinking((current) => (dropped ? current.filter((x) => x !== id) : [...current, id]))
                        }
                        data-tooltip={dropped ? 'Keep this link' : 'Unlink when saved'}
                        aria-label={dropped ? `Keep the link to ${id}` : `Unlink from ${id}`}
                        className={`flex h-3.5 items-center justify-center rounded-full transition-colors duration-75 hover:bg-hover hover:text-ink ${dropped ? 'px-1' : 'w-3.5'}`}
                      >
                        {dropped ? 'Undo' : <XIcon className="size-2.5" />}
                      </button>
                    </span>
                  </Fragment>
                )
              })}
            </>
          ) : (
            'Not linked to IGDB'
          )}
        </p>
      )}
      {error && <Notice tone="error">{errorMessage(error)}</Notice>}
      {/* Clear of the sticky search box when scrolled to. */}
      <div ref={actionsRef} className="scroll-mt-16">
        {prompt || (
          <div className="flex gap-2">
            <Button type="submit" variant="primary" disabled={saving || offline || !name.trim()}>
              {saving ? 'Saving…' : item ? 'Save' : 'Create'}
            </Button>
            <Button onClick={onCancel}>Cancel</Button>
          </div>
        )}
      </div>
    </form>
  )
}
