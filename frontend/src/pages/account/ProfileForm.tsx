import { useState, type FormEvent } from 'react'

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
  const update = useUpdateProfile()

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    update.mutate({ name: name.trim(), avatarUrl: avatarUrl.trim() || null })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 sm:max-w-[320px]">
      <AvatarField value={avatarUrl} onChange={setAvatarUrl} />
      <Field
        label="Display name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        required
        maxLength={MAX_NAME}
      />

      <ErrorNotice error={update.error} />
      {update.isSuccess && <Notice tone="ok">Saved.</Notice>}

      <div>
        <Button type="submit" variant="primary" disabled={update.isPending || !name.trim()}>
          {update.isPending ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </form>
  )
}
