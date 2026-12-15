import type { ComponentType, MouseEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'

import { ApiStatus } from '../components/ApiStatus'
import { ExportBackup, RestoreBackup, ScheduledBackupsSection } from '../components/Backup'
import { ChangePassword } from '../components/ChangePassword'
import { PageContainer } from '../components/PageContainer'
import { ProfileForm } from '../components/ProfileForm'
import { Section } from '../components/Section'
import { SimulateCrash } from '../components/SimulateCrash'
import { SimulateOffline } from '../components/SimulateOffline'
import { SimulateScheduledBackups } from '../components/SimulateScheduledBackups'
import {
  ArchiveIcon,
  BulbIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  InfoIcon,
  KeyIcon,
  LockIcon,
  SlidersIcon,
  TrashIcon,
  UserIcon,
} from '../components/icons'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useApiTokens } from '../hooks/useApiTokens'
import { useDeleted } from '../hooks/useDeleted'
import { useScheduledBackups } from '../hooks/useBackup'
import { useHealth } from '../hooks/useHealth'
import { useOffline } from '../hooks/useOffline'
import { useSectionLink } from '../hooks/useSectionLink'
import { usePreference, useSession } from '../hooks/useSession'
import { dayKey } from '../lib/calendar'
import { formatDate } from '../lib/format'
import { useThemeChoice } from '../theme/themeContext'
import type { ApiToken } from '../types/apiToken'
import type { User } from '../types/auth'
import type { ScheduledBackups } from '../types/backup'
import type { DeletedItem } from '../types/deleted'
import { ApiTokensGroup } from './account/ApiTokensGroup'
import { DeletedGroup } from './account/DeletedGroup'
import { PreferencesGroup } from './account/PreferencesGroup'
import { TipsGroup } from './account/TipsGroup'

type GroupId = 'profile' | 'preferences' | 'security' | 'api-tokens' | 'backups' | 'deleted' | 'tips' | 'about'

/** The groups of the Account page, each at its own address. */
const GROUPS: { id: GroupId; label: string; icon: ComponentType<{ className?: string }> }[] = [
  { id: 'profile', label: 'Profile', icon: UserIcon },
  { id: 'preferences', label: 'Preferences', icon: SlidersIcon },
  { id: 'security', label: 'Security', icon: LockIcon },
  { id: 'api-tokens', label: 'API tokens', icon: KeyIcon },
  { id: 'backups', label: 'Backups', icon: ArchiveIcon },
  { id: 'deleted', label: 'Deleted', icon: TrashIcon },
  { id: 'tips', label: 'Tips', icon: BulbIcon },
  { id: 'about', label: 'About', icon: InfoIcon },
]

const THEME_NAMES = { light: 'Light theme', dark: 'Dark theme', system: 'System theme' }

/** How the scheduled backups are doing, in a few words. */
function backupsSummary(scheduled: ScheduledBackups | undefined): string {
  if (!scheduled) return 'Export or restore everything'
  if (!scheduled.enabled) return 'Scheduled backups off'
  const newest = scheduled.backups[0]
  if (!newest) return scheduled.overdue ? 'No backup yet' : 'First backup on its way'
  const days = Math.round((new Date(dayKey(new Date())).getTime() - new Date(newest.date).getTime()) / 86_400_000)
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
    tips: 'Shortcuts and gestures',
    about: version || 'Version and API',
  }
}

/**
 * Everything one account can do to itself, in groups: its profile, its
 * preferences, its password, its backups, and what it runs on.
 *
 * On a phone, `/account` lists the groups and each opens on its own, with a
 * way back to the list. From `sm` up, the groups sit in a column beside the
 * open one, and `/account` opens the first.
 */
