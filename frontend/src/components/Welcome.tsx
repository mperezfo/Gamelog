import { useState } from 'react'
import { Link } from 'react-router-dom'

import { errorMessage } from '../api/client'
import { useShortcutsOn } from '../hooks/useShortcut'
import { usePreference, useSession, useUpdatePreferences, useUpdateProfile } from '../hooks/useSession'
import { DATE_FORMAT_OPTIONS } from '../lib/format'
import { useThemeChoice } from '../theme/themeContext'
import { MAX_NAME, type User } from '../types/auth'
import { AvatarField } from './AvatarField'
import { Button } from './Button'
import { Field } from './Field'
import { PlusIcon } from './icons'
import { Notice } from './Notice'
import { Select } from './Select'
import { ThemeSwitch } from './ThemeSwitch'

interface WelcomeProps {
  onNewGame: () => void
  offline: boolean
}

/**
 * What the Dashboard shows while the library has no games, in place of a
 * board, a calendar and galleries with nothing in them: the one thing to do
 * first, and the few settings worth choosing at the start. It goes away
 * with the first game, so there is nothing to dismiss and nothing to store
 * about having seen it. Every setting here is also in Account. Its heading
 * is the page's own, since the Dashboard leaves its title out meanwhile.
 */
export function Welcome({ onNewGame, offline }: WelcomeProps) {
  const session = useSession()
  const shortcutsOn = useShortcutsOn()

  return (
    <div className="mx-auto flex w-full max-w-sm flex-col gap-8 py-6 sm:py-16">
      <div className="flex flex-col items-center gap-3 text-center">
        <h1 className="text-base font-semibold tracking-tight text-ink">No games yet</h1>
        <p className="text-[13px] text-ink-muted">Add a game to start the library.</p>
        <Button
          variant="primary"
          onClick={onNewGame}
          disabled={offline}
          data-tooltip="Create a game"
          data-tooltip-kbd="N"
          aria-keyshortcuts={shortcutsOn ? 'n' : undefined}
          className="mt-1"
        >
          <PlusIcon className="size-4" />
          New game
        </Button>
        <Link to="/account/backups" className="text-xs text-ink-faint transition-colors duration-75 hover:text-ink">
          or restore a backup
        </Link>
      </div>

      {session.data && <Settings user={session.data} offline={offline} />}
    </div>
  )
}

/** Name, picture, theme and date format, each saved as soon as it is set. */
function Settings({ user, offline }: { user: User; offline: boolean }) {
  const { theme, setTheme } = useThemeChoice()
  const dateFormat = usePreference('date_format')
  const updatePreferences = useUpdatePreferences()
  const updateProfile = useUpdateProfile()
  const [name, setName] = useState(user.name)
  const [avatarUrl, setAvatarUrl] = useState(user.avatar_url ?? '')

  /** The name is required, so a picture set before any name is saved under
   * the username, which the name field can still change afterwards. */
  function saveProfile(next: { name?: string; avatarUrl?: string }) {
    const nextName = (next.name ?? name).trim() || user.name || user.username
    const nextAvatar = (next.avatarUrl ?? avatarUrl).trim() || null
    if (nextName === user.name && nextAvatar === user.avatar_url) return
    updateProfile.mutate({ name: nextName, avatarUrl: nextAvatar })
  }

  return (
    <fieldset disabled={offline} className="flex flex-col gap-4 border-t border-line pt-6">
      <AvatarField
        value={avatarUrl}
        onChange={(url) => {
          setAvatarUrl(url)
          saveProfile({ avatarUrl: url })
        }}
      />
      <Field
        label="Display name"
        value={name}
        maxLength={MAX_NAME}
        onChange={(event) => setName(event.target.value)}
        onBlur={() => {
          if (name.trim()) saveProfile({})
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
      />
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-ink-muted">Theme</span>
          <ThemeSwitch theme={theme} onChange={setTheme} />
        </div>
        <Select
          label="Date format"
          value={dateFormat}
          onChange={(next) => updatePreferences.mutate({ date_format: next })}
          options={DATE_FORMAT_OPTIONS}
          className="w-auto"
        />
      </div>

      {updateProfile.isError && <Notice tone="error">{errorMessage(updateProfile.error)}</Notice>}

      <p className="text-xs text-ink-faint">
        These and the other settings are on the{' '}
        <Link to="/account" className="text-ink-muted transition-colors duration-75 hover:text-ink">
          Account
        </Link>
        {' '}
        page.
      </p>
    </fieldset>
  )
}
