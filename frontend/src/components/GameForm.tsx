import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { COMMANDS } from '../commands/catalogue'
import { useCommand, useKeyHint } from '../commands/registry'
import { useGameModal } from '../hooks/useGameModal'
import { useGamesLink } from '../hooks/useGamesLink'
import { useFitHeight } from '../hooks/useFitHeight'
import { useKeyboardScroll } from '../hooks/useKeyboardScroll'
import { usePhone } from '../hooks/usePhone'
import { useUnsavedChanges } from '../hooks/unsavedChanges'
import { useCreateGame, useDeleteGame, useGames, useUpdateGame } from '../queries/useGames'
import { useLookups } from '../queries/useLookups'
import { useMetadataCapabilities } from '../queries/useMetadata'
import { useOffline } from '../queries/useOffline'
import { foldCase } from '../lib/fuzzy'
import { sameGenre } from '../lib/genreChoice'
import type { IdentifyCurrent, IdentifyResult } from '../lib/identify'
import type { Lookup } from '../types/lookup'
import type { CompanyLink, Game, GameInput, GameStatus, GenreChoice, NewLookup, NewPlatform, PlatformLink } from '../types/game'
import { GAME_STATUSES, MAX_NOTES, MAX_TITLE, STATUS_LABELS } from '../types/game'
import { Button } from './Button'
import { CoverImageField } from './CoverImageField'
import { DateField } from './DateField'
import { Field } from './Field'
import { GenrePicker } from './GenrePicker'
import { SearchIcon, TrashIcon } from './icons'
import { IgdbGameMenu } from './IgdbGameMenu'
import { IgdbLink } from './IgdbLink'
import { IdentifyPanel } from './IdentifyPanel'
import { MultiSelectDropdown } from './MultiSelectDropdown'
import { NewMark } from './NewMark'
import { Reveal } from './Reveal'
import { ErrorNotice, Notice } from './Notice'
import { SegmentedControl } from './SegmentedControl'
import { Select } from './Select'
import { Textarea } from './Textarea'
import { Emoji } from './Emoji'

/** The Platform field's value while it holds a platform to create on save,
 * which has no id yet. Ids are numbers, so this is never one of them. */
const PENDING_PLATFORM = 'new'

/** The genres while they load: always the same list, for the picker not to
 * draw itself again. */
const NO_GENRES: Lookup[] = []

/** yyyy-mm-dd out of an ISO timestamp, for a `<input type="date">` value. */
function dateValue(iso: string | null | undefined): string {
  return iso ? iso.slice(0, 10) : ''
}

/**
 * The reverse: what the API accepts. It stores only the date, but the field
 * is a Go `time.Time` under the hood, which only (un)marshals full RFC 3339:
 * a bare "2024-05-17" is rejected as not a valid date-time.
 */
function toApiDate(value: string): string | null {
  return value ? `${value}T00:00:00Z` : null
}

const STATUS_OPTIONS = GAME_STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] }))

/** The fields' values for a game, or for a new one. */
function formValues(game: Game | undefined) {
  return {
    title: game?.title ?? '',
    status: game?.status ?? ('wishlist' as GameStatus),
    score: game?.score != null ? String(game.score) : '',
    notes: game?.notes ?? '',
    coverImageUrl: game?.cover_image_url ?? '',
    coverFocalX: game?.cover_focal_x ?? null,
    coverFocalY: game?.cover_focal_y ?? null,
    coverZoom: game?.cover_zoom ?? null,
    releaseDate: dateValue(game?.release_date),
    releaseDateTBD: game?.release_date_tbd ?? false,
    loggedDate: dateValue(game?.logged_date),
    platformId: game?.platform_id ? String(game.platform_id) : '',
    igdbId: game?.igdb_id ?? null,
    genres: (game?.genres ?? []).map((g): GenreChoice => ({ id: g.id })),
    developerIds: (game?.developers ?? []).map((d) => d.id),
    publisherIds: (game?.publishers ?? []).map((p) => p.id),
  }
}

