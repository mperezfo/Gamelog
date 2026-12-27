import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'

import { AuthLayout } from '../components/AuthLayout'
import { Button } from '../components/Button'
import { Field } from '../components/Field'
import { Loading } from '../components/Loading'
import { ErrorNotice, Notice } from '../components/Notice'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useAcceptInvite, useInvite } from '../queries/useInvites'
import { useSession } from '../queries/useSession'
import { usePasswordMinLength } from '../queries/useSetup'
import { MAX_PASSWORD } from '../types/auth'

/**
 * An invite link, `/invite#token`: the owner of an account the admin
 * created without a password chooses one, and is signed in. The token is
 * after the #, which a browser never sends anywhere.
 */
export function AcceptInvite() {
  useDocumentTitle('Choose a password')
  const [token] = useState(() => window.location.hash.slice(1))
  const invite = useInvite(token)
  const accept = useAcceptInvite()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [mismatch, setMismatch] = useState(false)
  const minLength = usePasswordMinLength()
  // Someone already signed in on this browser, the admin trying the link
  // they just made, say, is signed out by saving.
  const signedIn = useSession().data

  function submit(event: FormEvent) {
    event.preventDefault()
    if (password !== confirmation) {
      setMismatch(true)
      return
    }
    setMismatch(false)
    accept.mutate({ token, password }, { onSuccess: () => navigate('/', { replace: true }) })
  }

  if (!token) {
    return (
      <AuthLayout title="Choose a password" description="This link is incomplete. Copy the whole link and open it again.">
        <SignInLink />
      </AuthLayout>
    )
  }

  if (!invite.data) {
    return (
      <AuthLayout title="Choose a password">
        {invite.isPending ? (
          <Loading />
        ) : (
          <ErrorNotice error={invite.error} />
        )}
        {invite.isError && <SignInLink />}
      </AuthLayout>
    )
  }

  const { username } = invite.data
  return (
    <AuthLayout title="Choose a password" description={`For the account ${username}.`}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {/* Hidden, but there so that a password manager files the entry under
            the right account (see Setup). */}
        <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />

        {signedIn && signedIn.username !== username && (
          <Notice tone="info">
            Signed in as {signedIn.username}. Saving signs out {signedIn.username} and signs in {username}.
          </Notice>
        )}

        <Field
          label="Password"
          type="password"
          maxLength={MAX_PASSWORD}
          autoComplete="new-password"
          minLength={minLength}
          hint={`At least ${minLength} characters.`}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoFocus
          required
        />
        <Field
          label="Repeat the password"
          type="password"
          maxLength={MAX_PASSWORD}
          autoComplete="new-password"
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          required
        />

        {mismatch && <Notice tone="error">The passwords do not match.</Notice>}
        <ErrorNotice error={accept.error} />

        <Button type="submit" variant="primary" block disabled={accept.isPending}>
          {accept.isPending ? 'Saving…' : 'Save and sign in'}
        </Button>
      </form>
    </AuthLayout>
  )
}

/** The way out of a link that cannot be used: the sign-in page. */
function SignInLink() {
  return (
    <a href="/login" className="text-[13px] font-medium text-accent hover:underline">
      Go to sign in
    </a>
  )
}
