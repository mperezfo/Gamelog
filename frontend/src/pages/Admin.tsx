import { useState, type FormEvent } from 'react'

import { errorMessage } from '../api/client'
import { inviteLink } from '../api/users'
import { Button } from '../components/Button'
import { RowActions } from '../components/RowActions'
import { ChangePassword } from '../components/ChangePassword'
import { CopyField } from '../components/CopyField'
import { Field } from '../components/Field'
import { InfoIcon, KeyIcon, PencilIcon, TrashIcon, XIcon } from '../components/icons'
import { Loading } from '../components/Loading'
import { ErrorNotice } from '../components/Notice'
import { PageContainer } from '../components/PageContainer'
import { RecoveryCodes } from '../components/RecoveryCodes'
import { Section } from '../components/Section'
import { showOnce } from '../components/showOnce'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { usePreference } from '../queries/useSession'
import { usePasswordMinLength } from '../queries/useSetup'
import {
  useCreateUser,
  useDeleteUser,
  useNewInviteLink,
  useRenameUser,
  useResetUserPassword,
  useUnlockUser,
  useUsers,
} from '../queries/useUsers'
import { formatDayOf, formatTime } from '../lib/format'
import { MAX_PASSWORD, MAX_USERNAME, type Account, type Invite, type User } from '../types/auth'

/**
 * What the admin sees: the accounts, and nothing else.
 *
 * The admin owns no library, so there is no game anywhere on this screen. The
 * API enforces that rather than trusting this page to leave it out.
 */
export function Admin({ admin }: { admin: User }) {
  useDocumentTitle('Accounts')
  const users = useUsers()
  // The invite link just made, shown under its account this once: only its
  // hash is kept.
  const [fresh, setFresh] = useState<{ id: number; invite: Invite } | null>(null)

  return (
    <PageContainer>
      <div className="flex flex-col gap-10">
        <Section
          title="Accounts"
          description="Everyone who can sign in to this server. Each account has its own library, which nobody else can see."
        >
          {users.isPending && <Loading />}
          <ErrorNotice error={users.error} />

          {users.data && (
            <ul className="flex flex-col">
              {users.data.map((user) => (
                <UserRow
                  key={user.id}
                  user={user}
                  isSelf={user.id === admin.id}
                  invite={fresh?.id === user.id ? fresh.invite : undefined}
                  onInvite={(invite) => setFresh(invite && { id: user.id, invite })}
                />
              ))}
            </ul>
          )}

          <CreateUser onInvite={(id, invite) => setFresh({ id, invite })} />
        </Section>

        <Section
          title="Admin password"
          description="Changing it signs this account out of every other browser."
        >
          <ChangePassword />
        </Section>

        <Section
          title="Recovery codes"
          description="If the password is lost, a recovery code sets a new one. Each code works once. A command on the server can also reset it."
        >
          <RecoveryCodes />
        </Section>
      </div>
    </PageContainer>
  )
}

/** The time of day a lock ends, which is never more than minutes away. */

const DAY_MS = 24 * 60 * 60 * 1000

/** How long an invite link has left, or that it has run out. */
function inviteState(expiresAt: string): { label: string; expired: boolean } {
  const days = Math.ceil((new Date(expiresAt).getTime() - Date.now()) / DAY_MS)
  if (days <= 0) return { label: 'Invited · link expired', expired: true }
  return { label: `Invited · link expires in ${days} ${days === 1 ? 'day' : 'days'}`, expired: false }
}

interface UserRowProps {
  user: Account
  isSelf: boolean
  /** Its invite link, when one was just made. */
  invite?: Invite
  onInvite: (invite: Invite | null) => void
}

