import { useState, type FormEvent, type ReactNode } from 'react'

import { Button } from '../../components/Button'
import { Field } from '../../components/Field'
import { CopyField } from '../../components/CopyField'
import { Dialog } from '../../components/Dialog'
import { Empty } from '../../components/Empty'
import { PencilIcon, TrashIcon, XIcon } from '../../components/icons'
import { ErrorNotice } from '../../components/Notice'
import { RowActions } from '../../components/RowActions'
import { Section } from '../../components/Section'
import { showOnce } from '../../components/showOnce'
import { Switch } from '../../components/Switch'
import { useApiTokens, useCreateApiToken, useRevokeApiToken, useUpdateApiToken } from '../../queries/useApiTokens'
import { useOffline } from '../../queries/useOffline'
import { usePreference } from '../../queries/useSession'
import { ago, formatDayOf } from '../../lib/format'
import { tokenAccess } from '../../lib/tokenAccess'
import { MAX_TOKEN_NAME, type ApiToken, type CreatedApiToken, type TokenPermissions } from '../../types/apiToken'
import { MAX_PASSWORD } from '../../types/auth'

/** The account's personal API tokens: made, listed, changed and revoked here.
 * Those for AI assistants are apart, with the address they connect to. */
export function ApiTokensGroup() {
  const tokens = useApiTokens()
  const offline = useOffline()

  return (
    <>
      {!offline && <ErrorNotice error={tokens.error} />}
      <TokensSection
        title="Scripts and services"
        description={
          <>
            A token lets a script or another service use the library through the API. It works until it is revoked.{' '}
            <a href="/api/docs" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
              API docs
            </a>
          </>
        }
        create="New token"
        empty="No API tokens yet."
        tokens={tokens.data?.filter((token) => !token.assistant)}
      />
      <hr className="border-line" />
      <TokensSection
        assistant
        title="AI assistants"
        description="An assistant that supports MCP can answer questions about the library, and change it if allowed. It connects to the server address with a token of its own."
        create="New assistant"
        empty="No AI assistants yet."
        tokens={tokens.data?.filter((token) => token.assistant)}
      />
    </>
  )
}

interface TokensSectionProps {
  title: string
  description: ReactNode
  /** Whether these are the tokens of AI assistants. */
  assistant?: boolean
  /** What making one is called. */
  create: string
  /** Said when there are none. */
  empty: string
  /** Undefined until they are known. */
  tokens: ApiToken[] | undefined
}

/** One kind of token: what it is for, the ones there are, and making one. */
function TokensSection({ title, description, assistant = false, create, empty, tokens }: TokensSectionProps) {
  const [creating, setCreating] = useState(false)
  // The token just created, the one time it can be shown.
  const [created, setCreated] = useState<CreatedApiToken | null>(null)

  return (
    <Section title={title} description={description} action={<Button onClick={() => setCreating(true)}>{create}</Button>}>
      {assistant && (
        <div className="flex flex-col gap-1.5 sm:max-w-[420px]">
          <Label>Server address</Label>
          {/* The MCP server, at the same origin as the page. */}
          <CopyField value={`${window.location.origin}/api/mcp`} label="The MCP server's address" />
        </div>
      )}

      {created && <NewToken token={created} onDone={() => setCreated(null)} />}

      {tokens?.length === 0 && <Empty>{empty}</Empty>}
      {tokens && tokens.length > 0 && (
        <div>
          {assistant && <Label>Assistants</Label>}
          <ul className="flex flex-col">
            {tokens.map((token) => (
              <TokenRow
                key={token.id}
                token={token}
                // Its one showing goes with it: there is nothing left to copy.
                onRevoked={() => setCreated((shown) => (shown?.id === token.id ? null : shown))}
              />
            ))}
          </ul>
        </div>
      )}

      <FormDialog title={create} open={creating} onClose={() => setCreating(false)}>
        <CreateToken
          assistant={assistant}
          onCreated={(token) => {
            setCreated(token)
            setCreating(false)
          }}
          onCancel={() => setCreating(false)}
        />
      </FormDialog>
    </Section>
  )
}

function Label({ children }: { children: string }) {
  return <p className="text-[13px] font-medium text-ink-muted">{children}</p>
}

