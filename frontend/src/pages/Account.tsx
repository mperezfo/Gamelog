import type { ComponentType, MouseEvent } from 'react'
import { Link, useParams } from 'react-router-dom'

import { NotFound } from '../components/NotFound'
import { PageContainer } from '../components/PageContainer'
import { PhoneHeader } from '../components/PageHeader'
import { Section } from '../components/Section'
import {
  ArchiveIcon,
  BookIcon,
  BulbIcon,
  ChevronRightIcon,
  InfoIcon,
  KeyIcon,
  LockIcon,
  SignOutIcon,
  SlidersIcon,
  TrashIcon,
  UserIcon,
} from '../components/icons'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useApiTokens } from '../queries/useApiTokens'
import { useDeleted } from '../queries/useDeleted'
import { useScheduledBackups } from '../queries/useBackup'
import { useHealth, useOffline } from '../queries/useOffline'
import { requestScrollToTop } from '../hooks/useScrollToTop'
import { useSectionLink } from '../hooks/useSectionLink'
import { useLogout, usePreference, useSession } from '../queries/useSession'
import { daysBetween, today } from '../lib/dates'
import { formatDate } from '../lib/format'
import { useThemeChoice } from '../theme/themeContext'
import type { ApiToken } from '../types/apiToken'
import type { User } from '../types/auth'
import type { ScheduledBackups } from '../types/backup'
import type { DeletedItem } from '../types/deleted'
import { AboutGroup } from './account/AboutGroup'
import { ApiTokensGroup } from './account/ApiTokensGroup'
import { BackupsGroup } from './account/BackupsGroup'
import { DeletedGroup } from './account/DeletedGroup'
import { GuideGroup } from './account/GuideGroup'
import { PreferencesGroup } from './account/PreferencesGroup'
import { ProfileForm } from './account/ProfileForm'
import { SecurityGroup } from './account/SecurityGroup'
import { TipsGroup } from './account/TipsGroup'

type GroupId =
  | 'profile'
  | 'preferences'
  | 'security'
  | 'api-tokens'
  | 'backups'
  | 'deleted'
  | 'guide'
  | 'tips'
  | 'about'

/** The groups of the Account page, each at its own address. */
const GROUPS: { id: GroupId; label: string; icon: ComponentType<{ className?: string }> }[] = [
  { id: 'profile', label: 'Profile', icon: UserIcon },
  { id: 'preferences', label: 'Preferences', icon: SlidersIcon },
  { id: 'security', label: 'Security', icon: LockIcon },
  { id: 'api-tokens', label: 'API tokens', icon: KeyIcon },
  { id: 'backups', label: 'Backups', icon: ArchiveIcon },
  { id: 'deleted', label: 'Deleted', icon: TrashIcon },
  { id: 'guide', label: 'User guide', icon: BookIcon },
  { id: 'tips', label: 'Tips', icon: BulbIcon },
  { id: 'about', label: 'About', icon: InfoIcon },
]

const THEME_NAMES = { light: 'Light theme', dark: 'Dark theme', system: 'System theme' }

/** How the scheduled backups are doing, in a few words. */
function backupsSummary(scheduled: ScheduledBackups | undefined): string {
  if (!scheduled) return 'Download or restore everything'
  if (!scheduled.enabled) return 'Scheduled backups off'
  const newest = scheduled.backups[0]
  if (!newest) return scheduled.overdue ? 'No backup yet' : 'First backup on its way'
  const days = daysBetween(newest.date, today())
  if (days <= 0) return 'Last backup today'
  if (days === 1) return 'Last backup yesterday'
  return `Last backup ${days} days ago`
}

/** How many tokens there are, in a few words. */
function tokensSummary(tokens: ApiToken[] | undefined): string {
  if (!tokens || tokens.length === 0) return 'For scripts and other services'
  return tokens.length === 1 ? '1 token' : `${tokens.length} tokens`
}

/** How many deleted items there are, in a few words. */
function deletedSummary(items: DeletedItem[] | undefined): string {
  if (!items || items.length === 0) return 'Nothing deleted'
  return items.length === 1 ? '1 item' : `${items.length} items`
}

/** A group's one line in the phone's list: what it holds at a glance. */
function useSummaries(user: User | null | undefined): Record<GroupId, string> {
  const { theme } = useThemeChoice()
  const dateFormat = usePreference('date_format')
  const { data: health } = useHealth()
  const version = health?.version === 'dev' ? 'Development build' : health?.version && `Version ${health.version}`
  const { data: scheduled } = useScheduledBackups()
  const { data: tokens } = useApiTokens()
  const { data: deleted } = useDeleted()

  return {
    profile: user?.name ?? '',
    preferences: `${THEME_NAMES[theme]}, ${formatDate('2023-12-31', dateFormat)}`,
    security: user ? `Signs in as ${user.username}` : '',
    'api-tokens': tokensSummary(tokens),
    backups: backupsSummary(scheduled),
    deleted: deletedSummary(deleted?.items),
    guide: 'How everything works',
    tips: 'Gestures and hidden menus',
    about: version || 'Version and API',
  }
}