interface GameFormProps {
  game?: Game
  /** In the panel over a page, rather than a page of its own. */
  inPanel?: boolean
  onSaved: (game: Game) => void
  onDeleted: () => void
  onCancel: () => void
  /** Reports whether the fields differ from what they started as, so a
   * container can warn before discarding them (see GamePanel). */
  onDirtyChange?: (dirty: boolean) => void
  /** Where the action row goes instead of the end of the form: a footer of
   * the container's own, outside what scrolls, so that Save is always in
   * reach and never moves (see GamePanel). Null until that footer is there. */
  actionsTarget?: HTMLElement | null
  /** Shown just above the action row, such as GamePanel's question before
   * discarding changes, so that it is in view next to the buttons. */
  actionsNotice?: ReactNode
  /** Puts the cursor in Title once the form is there, for a new game. */
  focusTitle?: boolean
}

/** Same members, regardless of order: good enough for the ids of developers
 * and publishers, which come out of a multi-select in whatever order they
 * were toggled. */
function sameIds(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false
  const sorted = [...b].sort((x, y) => x - y)
  return [...a].sort((x, y) => x - y).every((id, index) => id === sorted[index])
}

/** The same genres in the same order, whose first is the game's main one. */
function sameGenres(a: GenreChoice[], b: GenreChoice[]): boolean {
  return a.length === b.length && a.every((choice, index) => sameGenre(choice, b[index]))
}

/**
 * Create and edit share one form: the fields are the same, only what happens
 * on submit differs. Used both inside the slide-over panel and on the
 * dedicated `/games/:id` page.
 */
