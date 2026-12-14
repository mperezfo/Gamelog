import { AuthLayout } from '../components/AuthLayout'
import { ChangePassword } from '../components/ChangePassword'
import { useDocumentTitle } from '../hooks/useDocumentTitle'

/**
 * Shown instead of the application right after a backup is restored: the
 * account's password was just overwritten with whatever the backup carried,
 * so nothing else is reachable until a fresh one replaces it.
 */
export function ForcedPasswordChange() {
  useDocumentTitle('Change password')
  return (
    <AuthLayout
      title="Change password"
      description="A backup was just restored onto this account, which replaced the password with the one it carried. A new one is needed to continue."
    >
      <ChangePassword />
    </AuthLayout>
  )
}
