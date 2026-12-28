import { useState, type FormEvent } from 'react'

import { useUnsavedChanges } from '../../hooks/unsavedChanges'
import { useUpdateProfile } from '../../queries/useSession'
import { MAX_NAME, type User } from '../../types/auth'
import { AvatarField } from '../../components/AvatarField'
import { Button } from '../../components/Button'
import { Field } from '../../components/Field'
import { ErrorNotice, Notice } from '../../components/Notice'

/** Name and profile picture: what the application shows, as opposed to the
 * username the login screen asks for. */
export function ProfileForm({ user }: { user: User }) {
  const [name, setName] = useState(user.name)
  const [avatarUrl, setAvatarUrl] = useState(user.avatar_url ?? '')
  const [avatarBusy, setAvatarBusy] = useState(false)
  const update = useUpdateProfile()

  const dirty = avatarBusy || name.trim() !== user.name || avatarUrl !== (user.avatar_url ?? '')
  useUnsavedChanges(dirty)

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim() || avatarBusy) return
    update.mutate(
      { name: name.trim(), avatarUrl: avatarUrl.trim() || null },
      // The server answers with another address when the picture was converted
      // after this form was opened.
      { onSuccess: (saved) => setAvatarUrl(saved.avatar_url ?? '') },
    )
  }

  // "Saved." is about what was saved: an edit after it takes it away.
  function changeAvatar(url: string) {
    update.reset()
    setAvatarUrl(url)
  }

  function discard() {
    update.reset()
    setName(user.name)
    setAvatarUrl(user.avatar_url ?? '')
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 sm:max-w-[320px]">
      <AvatarField value={avatarUrl} onChange={changeAvatar} onBusyChange={setAvatarBusy} />
      <Field
        label="Display name"
        value={name}
        onChange={(event) => {
          update.reset()
          setName(event.target.value)
        }}
        required
        maxLength={MAX_NAME}
      />

      <ErrorNotice error={update.error} />
      {update.isSuccess && <Notice tone="ok">Saved.</Notice>}

      <div className="flex gap-2">
        <Button type="submit" variant="primary" pending={update.isPending} disabled={avatarBusy || !name.trim()}>
          Save
        </Button>
        {dirty && (
          <Button onClick={discard} disabled={avatarBusy || update.isPending}>
            Discard
          </Button>
        )}
      </div>
    </form>
  )
}