export function Account() {
  const { group: param } = useParams()
  const group = GROUPS.find(({ id }) => id === param)
  useDocumentTitle(group ? `Account · ${group.label}` : 'Account')
  const session = useSession()
  const offline = useOffline()
  const summaries = useSummaries(session.data)
  const { guardLeave } = useSectionLink()

  if (param && !group) return <Navigate to="/account" replace />
  if (!session.data) return null
  const user = session.data
  const shown = group ?? GROUPS[0]

  return (
    <PageContainer>
      <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:gap-10">
        <nav
          aria-label="Account"
          className={`${group ? 'hidden sm:flex' : 'flex'} -mx-3 flex-col gap-0.5 sm:mx-0 sm:w-40 sm:shrink-0`}
        >
          {GROUPS.map(({ id, label, icon: Icon }) => {
            const to = `/account/${id}`
            const current = id === shown.id
            return (
              <Link
                key={id}
                to={to}
                state={{ fromAccountList: true }}
                aria-current={current ? 'page' : undefined}
                onClick={(event: MouseEvent<HTMLAnchorElement>) => guardLeave(event, to)}
                className={[
                  'flex items-center gap-3 rounded-control px-3 py-3 transition-colors duration-75 hover:bg-hover',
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
        </nav>

        <div className={`${group ? 'flex' : 'hidden sm:flex'} min-w-0 flex-1 flex-col gap-6`}>
          {group && <BackToList />}
          {/* Everything but About saves to the account, so offline it is
              all disabled at once. */}
          <fieldset disabled={offline && shown.id !== 'about'} className="flex min-w-0 flex-col gap-10">
            <GroupContent id={shown.id} user={user} />
          </fieldset>
        </div>
      </div>
    </PageContainer>
  )
}

/** On a phone, the way from a group back to the list: Back, when the list
 * is where it came from, so that the history does not fill up with it. */
function BackToList() {
  const navigate = useNavigate()
  const { state } = useLocation()

  return (
    <Link
      to="/account"
      onClick={(event) => {
        if (!(state as { fromAccountList?: boolean } | null)?.fromAccountList) return
        event.preventDefault()
        navigate(-1)
      }}
      className="-ml-1 flex w-fit items-center gap-1 rounded-control py-1 pr-2 pl-1 text-sm text-ink-muted transition-colors duration-75 hover:text-ink sm:hidden"
    >
      <ChevronLeftIcon className="size-4" />
      Account
    </Link>
  )
}

function GroupContent({ id, user }: { id: GroupId; user: User }) {
  switch (id) {
    case 'profile':
      return (
        <Section title="Profile" description="Name and picture shown throughout the application.">
          <ProfileForm user={user} />
        </Section>
      )
    case 'preferences':
      return <PreferencesGroup />
    case 'security':
      return (
        <>
          <Section
            title="Username"
            description="Used to sign in. Shown nowhere else in the application; only the admin can change it."
          >
            <p className="text-sm font-medium text-ink">{user.username}</p>
          </Section>
          <Section title="Password" description="Changing it signs out every other browser signed in to this account.">
            <ChangePassword />
          </Section>
        </>
      )
    case 'api-tokens':
      return <ApiTokensGroup />
    case 'backups':
      return (
        <>
          <ScheduledBackupsSection />
          <Section
            title="Export"
            description="The whole account as one file: games, lists, profile and password, with every cover and avatar."
          >
            <ExportBackup />
          </Section>
          <Section
            title="Restore"
            description="Replaces everything in this account with what a backup made here holds."
          >
            <RestoreBackup />
          </Section>
        </>
      )
    case 'deleted':
      return <DeletedGroup />
    case 'tips':
      return <TipsGroup />
    case 'about':
      return <AboutGroup />
  }
}

/** What the application runs on (its version and its API), and the guide
 * to it. */
function AboutGroup() {
  const { data: health } = useHealth()
  const version = health?.version === 'dev' ? 'Development' : health?.version

  return (
    <Section title="About">
      <dl className="grid w-fit grid-cols-[auto_auto] items-center gap-x-6 gap-y-3 text-sm">
        <dt className="text-ink-muted">Version</dt>
        <dd className="text-ink">{version ?? '…'}</dd>
        <dt className="text-ink-muted">API</dt>
        <dd className="flex items-center gap-4">
          <ApiStatus />
          <a href="/api/docs" target="_blank" rel="noopener noreferrer" className="text-xs text-accent hover:underline">
            API docs
          </a>
        </dd>
        <dt className="text-ink-muted">Help</dt>
        <dd>
          <Link to="/guide" className="text-accent hover:underline">
            User guide
          </Link>
        </dd>
      </dl>
      {import.meta.env.DEV && (
        <div className="flex flex-col items-start gap-3 border-t border-line pt-4">
          <SimulateOffline />
          <SimulateCrash />
          <SimulateScheduledBackups />
        </div>
      )}
    </Section>
  )
}