export function GameForm({
  game,
  inPanel = false,
  onSaved,
  onDeleted,
  onCancel,
  onDirtyChange,
  actionsTarget,
  actionsNotice,
  focusTitle = false,
}: GameFormProps) {
  const phone = usePhone()
  // Ties the Save button to the form when it is drawn in actionsTarget.
  const formId = useId()
  const genres = useLookups('genres')
  const developers = useLookups('developers')
  const publishers = useLookups('publishers')
  const platforms = useLookups('platforms')
  const games = useGames()
  const modal = useGameModal()
  const capabilities = useMetadataCapabilities()
  const offline = useOffline()

  // What the fields start as, and what they are compared with to tell
  // whether anything changed.
  const [initial] = useState(() => formValues(game))
  const [title, setTitle] = useState(initial.title)
  // Beside the cover on a phone, where it takes as many lines as it needs.
  const TitleField = phone ? 'textarea' : 'input'
  const titleRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  useFitHeight(titleRef, phone && title)
  const formRef = useRef<HTMLFormElement>(null)
  const [status, setStatus] = useState<GameStatus>(initial.status)
  const [score, setScore] = useState(initial.score)
  const [notes, setNotes] = useState(initial.notes)
  const [coverImageUrl, setCoverImageUrl] = useState(initial.coverImageUrl)
  const [coverFocalX, setCoverFocalX] = useState(initial.coverFocalX)
  const [coverFocalY, setCoverFocalY] = useState(initial.coverFocalY)
  const [coverZoom, setCoverZoom] = useState(initial.coverZoom)
  const [releaseDate, setReleaseDate] = useState(initial.releaseDate)
  // "TBD", to be determined. The date stays in releaseDate meanwhile, so that turning
  // it off brings back whatever date the field had.
  const [releaseDateTBD, setReleaseDateTBD] = useState(initial.releaseDateTBD)
  const effectiveReleaseDate = releaseDateTBD ? '' : releaseDate
  const [loggedDate, setLoggedDate] = useState(initial.loggedDate)
  const [platformId, setPlatformId] = useState(initial.platformId)
  const [igdbId, setIgdbId] = useState(initial.igdbId)
  // The IGDB game Identify picked, by id and name, for the link under the
  // title to name it before it is saved (the saved one is named by the
  // server's copy, see shownIgdbName).
  const [pickedIgdb, setPickedIgdb] = useState<{ id: number; name: string } | null>(null)
  // The IGDB game Unlink just took off, for Undo to put back.
  const [unlinkedIgdbId, setUnlinkedIgdbId] = useState<number | null>(null)
  // In order, the ones to create on save among the others.
  const [chosenGenres, setChosenGenres] = useState(initial.genres)
  const [developerIds, setDeveloperIds] = useState(initial.developerIds)
  const [publisherIds, setPublisherIds] = useState(initial.publisherIds)
  // Developers and publishers to create, and links to IGDB to write, when the
  // game is saved: never before, so that abandoning the form leaves nothing
  // behind. A game never starts with any.
  const [pendingDevelopers, setPendingDevelopers] = useState<NewLookup[]>([])
  const [pendingPublishers, setPendingPublishers] = useState<NewLookup[]>([])
  const [developerLinks, setDeveloperLinks] = useState<CompanyLink[]>([])
  const [publisherLinks, setPublisherLinks] = useState<CompanyLink[]>([])
  // The same for the platform: a platform to create, from Identify or typed
  // in the Platform field (shown there as PENDING_PLATFORM), or a link to
  // write, from Identify only.
  const [pendingPlatform, setPendingPlatform] = useState<NewPlatform | null>(null)
  const [platformLink, setPlatformLink] = useState<PlatformLink | null>(null)
  // The title Identify is looking up, or null while its panel is not
  // there. It outlives identifyOpen by the length of the closing animation.
  const [identifyTitle, setIdentifyTitle] = useState<string | null>(null)
  const [identifyOpen, setIdentifyOpen] = useState(false)

  const isDirty =
    title !== initial.title ||
    status !== initial.status ||
    score !== initial.score ||
    notes !== initial.notes ||
    coverImageUrl !== initial.coverImageUrl ||
    coverFocalX !== initial.coverFocalX ||
    coverFocalY !== initial.coverFocalY ||
    coverZoom !== initial.coverZoom ||
    effectiveReleaseDate !== initial.releaseDate ||
    releaseDateTBD !== initial.releaseDateTBD ||
    loggedDate !== initial.loggedDate ||
    platformId !== initial.platformId ||
    igdbId !== initial.igdbId ||
    !sameGenres(chosenGenres, initial.genres) ||
    !sameIds(developerIds, initial.developerIds) ||
    !sameIds(publisherIds, initial.publisherIds) ||
    pendingDevelopers.length > 0 ||
    pendingPublishers.length > 0 ||
    developerLinks.length > 0 ||
    publisherLinks.length > 0 ||
    pendingPlatform !== null ||
    platformLink !== null

  // What Identify shows as about to be kept or replaced.
  const identifyCurrent: IdentifyCurrent = {
    title,
    releaseDate: effectiveReleaseDate,
    releaseDateTBD,
    igdbId,
    platformId: platformId && platformId !== PENDING_PLATFORM ? Number(platformId) : null,
    platform: pendingPlatform?.name ?? (platforms.data ?? []).find((p) => String(p.id) === platformId)?.name ?? '',
    developers: [
      ...(developers.data ?? []).filter((d) => developerIds.includes(d.id)).map((d) => d.name),
      ...pendingDevelopers.map((d) => d.name),
    ],
    publishers: [
      ...(publishers.data ?? []).filter((p) => publisherIds.includes(p.id)).map((p) => p.name),
      ...pendingPublishers.map((p) => p.name),
    ],
  }

  // What Apply chose, held until the panel has finished closing: changing
  // the fields below it while it is still shrinking makes the whole form
  // jump under it, where closing first and then filling in reads as one
  // calm step, the same as Cancel.
  const identifiedRef = useRef<IdentifyResult | null>(null)

  function openIdentify() {
    // Reopened before the last Apply finished closing: its values go in now
    // rather than never.
    flushIdentified()
    setIdentifyTitle(title.trim())
    setIdentifyOpen(true)
  }

  function unlink() {
    setUnlinkedIgdbId(igdbId)
    setIgdbId(null)
  }

  function undoUnlink() {
    setIgdbId(unlinkedIgdbId)
    setUnlinkedIgdbId(null)
  }

  function applyIdentified(result: IdentifyResult) {
    identifiedRef.current = result
    setIdentifyOpen(false)
  }

  function closedIdentify() {
    setIdentifyTitle(null)
    flushIdentified()
  }

  function flushIdentified() {
    const result = identifiedRef.current
    identifiedRef.current = null
    if (!result) return

    if (result.igdbId !== undefined) {
      setIgdbId(result.igdbId)
      setPickedIgdb(result.igdbName ? { id: result.igdbId, name: result.igdbName } : null)
      setUnlinkedIgdbId(null)
    }
    if (result.title) setTitle(result.title)
    if (result.releaseDate) {
      setReleaseDate(result.releaseDate)
      setReleaseDateTBD(false)
    }
    if (result.releaseDateTBD) setReleaseDateTBD(true)
    if (result.platform) {
      if ('pending' in result.platform) {
        setPendingPlatform(result.platform.pending)
        setPlatformId(PENDING_PLATFORM)
        setPlatformLink(null)
      } else {
        setPendingPlatform(null)
        setPlatformId(String(result.platform.id))
        setPlatformLink(result.platform.link)
      }
    }
    if (result.developers) {
      setDeveloperIds(result.developers.ids)
      setDeveloperLinks(result.developers.links)
      setPendingDevelopers(result.developers.pending)
    }
    if (result.publishers) {
      setPublisherIds(result.publishers.ids)
      setPublisherLinks(result.publishers.links)
      setPendingPublishers(result.publishers.pending)
    }
  }

  const create = useCreateGame()
  const update = useUpdateGame()

  // The form keeps titles unique, which the API does not enforce: an import
  // matches games by title, and two that share one are ambiguous to it.
  // Compared the case- and accent-insensitive way the database's collation
  // compares them. Editing a game never collides with itself, and neither
  // does a new one just created, which the library holds as soon as it is
  // refetched, while the form is still on its way out.
  const ownId = game?.id ?? create.data?.id
  const duplicateGame = useMemo(() => {
    const needle = foldCase(title.trim())
    if (!needle) return undefined
    return (games.data ?? []).find((g) => g.id !== ownId && foldCase(g.title.trim()) === needle)
  }, [games.data, title, ownId])

  // Two games can be the same IGDB game (nothing stops it), but it is more
  // often a mistake, so the form says so without refusing to save.
  const igdbTwin = useMemo(() => {
    if (igdbId === null) return undefined
    return (games.data ?? []).find((g) => g.id !== game?.id && g.igdb_id === igdbId)
  }, [games.data, igdbId, game?.id])

  // What the link under the title is about: the IGDB game, or the one just
  // unlinked while Undo can still bring it back.
  const shownIgdbId = igdbId ?? unlinkedIgdbId
  // What IGDB calls it: read from the game itself rather than kept from
  // when the form opened, so that a name a refetch brings shows at once.
  const shownIgdbName =
    (shownIgdbId === pickedIgdb?.id ? pickedIgdb.name : undefined) ??
    (shownIgdbId === game?.igdb_id ? game.igdb_name : undefined) ??
    null

  // Once, as the form appears. Without scrolling: the panel is still sliding
  // in, and the browser would otherwise move it to bring the field into view.
  useEffect(() => {
    if (focusTitle) titleRef.current?.focus({ preventScroll: true })
  }, [focusTitle])

  useKeyboardScroll(formRef)

  // Warns on a tab close or reload, and asks before the sidebar leaves the
  // section. Closing the game panel asks on its own (see GamePanel).
  useUnsavedChanges(isDirty, onDirtyChange, inPanel)

  const remove = useDeleteGame()

  const saving = create.isPending || update.isPending
  // A cover still uploading or importing: saving now would keep the old one.
  const [coverBusy, setCoverBusy] = useState(false)
  const saveError = create.error ?? update.error

  function submit(event: FormEvent) {
    event.preventDefault()
    // Not left to the disabled button alone: a form has other ways to be
    // submitted than a click on it.
    if (duplicateGame || coverBusy || !title.trim()) return
    // Created already, the panel on its way out: a second Ctrl+Enter in
    // the meantime would create it twice.
    if (!game && (create.isPending || create.isSuccess)) return

    // Sent without the blank space around it, as it is stored, so that the
    // cached copy matches the server's.
    const input: GameInput = {
      title: title.trim(),
      status,
      // Untouched by this form: carried through as-is so a regular edit
      // never disturbs the dashboard board's manual order.
      position: game?.position ?? Date.now(),
      score: score === '' ? null : Number(score),
      notes: notes.trim() || null,
      cover_image_url: coverImageUrl.trim() || null,
      cover_focal_x: coverFocalX,
      cover_focal_y: coverFocalY,
      cover_zoom: coverZoom,
      release_date: toApiDate(effectiveReleaseDate),
      release_date_tbd: releaseDateTBD,
      logged_date: toApiDate(loggedDate),
      platform_id: platformId && platformId !== PENDING_PLATFORM ? Number(platformId) : null,
      new_platform: platformId === PENDING_PLATFORM ? pendingPlatform : null,
      // Like a developer's, a link only matters while its platform is still
      // the game's.
      platform_link: platformLink && String(platformLink.id) === platformId ? platformLink : null,
      igdb_id: igdbId,
      genre_ids: chosenGenres.flatMap((choice) => ('id' in choice ? [choice.id] : [])),
      developer_ids: developerIds,
      publisher_ids: publisherIds,
      new_genres: chosenGenres.flatMap((choice, position) => ('id' in choice ? [] : [{ name: choice.name, position }])),
      new_developers: pendingDevelopers,
      new_publishers: pendingPublishers,
      // A link only matters while its record is still on the game: one
      // deselected after Identify is dropped along with it.
      developer_links: developerLinks.filter((link) => developerIds.includes(link.id)),
      publisher_links: publisherLinks.filter((link) => publisherIds.includes(link.id)),
    }

    if (game) {
      update.mutate({ id: game.id, input }, { onSuccess: onSaved })
    } else {
      create.mutate(input, { onSuccess: onSaved })
    }
  }

  // Enter is easy to hit by accident while typing a title, and this form
  // has no undo, so a save should be a deliberate click on the
  // button, or Ctrl+Enter, never a plain keystroke. Only a text field
  // submits a form on Enter: everything else keeps its own Enter (a button,
  // a link, a new line in the notes), popovers included, whose events
  // bubble up here too. Ctrl+Enter is left to the saveGame command, bound
  // below.
  function guardEnter(event: KeyboardEvent<HTMLFormElement>) {
    if (event.ctrlKey || event.metaKey) return
    if (event.key === 'Enter' && (event.target as HTMLElement).tagName === 'INPUT') {
      event.preventDefault()
    }
  }

  // What a cover drawn for the game is drawn with. The game's own genres
  // until the list is in, for its cover to be there from the start.
  const knownGenres = genres.data ?? game?.genres ?? []
  const draftGenres = chosenGenres.flatMap((choice) =>
    'id' in choice ? knownGenres.filter((genre) => genre.id === choice.id) : [],
  )

  const platformGames = useGamesLink(
    'platforms',
    platforms.data?.find((platform) => String(platform.id) === platformId),
  )

  // Ctrl+Enter does what the button does, from any field, and nothing while
  // the button is off. With it off, a Ctrl+Enter in a field does not submit
  // either: a form whose submit button is disabled is not submitted by a
  // key.
  const canSave = !(saving || coverBusy || offline || duplicateGame || !title.trim() || (phone && game && !isDirty))
  useCommand(COMMANDS.saveGame, {
    run: () => formRef.current?.requestSubmit(),
    enabled: canSave,
    label: game ? undefined : 'Create the game',
  })
  const saveKey = useKeyHint(COMMANDS.saveGame)

  return (
    <form
      ref={formRef}
      id={formId}
      onSubmit={submit}
      onKeyDown={guardEnter}
      // The margin is for a field scrolled into view (see useKeyboardScroll).
      className="flex flex-col gap-5 [&_input]:scroll-mb-10"
    >
      {/* Offline, the game can still be read here, just not changed. A
          disabled fieldset disables every control inside it at once, and
          keeps whatever was being typed for when the server is back. */}
      <fieldset disabled={offline} className="contents">
        <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-start gap-x-4 gap-y-3 sm:flex sm:flex-col sm:items-stretch sm:gap-5">
          <CoverImageField
            small={phone}
            readOnly={offline}
            value={coverImageUrl}
            onChange={setCoverImageUrl}
            focalX={coverFocalX}
            focalY={coverFocalY}
            onFocalChange={(x, y) => {
              setCoverFocalX(x)
              setCoverFocalY(y)
            }}
            zoom={coverZoom}
            onZoomChange={setCoverZoom}
            imageSearch={
              capabilities.data
                ? { title: title.trim(), igdbId, sources: capabilities.data.image_sources }
                : undefined
            }
            onBusyChange={setCoverBusy}
            fileName={title.trim() || undefined}
            game={{ title, genres: draftGenres }}
          />

          <div className="flex flex-col gap-1 max-sm:col-start-2 max-sm:row-start-1 max-sm:pt-1">
            {/* On a phone the title, the link and Identify are one column. */}
            <div className="flex items-center gap-2 max-sm:contents">
              <TitleField
                ref={titleRef}
                rows={phone ? 1 : undefined}
                enterKeyHint={capabilities.data?.identify ? 'search' : 'done'}
                value={title}
                // On one line however it is written, a pasted title included.
                onChange={(event) => setTitle(event.target.value.replace(/\s*\n\s*/g, ' '))}
                placeholder="Untitled"
                aria-label="Title"
                // Game titles are proper names, which a spellchecker only
                // underlines in red.
                spellCheck={false}
                maxLength={MAX_TITLE}
                // Enter looks the title up, where Identify is available: it is
                // the one thing worth doing straight from the title. The form
                // itself never saves on Enter (see guardEnter). Ctrl+Enter
                // saves instead.
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                  if (event.ctrlKey || event.metaKey) return
                  event.preventDefault()
                  if (phone) event.currentTarget.blur()
                  if (capabilities.data?.identify && title.trim()) openIdentify()
                }}
                required
                aria-invalid={duplicateGame ? true : undefined}
                className={[
                  'min-w-0 flex-1 bg-transparent text-xl font-semibold tracking-tight outline-none placeholder:text-ink-faint',
                  'max-sm:w-full max-sm:flex-none max-sm:resize-none max-sm:overflow-hidden',
                  duplicateGame ? 'text-danger' : 'text-ink',
                ].join(' ')}
              />
              {/* Shown even without IGDB credentials, but disabled, with the
                  reason in its tooltip: the feature exists, the server is
                  just not set up for it. Left out until the capabilities are
                  known, so as not to blame a missing configuration that is
                  not missing. On a phone, a linked game has it in the menu
                  of its link instead, and one just unlinked, under it. */}
              {capabilities.data && !(phone && igdbId !== null) && (
                <Button
                  variant={phone ? 'secondary' : 'ghost'}
                  className="shrink-0 max-sm:order-1 max-sm:mt-1 max-sm:self-start max-sm:px-2.5 max-sm:text-[13px] max-sm:font-normal"
                  data-tooltip={
                    capabilities.data.identify
                      ? 'Fill in the title, release date, platform, developers and publishers from IGDB'
                      : 'Fill in the details from IGDB (this server has no IGDB credentials)'
                  }
                  disabled={!capabilities.data.identify || !title.trim()}
                  onClick={openIdentify}
                >
                  <SearchIcon className="-ml-0.5 size-4 max-sm:ml-0 max-sm:size-3.5" />
                  Identify
                </Button>
              )}
            </div>

            {shownIgdbId !== null && phone && (
              <IgdbGameMenu
                id={shownIgdbId}
                name={shownIgdbName}
                title={title}
                unlinked={igdbId === null}
                onIdentify={openIdentify}
                onUnlink={unlink}
                onUndo={undoUnlink}
              />
            )}
            {shownIgdbId !== null && !phone && (
              <IgdbGameLink
                id={shownIgdbId}
                name={shownIgdbName}
                unlinked={igdbId === null}
                onUnlink={unlink}
                onUndo={undoUnlink}
              />
            )}
          </div>
        </div>

        {identifyTitle !== null && (
          // The form's gap goes inside the animated height, so that closing
          // ends exactly where the next field starts.
          <div className="-mt-5">
            <Reveal open={identifyOpen} onClosed={closedIdentify}>
              <div className="pt-5">
                <IdentifyPanel
                  key={identifyTitle}
                  title={identifyTitle}
                  current={identifyCurrent}
                  gameId={game?.id}
                  onApply={applyIdentified}
                  onClose={() => setIdentifyOpen(false)}
                />
              </div>
            </Reveal>
          </div>
        )}

        {duplicateGame && (
          <Notice tone="error">
            This game already exists.{' '}
            <button
              type="button"
              className="font-medium underline underline-offset-2"
              onClick={() => modal.openGame(duplicateGame)}
            >
              Open it
            </button>
          </Notice>
        )}

        {igdbTwin && (
          <Notice tone="info">
            “<Emoji value={igdbTwin.title} />” is linked to this IGDB game too.{' '}
            <button
              type="button"
              className="font-medium underline underline-offset-2"
              onClick={() => modal.openGame(igdbTwin)}
            >
              Open it
            </button>
          </Notice>
        )}

        <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-3">
          {phone ? (
            <SegmentedControl
              aria-label="Status"
              value={status}
              onChange={setStatus}
              options={STATUS_OPTIONS}
              fill
              className="col-span-full"
            />
          ) : (
            <Select label="Status" value={status} onChange={setStatus} options={STATUS_OPTIONS} />
          )}

          <Field
            label="Score"
            type="number"
            min={0}
            max={10}
            step={0.1}
            placeholder="—"
            value={score}
            onChange={(event) => setScore(event.target.value)}
          />

          <Select
            label="Platform"
            value={platformId}
            onChange={(value) => {
              setPlatformId(value)
              // Picking any other platform drops the one Identify was to
              // create.
              if (value !== PENDING_PLATFORM) setPendingPlatform(null)
            }}
            align="right"
            triggerProps={platformGames.triggerProps}
            onCreate={(name) => {
              setPendingPlatform({ name })
              setPlatformId(PENDING_PLATFORM)
              setPlatformLink(null)
            }}
            options={[
              { value: '', label: '—' },
              ...(platforms.data ?? []).map((platform) => ({ value: String(platform.id), label: platform.name })),
              // Marked "new" like the developers and publishers to create,
              // a mark the name truncates before.
              ...(pendingPlatform ? [{ value: PENDING_PLATFORM, label: pendingPlatform.name, marker: <NewMark raised /> }] : []),
            ]}
          />
          {platformGames.menu}
        </div>

        {/* One above the other below 400px, where side by side the calendar
            button would cover the day. */}
        <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
          <DateField
            label="Release date"
            value={releaseDate}
            onChange={(value) => {
              setReleaseDate(value)
              setReleaseDateTBD(false)
            }}
            undated={releaseDateTBD}
            onUndatedChange={setReleaseDateTBD}
          />
          <DateField
            label="Logged date"
            value={loggedDate}
            onChange={setLoggedDate}
            suggestToday={status === 'played'}
            // The rule playedGames in lib/stats applies. Only a note: a game
            // can be played without its date being known.
            info={status === 'played' && !loggedDate ? 'Played games without a logged date are left out of the Stats charts.' : undefined}
          />
        </div>

        <div className="flex flex-col gap-3">
          {/* Last on a phone, where they take up the most room. */}
          <div className="max-sm:order-last max-sm:mt-2">
            <GenrePicker options={genres.data ?? NO_GENRES} chosen={chosenGenres} onChange={setChosenGenres} />
          </div>
          <MultiSelectDropdown
            kind="developers"
            label="Developers"
            options={developers.data ?? []}
            selectedIds={developerIds}
            onChange={setDeveloperIds}
            placeholder="Select developers…"
            pending={pendingDevelopers}
            onPendingChange={setPendingDevelopers}
            links={developerLinks}
          />
          <MultiSelectDropdown
            kind="publishers"
            label="Publishers"
            options={publishers.data ?? []}
            selectedIds={publisherIds}
            onChange={setPublisherIds}
            placeholder="Select publishers…"
            pending={pendingPublishers}
            onPendingChange={setPendingPublishers}
            links={publisherLinks}
          />
        </div>

        <Textarea
          label="Notes"
          rows={3}
          maxLength={MAX_NOTES}
          links
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
      </fieldset>

      <ActionsBar target={actionsTarget}>
        <ErrorNotice error={saveError} />
        <ErrorNotice error={remove.error} />
        {actionsNotice}

        <div className="flex items-center justify-between gap-2 max-sm:gap-2.5">
          <div className="flex gap-2 max-sm:flex-1">
            <Button
              type="submit"
              form={formId}
              variant="primary"
              className="max-sm:h-11 max-sm:flex-1 max-sm:text-[15px]"
              // A cover still being stored is part of what is saved.
              pending={saving || coverBusy}
              disabled={!canSave}
              data-tooltip={game ? 'Save the game' : 'Create the game'}
              {...saveKey}
            >
              {game ? 'Save' : 'Create'}
            </Button>
            {/* A phone has the ×, its own Back and a swipe. */}
            <Button onClick={onCancel} className="max-sm:hidden">
              Cancel
            </Button>
          </div>

          {/* At once: the notice it leaves undoes it (see useDeleteGame). */}
          {game && (
            <Button
              variant="danger"
              // On a phone, halfway between Save and the edge of the screen,
              // and under the panel's ×.
              className="px-2 max-sm:-mr-3.5 max-sm:size-11 max-sm:rounded-full"
              data-tooltip="Delete this game"
              aria-label="Delete this game"
              onClick={() => remove.mutate(game, { onSuccess: onDeleted })}
              disabled={remove.isPending || offline}
            >
              <TrashIcon />
            </Button>
          )}
        </div>
      </ActionsBar>
    </form>
  )
}