/** A form over the page. It starts afresh each time it opens. */
function FormDialog({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog open={open} aria-label={title} onClose={onClose} fit>
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 pt-4 pb-3 sm:px-5">
        <h2 className="min-w-0 truncate text-base font-semibold tracking-tight text-ink">{title}</h2>
        <Button variant="ghost" className="shrink-0 px-2" onClick={onClose} aria-label="Close">
          <XIcon />
        </Button>
      </div>
      <div className="min-h-0 overflow-y-auto p-4 sm:p-5">{children}</div>
    </Dialog>
  )
}

/** How stale the server lets a token's last use get before writing it
 * again: anything closer than that is "just now". */
const TOKEN_TOUCH_MINUTES = 5

/** One token: what it is for, what it can do, and whether it is in use. */
function TokenRow({ token, onRevoked }: { token: ApiToken; onRevoked: () => void }) {
  const dateFormat = usePreference('date_format')
  const [changing, setChanging] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const revoke = useRevokeApiToken()

  return (
    <li className="group border-b border-line last:border-0">
      <div className="flex items-center justify-between gap-3 py-2.5">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm text-ink">
            <span className="truncate font-medium">{token.name}</span>
            <span className="shrink-0 rounded-[3px] bg-sunken px-1.5 py-0.5 text-[11px] font-medium text-ink-muted">
              {tokenAccess(token)}
            </span>
          </p>
          <p className="mt-0.5 text-xs text-ink-faint">
            Created {formatDayOf(token.created_at, dateFormat)}
            {' · '}
            {token.last_used_at ? `Last used ${ago(token.last_used_at, TOKEN_TOUCH_MINUTES)}` : 'Never used'}
          </p>
        </div>
        <RowActions name={token.name}>
          <Button
            variant="ghost"
            data-tooltip="Permissions"
            aria-label={`Permissions of ${token.name}`}
            onClick={() => setChanging(true)}
            className="px-2"
          >
            <PencilIcon />
          </Button>
          <Button
            variant="danger"
            data-tooltip="Revoke"
            aria-label={`Revoke ${token.name}`}
            onClick={() => setConfirming((open) => !open)}
            className="px-2"
          >
            <TrashIcon />
          </Button>
        </RowActions>
      </div>

      <FormDialog title={token.name} open={changing} onClose={() => setChanging(false)}>
        <ChangePermissions token={token} onDone={() => setChanging(false)} />
      </FormDialog>

      {/* Confirmed in place, like deleting an account. */}
      {confirming && (
        <div className="flex flex-col gap-3 pb-4 sm:max-w-[420px]">
          <p className="text-[13px] leading-relaxed text-ink-muted">
            Anything that uses the <span className="font-medium text-ink">{token.name}</span> token will lose access
            immediately. This cannot be undone.
          </p>
          <ErrorNotice error={revoke.error} />
          <div className="flex gap-2">
            <Button
              variant="danger"
              className="border border-danger/30"
              pending={revoke.isPending}
              // A promise rather than onSuccess: the row is gone from the
              // refetched list by then, and an unmounted row's callbacks never run.
              onClick={() => revoke.mutateAsync(token.id).then(onRevoked, () => {})}
            >
              Revoke {token.name}
            </Button>
            <Button
              onClick={() => {
                setConfirming(false)
                revoke.reset()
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

/** A token just created, to copy: it is never shown again. */
function NewToken({ token, onDone }: { token: CreatedApiToken; onDone: () => void }) {
  return (
    <div ref={showOnce} role="group" aria-label="New API token" className="flex flex-col gap-2 rounded-control bg-accent-soft p-3">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] text-ink">
          <span className="font-medium">{token.name}</span> is ready. Copy its token now: it will not be shown again.
        </p>
        <button
          type="button"
          onClick={onDone}
          aria-label="Done"
          data-tooltip="Done"
          // The pseudo-element stretches it to a 44px touch target.
          className="relative -m-1 shrink-0 rounded-control p-1 text-ink-faint transition-colors duration-75 before:absolute before:-inset-[11px] hover:text-ink"
        >
          <XIcon className="size-3.5" />
        </button>
      </div>
      <CopyField value={token.token} label={`The token ${token.name}`} />
    </div>
  )
}

/** What a form lets a token do. */
type Access = TokenPermissions & Pick<ApiToken, 'read_only'>

const ACCESS_FIELDS = ['read_only', 'can_add', 'can_edit', 'can_delete'] as const

/** What a new token can do unless asked otherwise: most uses only read. */
const ONLY_READS: Access = { read_only: true, can_add: false, can_edit: false, can_delete: false }

interface PermissionsFieldProps {
  /** An assistant never has full access, so it is not offered. */
  assistant: boolean
  value: Access
  onChange: (value: Access) => void
}

/** What a token can do besides reading, a switch for each. Full access
 * includes the others, which show as on and cannot be turned off. */
function PermissionsField({ assistant, value, onChange }: PermissionsFieldProps) {
  const full = !value.read_only

  return (
    <div role="group" aria-label="What it can do" className="flex flex-col gap-2.5">
      <div>
        <Label>What it can do</Label>
        <p className="mt-0.5 text-xs text-ink-faint">It can always read the library.</p>
      </div>
      <PermissionSwitch
        title="Add games"
        text="Can add new games."
        checked={full || value.can_add}
        onChange={(can_add) => onChange({ ...value, can_add })}
        disabled={full}
      />
      <PermissionSwitch
        title="Edit games"
        text="Can change games that are already in the library."
        checked={full || value.can_edit}
        onChange={(can_edit) => onChange({ ...value, can_edit })}
        disabled={full}
      />
      <PermissionSwitch
        title="Delete games"
        text="Deleted games can be restored from Deleted."
        checked={full || value.can_delete}
        onChange={(can_delete) => onChange({ ...value, can_delete })}
        disabled={full}
      />
      {!assistant && (
        <PermissionSwitch
          title="Full access"
          text="Can do anything the account can, except change the password, restore a backup, or manage tokens and recovery codes."
          checked={full}
          onChange={(on) => onChange({ ...value, read_only: !on })}
        />
      )}
    </div>
  )
}

interface PermissionSwitchProps {
  title: string
  text: string
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
}

/** One of those switches. Its text is the same on and off, so that nothing
 * below moves. */
function PermissionSwitch({ title, text, ...props }: PermissionSwitchProps) {
  return (
    <Switch {...props}>
      <span className="flex flex-col text-left">
        <span className="text-[13px] font-medium text-ink">{title}</span>
        <span className="text-ink-faint">{text}</span>
      </span>
    </Switch>
  )
}

/** Changes what a token can do. It asks for the account's password, as
 * making a token does. */
function ChangePermissions({ token, onDone }: { token: ApiToken; onDone: () => void }) {
  const [access, setAccess] = useState<Access>({
    read_only: token.read_only,
    can_add: token.can_add,
    can_edit: token.can_edit,
    can_delete: token.can_delete,
  })
  const [password, setPassword] = useState('')
  const update = useUpdateApiToken()
  const changed = ACCESS_FIELDS.some((name) => access[name] !== token[name])

  function submit(event: FormEvent) {
    event.preventDefault()
    update.mutate({ id: token.id, change: { ...access, password } }, { onSuccess: onDone })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <PermissionsField assistant={token.assistant} value={access} onChange={setAccess} />
      <Field
        label="Password"
        type="password"
        autoComplete="current-password"
        maxLength={MAX_PASSWORD}
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        required
      />
      <ErrorNotice error={update.error} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" pending={update.isPending} disabled={!changed || !password}>
          Save
        </Button>
        <Button onClick={onDone}>Cancel</Button>
      </div>
    </form>
  )
}

/** Making a token: a name, what it can do, and the account's password. */
function CreateToken({ assistant, onCreated, onCancel }: { assistant: boolean; onCreated: (token: CreatedApiToken) => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [access, setAccess] = useState(ONLY_READS)
  const create = useCreateApiToken()

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    create.mutate({ name: name.trim(), assistant, ...access, password }, { onSuccess: onCreated })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <Field
        label="Name"
        hint={assistant ? 'Which assistant it is, to tell it apart from others.' : 'What the token is for, to tell it apart from others.'}
        autoComplete="off"
        value={name}
        onChange={(event) => setName(event.target.value)}
        data-dialog-focus=""
        required
        maxLength={MAX_TOKEN_NAME}
      />
      <PermissionsField assistant={assistant} value={access} onChange={setAccess} />
      <Field
        label="Password"
        type="password"
        autoComplete="current-password"
        maxLength={MAX_PASSWORD}
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        required
      />
      <ErrorNotice error={create.error} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" pending={create.isPending} disabled={!name.trim() || !password}>
          Create
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}
