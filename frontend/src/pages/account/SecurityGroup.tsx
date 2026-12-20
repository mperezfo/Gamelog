import { ChangePassword } from '../../components/ChangePassword'
import { Section } from '../../components/Section'
import type { User } from '../../types/auth'

/** How the account signs in: its username, and its password to change. */
export function SecurityGroup({ user }: { user: User }) {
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
}
