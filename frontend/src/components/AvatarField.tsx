import { useRef } from 'react'

import { IMAGE_ACCEPT } from '../api/images'
import { useUploadImage } from '../queries/useImages'
import { Avatar } from './Avatar'
import { CameraIcon } from './icons'
import { ErrorNotice } from './Notice'

interface AvatarFieldProps {
  value: string
  onChange: (url: string) => void
  /** Told when an upload starts and ends, so that the form does not save
   * the picture it is about to replace. */
  onBusyChange?: (busy: boolean) => void
}

/** A circular profile picture upload: CoverImageField's shape, for a face
 * instead of a box art. */
export function AvatarField({ value, onChange, onBusyChange }: AvatarFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const upload = useUploadImage()
  const uploading = upload.isPending

  function handleFile(file: File | undefined) {
    if (!file) return
    onBusyChange?.(true)
    upload.mutate(file, {
      onSuccess: ({ url }) => onChange(url),
      // So that picking the same file again still counts as a change.
      onSettled: () => {
        onBusyChange?.(false)
        if (inputRef.current) inputRef.current.value = ''
      },
    })
  }

  return (
    <div className="flex flex-col gap-1.5">
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="hidden"
        onChange={(event) => handleFile(event.target.files?.[0])}
      />

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="group relative size-16 shrink-0 overflow-hidden rounded-full"
          aria-label={value ? 'Replace profile picture' : 'Add a profile picture'}
        >
          <Avatar avatarUrl={value} className="size-16" />
          <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity duration-75 group-enabled:group-hover:opacity-100">
            <CameraIcon className="size-5 text-white" />
          </span>
        </button>

        <div className="flex flex-col gap-1 text-xs">
          <button type="button" onClick={() => inputRef.current?.click()} className="text-left font-medium text-accent enabled:hover:underline disabled:opacity-50">
            {uploading ? 'Uploading…' : value ? 'Replace' : 'Upload a picture'}
          </button>
          {value && !uploading && (
            <button type="button" onClick={() => onChange('')} className="text-left text-ink-faint enabled:hover:text-ink disabled:opacity-50">
              Remove
            </button>
          )}
        </div>
      </div>

      <ErrorNotice error={upload.error} />
    </div>
  )
}
