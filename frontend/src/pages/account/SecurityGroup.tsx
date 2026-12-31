import { ChangePassword } from '../../components/ChangePassword'
import { RecoveryCodes } from '../../components/RecoveryCodes'
import { Section } from '../../components/Section'
import type { User } from '../../types/auth'

/** How the account signs in: its username, and its password to change. */
export function SecurityGroup({ user }: { user: User }) {
  return (
    <>
      <Section
        title="Username"
        description="Used to sign in. It is not shown anywhere else in the app. Only the admin can change it."
      >
        <p className="text-sm font-medium text-ink">{user.username}</p>
      </Section>
      <Section title="Password" description="Changing it signs this account out of every other browser.">
        <ChangePassword />
      </Section>
      <Section
        title="Recovery codes"
        description="If the password is lost, a recovery code can be used to set a new password. Each code works once."
      >
        <RecoveryCodes />
      </Section>
    </>
  )
}