/** One account, with the things that can be done to it. */
function UserRow({ user, isSelf, invite, onInvite }: UserRowProps) {
  const dateFormat = usePreference('date_format')
  const [panel, setPanel] = useState<'none' | 'rename' | 'reset' | 'delete'>('none')
  const unlock = useUnlockUser()
  const newLink = useNewInviteLink()
  const cancel = useDeleteUser()
  const invited = user.invite_expires_at ? inviteState(user.invite_expires_at) : null

  return (
    <li className="group border-b border-line last:border-0">
      <div className="flex items-center justify-between gap-3 py-2.5">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm text-ink">
            <span className="truncate font-medium">{user.username}</span>
            {user.is_admin && (
              <span className="shrink-0 rounded-[3px] bg-sunken px-1.5 py-0.5 text-[11px] font-medium text-ink-muted">
                Admin
              </span>
            )}
          </p>
          <p className="mt-0.5 text-xs text-ink-faint">
            Added {formatDayOf(user.created_at, dateFormat)}
          </p>
          {user.locked_until && (
            <p className="mt-0.5 text-xs text-danger">
              Locked until {formatTime(user.locked_until)} after too many failed sign-ins
            </p>
          )}
          {invited && (
            <p className={`mt-0.5 text-xs ${invited.expired ? 'text-danger' : 'text-ink-faint'}`}>{invited.label}</p>
          )}
          {unlock.isError && <p className="mt-0.5 text-xs text-danger">{errorMessage(unlock.error)}</p>}
          {newLink.isError && <p className="mt-0.5 text-xs text-danger">{errorMessage(newLink.error)}</p>}
          {cancel.isError && <p className="mt-0.5 text-xs text-danger">{errorMessage(cancel.error)}</p>}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {/*
            Only there when something is wrong. On the admin's own row too,
            locked from another address while signed in here.
          */}
          {user.locked_until && (
            <Button disabled={unlock.isPending} onClick={() => unlock.mutate(user.id)}>
              {unlock.isPending ? 'Unlocking…' : 'Unlock'}
            </Button>
          )}

          {/*
            Nothing on your own row. Resetting your own password here would end
            the session doing it and drop you back on the login screen mid-click;
            the section below does the same thing properly, and deleting yourself
            is refused by the API anyway.
          */}
          {/* Nobody can have used the account yet, so cancelling the invite
              deletes it without asking. */}
          {user.invite_expires_at && (
            <>
              <Button disabled={newLink.isPending} onClick={() => newLink.mutate(user.id, { onSuccess: onInvite })}>
                {newLink.isPending ? 'Creating…' : 'New link'}
              </Button>
              <Button
                disabled={cancel.isPending}
                data-tooltip="Delete the account"
                aria-label={`Cancel the invite for ${user.username}`}
                onClick={() => cancel.mutate(user.id)}
              >
                {cancel.isPending ? 'Cancelling…' : 'Cancel invite'}
              </Button>
            </>
          )}

          {!isSelf && (
            <RowActions name={user.username}>
              <Button
                variant="ghost"
                data-tooltip="Rename"
                aria-label={`Rename ${user.username}`}
                onClick={() => setPanel(panel === 'rename' ? 'none' : 'rename')}
                className="px-2"
              >
                <PencilIcon />
              </Button>
              <Button
                variant="ghost"
                data-tooltip="Set a new password"
                aria-label={`Set a new password for ${user.username}`}
                onClick={() => setPanel(panel === 'reset' ? 'none' : 'reset')}
                className="px-2"
              >
                <KeyIcon />
              </Button>
              <Button
                variant="danger"
                data-tooltip="Delete this account"
                aria-label={`Delete ${user.username}`}
                onClick={() => setPanel(panel === 'delete' ? 'none' : 'delete')}
                className="px-2"
              >
                <TrashIcon />
              </Button>
            </RowActions>
          )}
        </div>
      </div>

      {invite && <NewInvite username={user.username} invite={invite} onDone={() => onInvite(null)} />}
      {panel === 'rename' && <RenameUser user={user} onDone={() => setPanel('none')} />}
      {panel === 'reset' && <ResetPassword user={user} onDone={() => setPanel('none')} />}
      {panel === 'delete' && <DeleteUser user={user} onCancel={() => setPanel('none')} />}
    </li>
  )
}

/** An invite link just made, to copy and pass on: it is never shown again. */
function NewInvite({ username, invite, onDone }: { username: string; invite: Invite; onDone: () => void }) {
  return (
    <div
      ref={showOnce}
      role="group"
      aria-label="New invite link"
      className="mb-4 flex flex-col gap-2 rounded-control bg-accent-soft p-3"
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] text-ink">
          With this link, <span className="font-medium">{username}</span> chooses a password. It works for 7 days.
          Copy it now. It won't be shown again.
        </p>
        <button
          type="button"
          onClick={onDone}
          aria-label="Done"
          data-tooltip="Done"
          className="relative -m-1 shrink-0 rounded-control p-1 text-ink-faint transition-colors duration-75 before:absolute before:-inset-[11px] hover:text-ink"
        >
          <XIcon className="size-3.5" />
        </button>
      </div>
      <CopyField value={inviteLink(invite.token)} label={`The invite link for ${username}`} />
    </div>
  )
}

