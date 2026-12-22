import { useState, type FormEvent } from 'react'

import { Button } from '../../components/Button'
import { Field } from '../../components/Field'
import { CheckIcon, CopyIcon, TrashIcon, XIcon } from '../../components/icons'
import { ErrorNotice } from '../../components/Notice'
import { RowActions } from '../../components/RowActions'
import { Section } from '../../components/Section'
import { Switch } from '../../components/Switch'
import { useApiTokens, useCreateApiToken, useRevokeApiToken } from '../../queries/useApiTokens'
import { usePreference } from '../../queries/useSession'
import { copyText } from '../../lib/clipboard'
import { ago, formatDayOf } from '../../lib/format'
import { MAX_TOKEN_NAME, type ApiToken, type CreatedApiToken } from '../../types/apiToken'
import { MAX_PASSWORD } from '../../types/auth'

/** The account's personal API tokens: made, listed and revoked here. */
export function ApiTokensGroup() {
  const tokens = useApiTokens()
  // The token just created, the one time it can be shown.
  const [created, setCreated] = useState<CreatedApiToken | null>(null)

  return (
    <>
      <Section
        title="API tokens"
        description="Lets a script or another service read or change the library through the API. A token works until it is revoked."
      >
        {created && <NewToken token={created} onDone={() => setCreated(null)} />}

        <ErrorNotice error={tokens.error} />
        {tokens.data && tokens.data.length > 0 && (
          <ul className="flex flex-col">
            {tokens.data.map((token) => (
              <TokenRow
                key={token.id}
                token={token}
                // Its one showing goes with it: there is nothing left to copy.
                onRevoked={() => setCreated((shown) => (shown?.id === token.id ? null : shown))}
              />
            ))}
          </ul>
        )}

        <CreateToken onCreated={setCreated} />

        <a
          href="/api/docs"
          target="_blank"
          rel="noopener noreferrer"
          className="w-fit text-xs text-accent hover:underline"
        >
          API docs
        </a>
      </Section>

      {/* The MCP server, at the same origin as the page. */}
      <Section
        title="AI assistants"
        description="AI assistants that support MCP can answer questions about the library. They connect to this address with any token of this account. They can only read."
      >
        <div className="sm:max-w-[420px]">
          <CopyField value={`${window.location.origin}/api/mcp`} label="The MCP server's address" />
        </div>
      </Section>
    </>
  )
}

/** Something to copy: a field that selects all of it, and a button. */
function CopyField({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false)

  return (
    <div className="flex items-center gap-2">
      <input
        readOnly
        value={value}
        aria-label={label}
        onFocus={(event) => event.currentTarget.select()}
        // As tall as the button beside it.
        className="h-8 min-w-0 flex-1 rounded-control bg-field px-2.5 font-mono text-xs text-ink shadow-field outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      />
      <Button
        onClick={() => {
          void copyText(value).then(() => setCopied(true))
        }}
        aria-label={`Copy ${label.charAt(0).toLowerCase()}${label.slice(1)}`}
        data-tooltip={copied ? 'Copied' : 'Copy'}
        className="px-2"
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
      </Button>
    </div>
  )
}

/** How stale the server lets a token's last use get before writing it
 * again: anything closer than that is "just now". */
const TOKEN_TOUCH_MINUTES = 5

/** One token: what it is for, what it can do, and whether it is in use. */
function TokenRow({ token, onRevoked }: { token: ApiToken; onRevoked: () => void }) {
  const dateFormat = usePreference('date_format')
  const [confirming, setConfirming] = useState(false)
  const revoke = useRevokeApiToken()

  return (
    <li className="group border-b border-line last:border-0">
      <div className="flex items-center justify-between gap-3 py-2.5">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm text-ink">
            <span className="truncate font-medium">{token.name}</span>
            <span className="shrink-0 rounded-[3px] bg-sunken px-1.5 py-0.5 text-[11px] font-medium text-ink-muted">
              {token.read_only ? 'Read only' : 'Full access'}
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
            variant="danger"
            data-tooltip="Revoke"
            aria-label={`Revoke ${token.name}`}
            onClick={() => setConfirming((shown) => !shown)}
            className="px-2"
          >
            <TrashIcon />
          </Button>
        </RowActions>
      </div>

      {/* Confirmed in place, like deleting an account. */}
      {confirming && (
        <div className="flex flex-col gap-3 pb-4 sm:max-w-[420px]">
          <p className="text-[13px] leading-relaxed text-ink-muted">
            Revoking <span className="font-medium text-ink">{token.name}</span> stops anything that uses it
            straight away. This cannot be undone.
          </p>
          <ErrorNotice error={revoke.error} />
          <div className="flex gap-2">
            <Button
              variant="danger"
              className="border border-danger/30"
              disabled={revoke.isPending}
              // A promise rather than onSuccess: the row is gone from the
              // refetched list by then, and an unmounted row's callbacks never run.
              onClick={() => revoke.mutateAsync(token.id).then(onRevoked, () => {})}
            >
              {revoke.isPending ? 'Revoking…' : `Revoke ${token.name}`}
            </Button>
            <Button onClick={() => setConfirming(false)}>Cancel</Button>
          </div>
        </div>
      )}
    </li>
  )
}

/** A token just created, to copy: it is never shown again. */
function NewToken({ token, onDone }: { token: CreatedApiToken; onDone: () => void }) {
  return (
    <div className="flex flex-col gap-2 rounded-control bg-accent-soft p-3">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] text-ink">
          <span className="font-medium">{token.name}</span> is ready. Copy it now: it won't be shown again.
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

/** Making a token: a name, whether it may write, and the account's
 * password. */
function CreateToken({ onCreated }: { onCreated: (token: CreatedApiToken) => void }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  // Read only unless asked otherwise: most uses only read.
  const [readOnly, setReadOnly] = useState(true)
  const create = useCreateApiToken()

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    create.mutate(
      { name: name.trim(), readOnly, password },
      {
        onSuccess: (token) => {
          onCreated(token)
          setName('')
          setPassword('')
          setReadOnly(true)
          setOpen(false)
        },
      },
    )
  }

  if (!open) {
    return (
      <div>
        <Button onClick={() => setOpen(true)}>Create a token</Button>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 sm:max-w-[320px]">
      <Field
        label="Name"
        hint="What the token is for, to tell it apart from others."
        autoComplete="off"
        value={name}
        onChange={(event) => setName(event.target.value)}
        autoFocus
        required
        maxLength={MAX_TOKEN_NAME}
      />
      <div>
        <Switch checked={readOnly} onChange={setReadOnly}>
          Read only
        </Switch>
        {/* Both lines in one cell, the other one hidden: the room is the
            longer one's either way, so that switching moves nothing below. */}
        <div className="mt-1 grid text-xs text-ink-faint">
          <p className={`[grid-area:1/1] ${readOnly ? '' : 'invisible'}`} aria-hidden={!readOnly}>
            It can read the library, but not change it.
          </p>
          <p className={`[grid-area:1/1] ${readOnly ? 'invisible' : ''}`} aria-hidden={readOnly}>
            It can do anything the account can, except change the password, restore a backup or manage tokens.
          </p>
        </div>
      </div>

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
        <Button type="submit" variant="primary" disabled={create.isPending || !name.trim() || !password}>
          {create.isPending ? 'Creating…' : 'Create token'}
        </Button>
        <Button onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  )
}
