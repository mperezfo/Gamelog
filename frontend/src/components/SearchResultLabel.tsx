import type { SearchResult } from '../hooks/useLibrarySearch'
import { coverFocalStyle } from '../lib/cover'
import type { FuzzyMatch } from '../lib/fuzzy'
import { STATUS_DOT, STATUS_LABELS, type Game } from '../types/game'
import type { Lookup, LookupKind } from '../types/lookup'
import { CountryFlag } from './CountryFlag'
import { CoverImage } from './CoverImage'
import { HighlightMatch } from './HighlightMatch'
import { LookupIcon } from './LookupIcon'
import { PlatformBadge } from './PlatformBadge'

/** What a lookup row says it is. */
const KIND_LABEL: Record<LookupKind, string> = {
  developers: 'Developer',
  publishers: 'Publisher',
  platforms: 'Platform',
  genres: 'Genre',
}

/** What a row of the search says of its result. */
export function SearchResultLabel({ result }: { result: SearchResult }) {
  if (result.type === 'game') return <GameResult game={result.game} match={result.match} />
  return <LookupResult kind={result.kind} item={result.item} match={result.match} />
}

function GameResult({ game, match }: { game: Game; match: FuzzyMatch }) {
  return (
    <>
      <CoverImage
        url={game.cover_image_url}
        game={game}
        size="sm"
        className="h-8 w-6 rounded-[3px] bg-sunken"
        style={coverFocalStyle(game)}
        iconClassName="size-3.5"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate">
          <HighlightMatch text={game.title} indices={match.indices} />
        </span>
        <span className="flex items-center gap-1.5 text-xs text-ink-faint">
          <span className={`size-1.5 shrink-0 rounded-full ${STATUS_DOT[game.status]}`} aria-hidden="true" />
          {STATUS_LABELS[game.status]}
        </span>
      </span>
    </>
  )
}

/** A developer, publisher, platform or genre, drawn the way its own page
 * lists it (a platform as its badge, a genre with its icon, a company with
 * its flag), and what kind of record it is. */
function LookupResult({ kind, item, match }: { kind: LookupKind; item: Lookup; match: FuzzyMatch }) {
  return (
    <>
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        {kind === 'platforms' ? (
          <PlatformBadge platform={item} highlight={match.indices} />
        ) : (
          <>
            {item.country && <CountryFlag code={item.country} />}
            {item.icon && (
              <span aria-hidden="true" className="shrink-0">
                <LookupIcon value={item.icon} color={item.color} />
              </span>
            )}
            <span className="truncate">
              <HighlightMatch text={item.name} indices={match.indices} />
            </span>
          </>
        )}
      </span>
      <span className="shrink-0 text-xs text-ink-faint">{KIND_LABEL[kind]}</span>
    </>
  )
}