/** Changing the name an account signs in with: only the admin can. */
function RenameUser({ user, onDone }: { user: User; onDone: () => void }) {
  const [username, setUsername] = useState(user.username)
  const rename = useRenameUser()

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!username.trim()) return
    rename.mutate({ id: user.id, username: username.trim() }, { onSuccess: onDone })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 pb-4 sm:max-w-[320px]">
      <Field
        label={`New username for ${user.username}`}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={MAX_USERNAME}
        hint="The name they sign in with from now on. They stay signed in. Their scheduled backups move to the new name."
        value={username}
        onChange={(event) => setUsername(event.target.value)}
        onFocus={(event) => event.target.select()}
        autoFocus
        required
      />
      <ErrorNotice error={rename.error} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={rename.isPending || !username.trim()}>
          {rename.isPending ? 'Renaming…' : 'Rename'}
        </Button>
        <Button onClick={onDone}>Cancel</Button>
      </div>
    </form>
  )
}

/** Setting somebody's password for them: the recovery path for a forgotten one. */
function ResetPassword({ user, onDone }: { user: User; onDone: () => void }) {
  const [password, setPassword] = useState('')
  const reset = useResetUserPassword()
  const minLength = usePasswordMinLength()

  function submit(event: FormEvent) {
    event.preventDefault()
    reset.mutate({ id: user.id, password }, { onSuccess: onDone })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 pb-4 sm:max-w-[320px]">
      <Field
        label={`New password for ${user.username}`}
        type="password"
        maxLength={MAX_PASSWORD}
        autoComplete="new-password"
        minLength={minLength}
        hint={`At least ${minLength} characters. The account will be signed out everywhere, and its API tokens will stop working.`}
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        autoFocus
        required
      />
      <ErrorNotice error={reset.error} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={reset.isPending}>
          {reset.isPending ? 'Setting…' : 'Set password'}
        </Button>
        <Button onClick={onDone}>Cancel</Button>
      </div>
    </form>
  )
}

/** Deleting an account, confirmed in place rather than in a dialog. */
function DeleteUser({ user, onCancel }: { user: User; onCancel: () => void }) {
  const remove = useDeleteUser()

  return (
    <div className="flex flex-col gap-3 pb-4 sm:max-w-[420px]">
      <p className="text-[13px] leading-relaxed text-ink-muted">
        Deleting <span className="font-medium text-ink">{user.username}</span> removes all their games,
        genres, developers, publishers and platforms. This cannot be undone.
      </p>
      <ErrorNotice error={remove.error} />
      <div className="flex gap-2">
        <Button
          variant="danger"
          className="border border-danger/30"
          disabled={remove.isPending}
          onClick={() => remove.mutate(user.id, { onSuccess: onCancel })}
        >
          {remove.isPending ? 'Deleting…' : `Delete ${user.username}`}
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  )
}

/** Adding an account, with a password the owner changes later, or with an
 * invite link for them to choose one. */
function CreateUser({ onInvite }: { onInvite: (id: number, invite: Invite) => void }) {
  const [open, setOpen] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')

  const create = useCreateUser()
  const minLength = usePasswordMinLength()

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!username.trim()) return
    create.mutate(
      { username: username.trim(), password },
      {
        onSuccess: (account) => {
          if (account.invite) onInvite(account.id, account.invite)
          setUsername('')
          setPassword('')
          setOpen(false)
        },
      },
    )
  }

  if (!open) {
    return (
      <div>
        <Button onClick={() => setOpen(true)}>New account</Button>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 sm:max-w-[320px]">
      <Field
        label="Username"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        hint="It must be different from the other usernames, ignoring case and accents."
        value={username}
        onChange={(event) => setUsername(event.target.value)}
        autoFocus
        required
        maxLength={MAX_USERNAME}
      />
      <div className="flex flex-col gap-1.5">
        <Field
          label="Initial password"
          type="password"
          maxLength={MAX_PASSWORD}
          autoComplete="new-password"
          minLength={minLength}
          hint={`At least ${minLength} characters. The owner can change it after signing in.`}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {/* Read as a second line of the hint, in its size and colour. The
            icon sits in the line, so that both lines start at the same edge. */}
        <p className="text-xs text-ink-faint">
          <InfoIcon className="mr-1 inline size-3 align-[-2px]" />
          Leave the password empty to get an invite link. The owner opens it and chooses a password.
        </p>
      </div>

      <ErrorNotice error={create.error} />

      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={create.isPending || !username.trim()}>
          {create.isPending ? 'Creating…' : 'Create'}
        </Button>
        <Button onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  )
}
