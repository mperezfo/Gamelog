import { useState, type FormEvent } from 'react'

import { copyText } from '../lib/clipboard'
import { saveBlob } from '../lib/download'
import { useDeleteRecoveryCodes, useGenerateRecoveryCodes, useRecoveryCodesLeft } from '../queries/useRecoveryCodes'
import { MAX_PASSWORD } from '../types/auth'
import { Button } from './Button'
import { Field } from './Field'
import { CheckIcon, CopyIcon, XIcon } from './icons'
import { ErrorNotice } from './Notice'

/**
 * The account's recovery codes: how many are left, and a fresh set, asked for
 * with the password and shown once.
 */
export function RecoveryCodes() {
  const left = useRecoveryCodesLeft()
  const [codes, setCodes] = useState<string[] | null>(null)
  const [open, setOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const remove = useDeleteRecoveryCodes()
  const count = left.data?.left ?? 0

  if (codes) {
    return <NewCodes codes={codes} onDone={() => setCodes(null)} />
  }

  return (
    <div className="flex flex-col gap-3">
      {left.data && (
        <p className="text-[13px] text-ink-muted">
          {left.data.left === 0 ? 'No codes.' : `${left.data.left} left.`}
        </p>
      )}
      <ErrorNotice error={left.error} />
      {open ? (
        <Generate
          replacing={Boolean(left.data?.left)}
          onDone={(made) => {
            setCodes(made)
            setOpen(false)
          }}
          onCancel={() => setOpen(false)}
        />
      ) : deleting ? (
        <div className="flex max-w-[420px] flex-col gap-3 rounded-control bg-danger-soft px-3 py-3 text-[13px]">
          <p className="text-ink">
            Delete the {count === 1 ? 'code' : `${count} codes`}? {count === 1 ? 'It' : 'They'} will no longer
            work.
          </p>
          <ErrorNotice error={remove.error} />
          <div className="flex gap-2">
            <Button
              variant="danger"
              disabled={remove.isPending}
              onClick={() => remove.mutate(undefined, { onSuccess: () => setDeleting(false) })}
            >
              {remove.isPending ? 'Deleting…' : 'Delete'}
            </Button>
            <Button variant="ghost" disabled={remove.isPending} onClick={() => setDeleting(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => setOpen(true)}
            data-tooltip={count > 0 ? 'The current codes will stop working.' : undefined}
          >
            {count > 0 ? 'Generate new codes' : 'Generate codes'}
          </Button>
          {count > 0 && (
            <Button
              variant="ghost"
              onClick={() => {
                remove.reset()
                setDeleting(true)
              }}
            >
              Delete codes
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

/** Asking for the password before making the codes. */
function Generate({
  replacing,
  onDone,
  onCancel,
}: {
  replacing: boolean
  onDone: (codes: string[]) => void
  onCancel: () => void
}) {
  const [password, setPassword] = useState('')
  const generate = useGenerateRecoveryCodes()

  function submit(event: FormEvent) {
    event.preventDefault()
    generate.mutate(password, { onSuccess: ({ codes }) => onDone(codes) })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 sm:max-w-[320px]">
      <Field
        label="Password"
        type="password"
        maxLength={MAX_PASSWORD}
        autoComplete="current-password"
        hint={replacing ? 'The current codes will stop working.' : undefined}
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        autoFocus
        required
      />
      <ErrorNotice error={generate.error} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={generate.isPending}>
          {generate.isPending ? 'Generating…' : 'Generate'}
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

/** Codes just made, to keep somewhere safe: they are never shown again. */
function NewCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [copied, setCopied] = useState(false)
  const text = codes.join('\n') + '\n'

  return (
    <div className="flex flex-col gap-3 rounded-control bg-accent-soft p-3">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] text-ink">
          Save them somewhere safe. They won't be shown again.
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
      <ul className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[13px] text-ink sm:max-w-[320px]">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Button onClick={() => void copyText(text).then(() => setCopied(true))}>
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
        <Button onClick={() => saveBlob(new Blob([text], { type: 'text/plain' }), 'gamelog-recovery-codes.txt')}>
          Download
        </Button>
      </div>
    </div>
  )
}
