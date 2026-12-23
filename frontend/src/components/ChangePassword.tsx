import { useState, type FormEvent } from 'react'

import { useChangePassword } from '../queries/useSession'
import { usePasswordMinLength } from '../queries/useSetup'
import { MAX_PASSWORD } from '../types/auth'
import { Button } from './Button'
import { Field } from './Field'
import { ErrorNotice, Notice } from './Notice'

/**
 * Changing your own password.
 *
 * The old password is asked for because this is a change and not a reset:
 * without it, an unattended browser would be enough to lock somebody out of
 * their own library. Whoever genuinely forgot theirs goes to the admin.
 */
export function ChangePassword() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [mismatch, setMismatch] = useState(false)
  const [done, setDone] = useState(false)
  const minLength = usePasswordMinLength()

  const change = useChangePassword()

  function submit(event: FormEvent) {
    event.preventDefault()
    setDone(false)

    if (next !== confirmation) {
      setMismatch(true)
      return
    }
    setMismatch(false)

    change.mutate(
      { current, next },
      {
        onSuccess: () => {
          setCurrent('')
          setNext('')
          setConfirmation('')
          setDone(true)
        },
      },
    )
  }

  return (
    <form onSubmit={submit} className="flex max-w-[320px] flex-col gap-4">
      <Field
        label="Current password"
        type="password"
        maxLength={MAX_PASSWORD}
        autoComplete="current-password"
        value={current}
        onChange={(event) => setCurrent(event.target.value)}
        required
      />
      <Field
        label="New password"
        type="password"
        maxLength={MAX_PASSWORD}
        autoComplete="new-password"
        minLength={minLength}
        hint={`At least ${minLength} characters.`}
        value={next}
        onChange={(event) => setNext(event.target.value)}
        required
      />
      <Field
        label="Repeat the new password"
        type="password"
        maxLength={MAX_PASSWORD}
        autoComplete="new-password"
        value={confirmation}
        onChange={(event) => setConfirmation(event.target.value)}
        required
      />

      {mismatch && <Notice tone="error">The new passwords do not match.</Notice>}
      <ErrorNotice error={change.error} />
      {done && (
        <Notice tone="ok">
          Password changed. Every other browser signed in to this account has been signed out.
        </Notice>
      )}

      <div>
        <Button type="submit" variant="primary" disabled={change.isPending}>
          {change.isPending ? 'Changing…' : 'Change password'}
        </Button>
      </div>
    </form>
  )
}
