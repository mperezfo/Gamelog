import { useState, type FormEvent } from 'react'

import { AuthLayout } from '../components/AuthLayout'
import { Button } from '../components/Button'
import { Field } from '../components/Field'
import { ErrorNotice, Notice } from '../components/Notice'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useRecoverAccount } from '../queries/useRecoveryCodes'
import { usePasswordMinLength } from '../queries/useSetup'
import { useLogin } from '../queries/useSession'
import { MAX_PASSWORD } from '../types/auth'

/** The links between the password and a recovery code: small text, with a
 * pseudo-element that makes them 44px tall to a finger. */
const MODE_LINK = 'relative text-ink-muted before:absolute before:inset-x-0 before:-inset-y-3.5 hover:text-ink hover:underline'

/**
 * The only door. There is no sign-up link because there is no self
 * registration: accounts exist because the admin created them.
 */
export function Login() {
  useDocumentTitle('Sign in')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  // A recovery code in place of the password, with the new password it
  // leaves the account with.
  const [recovering, setRecovering] = useState(false)
  const [code, setCode] = useState('')
  // Asked twice, as everywhere a password is chosen: a typo here spends
  // the code and leaves a password nobody knows.
  const [confirmation, setConfirmation] = useState('')
  const [mismatch, setMismatch] = useState(false)
  const minLength = usePasswordMinLength()

  const signIn = useLogin()
  const recover = useRecoverAccount()
  const pending = signIn.isPending || recover.isPending

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!recovering) {
      signIn.mutate({ username, password })
      return
    }
    if (password !== confirmation) {
      setMismatch(true)
      return
    }
    setMismatch(false)
    recover.mutate({ username, code, password })
  }

  function switchMode() {
    setRecovering(!recovering)
    setPassword('')
    setConfirmation('')
    setMismatch(false)
    signIn.reset()
    recover.reset()
  }

  return (
    <AuthLayout
      title="Gamelog"
      description="Sign in to the library."
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field
          label="Username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          autoFocus
          required
        />
        {recovering && (
          <Field
            label="Recovery code"
            autoComplete="one-time-code"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={64}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            autoFocus
            required
          />
        )}
        {/* Keyed by mode: the browser offers saved passwords for one and
            a new one for the other. */}
        <Field
          key={recovering ? 'new' : 'current'}
          label={recovering ? 'New password' : 'Password'}
          type="password"
          maxLength={MAX_PASSWORD}
          minLength={recovering ? minLength : undefined}
          autoComplete={recovering ? 'new-password' : 'current-password'}
          hint={recovering ? `At least ${minLength} characters. The code can't be used again.` : undefined}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
        {recovering && (
          <Field
            label="Repeat the new password"
            type="password"
            maxLength={MAX_PASSWORD}
            autoComplete="new-password"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            required
          />
        )}

        {mismatch && <Notice tone="error">The passwords do not match.</Notice>}
        <ErrorNotice error={recovering ? recover.error : signIn.error} />

        <Button type="submit" variant="primary" block disabled={pending}>
          {pending ? 'Signing in…' : 'Sign in'}
        </Button>

        <p className="text-xs leading-relaxed text-ink-faint">
          {recovering ? (
            <button type="button" onClick={switchMode} className={MODE_LINK}>
              Use the password
            </button>
          ) : (
            <>
              Forgot the password?{' '}
              <button type="button" onClick={switchMode} className={MODE_LINK}>
                Use a recovery code
              </button>
              , or ask the admin of this server to set a new one.
            </>
          )}
        </p>
      </form>
    </AuthLayout>
  )
}
