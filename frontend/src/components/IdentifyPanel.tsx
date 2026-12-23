import { useMemo, useState } from 'react'

import { useGameModal } from '../hooks/useGameModal'
import { useGames } from '../queries/useGames'
import { useLookups } from '../queries/useLookups'
import { useGameCandidates } from '../queries/useMetadata'
import { releaseYear, type IdentifyCurrent, type IdentifyResult } from '../lib/identify'
import type { Game } from '../types/game'
import type { GameCandidate } from '../types/metadata'
import { Dots } from './Dots'
import { Emoji } from './Emoji'
import { IdentifyConfirm, LinkMark } from './IdentifyConfirm'
import { ChevronLeftIcon, XIcon } from './icons'
import { ErrorNotice } from './Notice'

interface IdentifyPanelProps {
  title: string
  current: IdentifyCurrent
  /** The game the form edits, left out of the library's games pointed out
   * among the results; none for a new one. */
  gameId?: number
  onApply: (result: IdentifyResult) => void
  onClose: () => void
}

/**
 * Looks the title up on IGDB and fills in the release date, platform,
 * developers and publishers from the game picked among the results.
 *
 * Two steps, because a title alone is often ambiguous (an original and its
 * remake share one): pick the game, then confirm what it would change. Apply
 * only changes the form; nothing is created or linked until the game is
 * saved.
 */
export function IdentifyPanel({ title, current, gameId, onApply, onClose }: IdentifyPanelProps) {
  const candidates = useGameCandidates(title)
  const [picked, setPicked] = useState<GameCandidate | null>(null)
  const games = useGames()
  const platforms = useLookups('platforms')
  const developers = useLookups('developers')
  const publishers = useLookups('publishers')
  const modal = useGameModal()

  // How many games each platform has, to put the platforms the library
  // uses most first.
  const platformGames = useMemo(() => {
    const counts = new Map<number, number>()
    for (const g of games.data ?? []) {
      if (g.platform_id !== null) counts.set(g.platform_id, (counts.get(g.platform_id) ?? 0) + 1)
    }
    return counts
  }, [games.data])

  // The rest of the library by the IGDB game each is linked to, to point
  // out among the results and on the game picked. The first one found
  // stands for any others linked to the same game.
  const libraryGames = useMemo(() => {
    const byIgdbId = new Map<number, Game>()
    for (const g of games.data ?? []) {
      if (g.id !== gameId && g.igdb_id !== null && !byIgdbId.has(g.igdb_id)) byIgdbId.set(g.igdb_id, g)
    }
    return byIgdbId
  }, [games.data, gameId])

  // The game the form is linked to already goes first, to confirm in one
  // click; the rest keep IGDB's order.
  const ordered = candidates.data
    ? [
        ...candidates.data.filter((c) => c.igdb_id === current.igdbId),
        ...candidates.data.filter((c) => c.igdb_id !== current.igdbId),
      ]
    : []

  return (
    <div className="flex flex-col gap-3 rounded-control bg-sunken p-3">
      <div className="flex h-6 items-center justify-between gap-2">
        {picked ? (
          // The picked game, which is also the way back to the others: the
          // title section below may well show the game's own title instead.
          <button
            type="button"
            onClick={() => setPicked(null)}
            data-tooltip="Back to the results"
            className="-ml-1 inline-flex min-w-0 items-center gap-1 rounded-control px-1 text-[13px] font-medium text-ink-muted hover:text-ink"
          >
            <ChevronLeftIcon className="size-3.5 shrink-0" />
            <span className="truncate">
              {picked.name}
              {releaseYear(picked) && <span className="font-normal text-ink-faint"> ({releaseYear(picked)})</span>}
            </span>
          </button>
        ) : (
          <span className="min-w-0 truncate text-[13px] font-medium text-ink-muted">
            IGDB results for “<Emoji value={title} />”
          </span>
        )}
        <button
          type="button"
          onClick={onClose}
          data-tooltip="Close"
          aria-label="Close"
          className="shrink-0 rounded-control p-1 text-ink-faint hover:bg-hover hover:text-ink"
        >
          <XIcon className="size-3.5" />
        </button>
      </div>

      {/* Keyed by step, so that each one fades in as the panel resizes
          around it. */}
      <div key={picked?.igdb_id ?? 'results'} className="animate-[gl-appear_150ms_ease-out] motion-reduce:animate-none">
        {picked ? (
          <IdentifyConfirm
            candidate={picked}
            current={current}
            libraryGame={libraryGames.get(picked.igdb_id)}
            onOpenGame={modal.openGame}
            platforms={platforms.data ?? []}
            platformGames={platformGames}
            developers={developers.data ?? []}
            publishers={publishers.data ?? []}
            onApply={onApply}
            onCancel={onClose}
          />
        ) : candidates.isPending ? (
          <p className="text-sm text-ink-faint">
            Searching IGDB
            <Dots />
          </p>
        ) : candidates.isError ? (
          <ErrorNotice error={candidates.error} />
        ) : ordered.length === 0 ? (
          <p className="text-sm text-ink-faint">No games found on IGDB.</p>
        ) : (
          <ul className="-mx-1 flex max-h-80 flex-col overflow-y-auto">
            {ordered.map((candidate) => (
              <li key={candidate.igdb_id}>
                <CandidateRow
                  candidate={candidate}
                  linked={candidate.igdb_id === current.igdbId}
                  libraryGame={libraryGames.get(candidate.igdb_id)}
                  onPick={() => setPicked(candidate)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

interface CandidateRowProps {
  candidate: GameCandidate
  /** Whether it is the game the form is linked to. */
  linked: boolean
  /** Another game of the library linked to it, if any. */
  libraryGame?: Game
  onPick: () => void
}

function CandidateRow({ candidate, linked, libraryGame, onPick }: CandidateRowProps) {
  // Platforms by IGDB's short names, which a phone's width has room for.
  const platforms = candidate.platforms.map((platform) => platform.abbreviation || platform.name).join(', ')
  const details = [releaseYear(candidate), platforms].filter(Boolean).join(' · ')

  return (
    <button
      type="button"
      onClick={onPick}
      className="flex w-full items-center gap-3 rounded-control px-1 py-1.5 text-left transition-colors duration-75 hover:bg-hover"
    >
      {/* Shown straight from IGDB rather than through the API: it is only
          there to tell candidates apart, and never stored. */}
      {candidate.cover_url ? (
        <img
          src={candidate.cover_url}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-12 w-9 shrink-0 rounded-[3px] bg-hover object-cover"
        />
      ) : (
        <span className="h-12 w-9 shrink-0 rounded-[3px] bg-hover" />
      )}
      <span className="flex min-w-0 flex-col">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="truncate text-sm font-medium text-ink"><Emoji value={candidate.name} /></span>
          {linked && <LinkMark title="The game is already linked to this one">linked</LinkMark>}
          {!linked && libraryGame && (
            <span data-tooltip={`In the library as “${libraryGame.title}”`} className="shrink-0 text-xs text-ink-faint">
              In the library
            </span>
          )}
        </span>
        {details && <span className="truncate text-xs text-ink-faint">{details}</span>}
      </span>
    </button>
  )
}
