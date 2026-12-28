import { useEffect, useRef, useState } from 'react'

import { IMAGE_ACCEPT } from '../api/images'
import { useHistoryLayer } from '../hooks/useHistoryLayer'
import { useUploadImage } from '../queries/useImages'
import { Avatar } from './Avatar'
import { AvatarCropEditor } from './AvatarCropEditor'
import { Button } from './Button'
import { Dialog } from './Dialog'
import { CameraIcon } from './icons'
import { ErrorNotice, Notice } from './Notice'

interface AvatarFieldProps {
  value: string
  onChange: (url: string) => void
  /** Told when an upload starts and ends, so that the form does not save
   * the picture it is about to replace. */
  onBusyChange?: (busy: boolean) => void
}

/** A circular profile picture upload: CoverImageField's shape, for a face
 * instead of a box art. A picture is cropped before it is uploaded, and only
 * the crop is: what is left outside it never leaves the device. */
export function AvatarField({ value, onChange, onBusyChange }: AvatarFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const upload = useUploadImage()
  const uploading = upload.isPending

  const [picked, setPicked] = useState<{ image: HTMLImageElement; url: string; file: File } | null>(null)
  const [unreadable, setUnreadable] = useState(false)
  const cropping = useHistoryLayer()

  // The browser holds on to the file until told otherwise.
  useEffect(() => {
    if (picked) return () => URL.revokeObjectURL(picked.url)
  }, [picked])

  async function handleFile(file: File | undefined) {
    // So that picking the same file again still counts as a change.
    if (inputRef.current) inputRef.current.value = ''
    if (!file) return
    upload.reset()
    setUnreadable(false)
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.src = url
    try {
      await image.decode()
    } catch {
      URL.revokeObjectURL(url)
      setUnreadable(true)
      return
    }
    setPicked({ image, url, file })
    cropping.show()
  }

  function send(file: File) {
    cropping.hide()
    onBusyChange?.(true)
    upload.mutate(file, {
      onSuccess: ({ url }) => onChange(url),
      onSettled: () => onBusyChange?.(false),
    })
  }

  return (
    <div className="flex flex-col gap-1.5">
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="hidden"
        onChange={(event) => void handleFile(event.target.files?.[0])}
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

        <div className="flex flex-wrap items-center gap-1">
          <Button onClick={() => inputRef.current?.click()} pending={uploading}>
            {value ? 'Replace' : 'Upload a picture'}
          </Button>
          {value && (
            <Button variant="ghost" onClick={() => onChange('')} disabled={uploading}>
              Remove
            </Button>
          )}
        </div>
      </div>

      {unreadable && <Notice tone="error">The picture could not be opened.</Notice>}
      <ErrorNotice error={upload.error} />

      <Dialog open={cropping.open && picked !== null} aria-label="Crop the profile picture" onClose={cropping.hide} small>
        {picked && <AvatarCropEditor image={picked.image} url={picked.url} file={picked.file} onDone={send} onCancel={cropping.hide} />}
      </Dialog>
    </div>
  )
}