/**
 * The end of the form: what a save or delete went wrong with, and the
 * buttons. With a `target` they are drawn there instead (see actionsTarget);
 * a portal keeps them part of the form for React, and the Save button's
 * `form` attribute for the browser. Its top padding sets off whatever comes
 * first, a notice as much as the buttons.
 */
function ActionsBar({ target, children }: { target: HTMLElement | null | undefined; children: ReactNode }) {
  if (target === undefined) return <div className="flex flex-col gap-5 pt-2">{children}</div>
  if (!target) return null
  return createPortal(<div className="flex flex-col gap-3 pt-2">{children}</div>, target)
}

interface IgdbGameLinkProps {
  id: number
  /** What IGDB calls the game, when it is known. */
  name: string | null
  /** Unlinked on this form, not saved yet: shown struck through, with Undo. */
  unlinked: boolean
  onUnlink: () => void
  onUndo: () => void
}

/**
 * The game's link to IGDB, under its title: the page there, and a way to
 * drop the link (a phone has IgdbGameMenu instead). Which game it is there
 * shows on hover, when its name is known, so that the line itself stays quiet.
 * Dropping it waits for Save like any other field, and reads struck through
 * until then, the way Identify shows what goes away.
 */
function IgdbGameLink({ id, name, unlinked, onUnlink, onUndo }: IgdbGameLinkProps) {
  return (
    <p className="flex items-center gap-1.5 text-xs text-ink-faint">
      {unlinked ? (
        <span data-tooltip={name ? `${name} on IGDB` : undefined} className="line-through decoration-ink-faint">
          Linked to IGDB
        </span>
      ) : (
        <IgdbLink kind="games" id={id} name={name}>
          Linked to IGDB
        </IgdbLink>
      )}
      <span aria-hidden="true">·</span>
      <button
        type="button"
        onClick={unlinked ? onUndo : onUnlink}
        className="transition-colors duration-75 hover:text-ink"
      >
        {unlinked ? 'Undo' : 'Unlink'}
      </button>
    </p>
  )
}
