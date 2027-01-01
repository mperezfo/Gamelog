import { useState } from 'react'

import { Button } from '../../components/Button'
import { CountryFlag } from '../../components/CountryFlag'
import { CoverImage } from '../../components/CoverImage'
import { Emoji } from '../../components/Emoji'
import { Empty } from '../../components/Empty'
import { XIcon } from '../../components/icons'
import { LookupIcon } from '../../components/LookupIcon'
import { ErrorNotice } from '../../components/Notice'
import { Section } from '../../components/Section'
import { useDeleted, useEmptyDeleted, useForgetDeleted, useRestoreDeleted } from '../../queries/useDeleted'
import { useOffline } from '../../queries/useOffline'
import { usePreference } from '../../queries/useSession'
import { coverFocalStyle } from '../../lib/cover'
import { dayKey } from '../../lib/dates'
import { ago, formatDate, formatDayOf, formatTime } from '../../lib/format'
import type { DateFormat } from '../../types/auth'
import type { DeletedItem, DeletedKind } from '../../types/deleted'

const KIND_NAMES: Record<DeletedKind, string> = {
  game: 'Game',
  platform: 'Platform',
  genre: 'Genre',
  developer: 'Developer',
  publisher: 'Publisher',
}

/** How long until something is deleted for good, in the largest whole unit,
 * and whether that is soon. */
function timeLeft(iso: string): { text: string; soon: boolean } {
  const hours = (new Date(iso).getTime() - Date.now()) / 3_600_000
  if (hours < 1) return { text: 'less than an hour left', soon: true }
  if (hours < 23.5) {
    const whole = Math.round(hours)
    return { text: `${whole} ${whole === 1 ? 'hour' : 'hours'} left`, soon: true }
  }
  const days = Math.round(hours / 24)
  return { text: `${days} ${days === 1 ? 'day' : 'days'} left`, soon: days <= 3 }
}


/** When something is deleted for good: the day, or within a day the hour,
 * "today at 21:15" or "tomorrow at 09:00". */
function when(iso: string, dateFormat: DateFormat): string {
  const at = new Date(iso)
  if (at.getTime() - Date.now() >= 86_400_000) return `on ${formatDate(dayKey(at), dateFormat)}`
  const day = dayKey(at) === dayKey(new Date()) ? 'today' : 'tomorrow'
  return `${day} at ${formatTime(at)}`
}

/** What was deleted from the library, to restore or delete for good. */
export function DeletedGroup() {
  const deleted = useDeleted()
  const offline = useOffline()
  const items = deleted.data?.items ?? []
  const days = deleted.data?.keep_days ?? 0

  return (
    <Section
      asPage
      title="Deleted"
      description={
        days > 0
          ? `Deleted items are kept here for ${days} ${days === 1 ? 'day' : 'days'}. During that time, they can be restored.`
          : 'Deleted items are kept here. They can be restored.'
      }
    >
      {!offline && <ErrorNotice error={deleted.error} />}
      {deleted.data && items.length === 0 && <Empty>Nothing deleted.</Empty>}
      {items.length > 0 && (
        <>
          <ul className="flex flex-col">
            {items.map((item) => (
              <DeletedRow key={item.id} item={item} />
            ))}
          </ul>
          <EmptyDeleted count={items.length} />
        </>
      )}
    </Section>
  )
}

/** One deleted item: what it was, when, and the way back. */
function DeletedRow({ item }: { item: DeletedItem }) {
  const dateFormat = usePreference('date_format')
  const [confirming, setConfirming] = useState(false)
  const restore = useRestoreDeleted()
  const left = item.expires_at ? timeLeft(item.expires_at) : null
  const forget = useForgetDeleted()

  return (
    <li className="group border-b border-line last:border-0">
      <div className="flex items-center gap-3 py-2">
        <Thumbnail item={item} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-ink">
            <Emoji value={item.name} />
          </p>
          <p className="text-xs text-ink-faint">
            {KIND_NAMES[item.kind]}
            {' · '}
            <span data-tooltip={formatDayOf(item.deleted_at, dateFormat)}>{ago(item.deleted_at)}</span>
            {/* Only what is about to go says so; the rest fades in while the
                row is pointed at or has focus. A phone, with nothing to
                point, leaves it out rather than keep room for it. */}
            {left && item.expires_at && (
              <span
                className={
                  left.soon
                    ? 'text-danger'
                    : 'opacity-0 transition-opacity duration-150 ease-out group-focus-within:opacity-100 group-hover:opacity-100 max-sm:hidden'
                }
              >
                {' · '}
                <span data-tooltip={`Will be deleted for good ${when(item.expires_at, dateFormat)}`}>{left.text}</span>
              </span>
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button pending={restore.isPending} onClick={() => restore.mutate(item)}>
            Restore
          </Button>
          <Button
            variant="ghost"
            className="px-2"
            data-tooltip="Delete for good"
            aria-label={`Delete ${item.name} for good`}
            onClick={() => setConfirming((shown) => !shown)}
          >
            <XIcon />
          </Button>
        </div>
      </div>

      {confirming && (
        <div className="flex flex-col gap-2 pb-3 sm:max-w-[420px]">
          <p className="text-[13px] leading-relaxed text-ink-muted">
            <span className="font-medium text-ink">
              <Emoji value={item.name} />
            </span>{' '}
            cannot be restored afterwards.
          </p>
          <ErrorNotice error={forget.error} />
          <div className="flex gap-2">
            <Button
              variant="danger"
              className="border border-danger/30"
              pending={forget.isPending}
              onClick={() => forget.mutate(item)}
            >
              Delete for good
            </Button>
            <Button
              onClick={() => {
                setConfirming(false)
                forget.reset()
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
    </li>
  )
}

/** A game's cover, or a record's icon or flag, in a slot as wide as a cover. */
function Thumbnail({ item }: { item: DeletedItem }) {
  if (item.game) {
    return (
      <CoverImage
        url={item.game.cover_image_url}
        game={item.game}
        size="sm"
        className="h-9 w-7 shrink-0 rounded-[3px] bg-sunken"
        style={coverFocalStyle(item.game)}
        iconClassName="size-3.5"
      />
    )
  }
  const record = item.record
  return (
    <span aria-hidden="true" className="flex h-9 w-7 shrink-0 items-center justify-center">
      {record?.icon && <LookupIcon value={record.icon} color={record.color} />}
      {record?.country && <CountryFlag code={record.country} decorative />}
    </span>
  )
}

/** Deleting everything for good, confirmed in place. */
function EmptyDeleted({ count }: { count: number }) {
  const [confirming, setConfirming] = useState(false)
  const empty = useEmptyDeleted()

  if (!confirming) {
    return (
      <div>
        <Button onClick={() => setConfirming(true)}>Empty</Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2 sm:max-w-[420px]">
      <p className="text-[13px] leading-relaxed text-ink-muted">
        {count === 1 ? 'The item cannot' : `None of the ${count} items can`} be restored afterwards.
      </p>
      <ErrorNotice error={empty.error} />
      <div className="flex gap-2">
        <Button
          variant="danger"
          className="border border-danger/30"
          pending={empty.isPending}
          onClick={() => empty.mutate(undefined, { onSuccess: () => setConfirming(false) })}
        >
          Empty
        </Button>
        <Button
          onClick={() => {
            setConfirming(false)
            empty.reset()
          }}
        >
          Cancel
        </Button>
      </div>
    </div>
  )
}
