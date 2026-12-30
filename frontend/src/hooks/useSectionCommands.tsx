import { matchPath, useLocation } from 'react-router-dom'

import { COMMANDS } from '../commands/catalogue'
import { useCommands } from '../commands/registry'
import { Avatar } from '../components/Avatar'
import { ACCOUNT_SECTION, LIBRARY_SECTIONS, MAIN_SECTIONS } from '../lib/sections'
import { useOffline } from '../queries/useOffline'
import { useLogout } from '../queries/useSession'
import type { User } from '../types/auth'
import { useSectionLink } from './useSectionLink'

/** Every section by its keys and in the palette, the guide and signing out
 * with them. The section open now keeps its keys, which take it back to its
 * top, and has no row in the palette, as NavLink tells it. */
export function useSectionCommands(user: User) {
  const { pathname } = useLocation()
  const { go } = useSectionLink()
  const signOut = useLogout()
  // Signing out needs the server to end the session.
  const offline = useOffline()
  const elsewhere = (to: string, end = false) => !matchPath({ path: to, end }, pathname)

  useCommands([
    ...[...MAIN_SECTIONS, ...LIBRARY_SECTIONS, ACCOUNT_SECTION].map((section) => ({
      command: section.command,
      run: () => go(section.to),
      listed: elsewhere(section.to, section.end),
      icon: section === ACCOUNT_SECTION ? <Avatar avatarUrl={user.avatar_url} className="size-4" /> : undefined,
    })),
    { command: COMMANDS.guide, run: () => go('/account/guide'), enabled: elsewhere('/account/guide') },
    { command: COMMANDS.signOut, run: () => signOut.mutate(), enabled: !offline },
  ])
}