/**
 * Everything one account can do to itself, in groups: its profile, its
 * preferences, its password, its backups, the guide, and what it runs on.
 *
 * On a phone, `/account` lists the groups, with the way out of the account
 * after them, and each opens on its own. From `sm` up, the groups sit in a
 * column beside the open one, and `/account` opens the first. The column stays
 * in view as a long group scrolls, unless the window is too short for all of it
 * (a phone on its side).
 */
export function Account() {
  const { group: param } = useParams()
  const group = GROUPS.find(({ id }) => id === param)
  useDocumentTitle(group ? `Account · ${group.label}` : param ? 'Page not found' : 'Account')
  const session = useSession()
  const offline = useOffline()
  const summaries = useSummaries(session.data)
  const { guardLeave } = useSectionLink()

  if (param && !group) return <NotFound />
  if (!session.data) return null
  const user = session.data
  const shown = group ?? GROUPS[0]

  return (
    <PageContainer>
      <PhoneHeader title={group ? group.label : 'Account'} back={group && '/account'} />
      <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:gap-10">
        <nav
          aria-label="Account"
          className={`${group ? 'hidden sm:flex' : 'flex'} -mx-3 flex-col gap-0.5 sm:top-10 sm:[@media(height>=24rem)]:sticky sm:mx-0 sm:w-40 sm:shrink-0`}
        >
          {GROUPS.map(({ id, label, icon: Icon }) => {
            const to = `/account/${id}`
            const current = id === shown.id
            return (
              <Link
                key={id}
                to={to}
                aria-current={current ? 'page' : undefined}
                onClick={(event: MouseEvent<HTMLAnchorElement>) => {
                  guardLeave(event, to)
                  if (current) requestScrollToTop()
                }}
                className={[
                  'flex items-center gap-3 rounded-control px-3 py-3 fade-after hover:bg-hover',
                  'sm:h-8 sm:gap-2 sm:px-2 sm:py-0',
                  current ? 'sm:bg-hover sm:text-ink' : 'sm:text-ink-muted sm:hover:text-ink',
                ].join(' ')}
              >
                <Icon className="size-5 shrink-0 text-ink-muted sm:size-4 sm:text-current" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm font-medium text-ink sm:font-normal sm:text-current">{label}</span>
                  <span className="truncate text-[13px] text-ink-muted sm:hidden">{summaries[id]}</span>
                </span>
                <ChevronRightIcon className="size-4 shrink-0 text-ink-faint sm:hidden" />
              </Link>
            )
          })}
          <SignOutRow />
        </nav>

        <div className={`${group ? 'flex' : 'hidden sm:flex'} min-w-0 flex-1 flex-col gap-6`}>
          {/* Everything but About saves to the account, so offline it is
              all disabled at once. */}
          <fieldset disabled={offline && shown.id !== 'about'} className="flex min-w-0 flex-col gap-10">
            {/* Keyed by address: the first group is also what `/account`
                shows, and going between the two after discarding its
                changes must not keep them. */}
            <GroupContent key={param ?? ''} id={shown.id} user={user} />
          </fieldset>
        </div>
      </div>
    </PageContainer>
  )
}

/** Signs out from the phone's list: the sidebar has a button for it. */
function SignOutRow() {
  const signOut = useLogout()
  const offline = useOffline()
  return (
    <button
      type="button"
      onClick={() => signOut.mutate()}
      disabled={signOut.isPending || offline}
      className="mt-2 flex items-center gap-3 rounded-control px-3 py-3 text-left text-sm font-medium text-ink disabled:opacity-45 sm:hidden"
    >
      <SignOutIcon className="size-5 shrink-0 text-ink-muted" />
      Sign out
    </button>
  )
}

function GroupContent({ id, user }: { id: GroupId; user: User }) {
  switch (id) {
    case 'profile':
      return (
        <Section asPage title="Profile" description="The name and picture shown across the app.">
          <ProfileForm user={user} />
        </Section>
      )
    case 'preferences':
      return <PreferencesGroup />
    case 'security':
      return <SecurityGroup user={user} />
    case 'api-tokens':
      return <ApiTokensGroup />
    case 'backups':
      return <BackupsGroup />
    case 'deleted':
      return <DeletedGroup />
    case 'guide':
      return <GuideGroup />
    case 'tips':
      return <TipsGroup />
    case 'about':
      return <AboutGroup />
  }
}
