import { useMutation, useQuery } from '@tanstack/react-query'

import { importImage, uploadImage } from '../api/images'
import { originalSize } from '../lib/cover'
import { queryKeys } from './queryKeys'

/** Uploads an image, for a cover or a picture. */
export function useUploadImage() {
  return useMutation({ mutationFn: uploadImage })
}

/** Copies an image found with the image search into the library. */
export function useImportImage() {
  return useMutation({ mutationFn: importImage })
}

/** A stored image's original size, asked once per image: null when it
 * cannot be told (see originalSize). */
export function useOriginalSize(url: string) {
  return useQuery({
    queryKey: queryKeys.imageSize(url),
    queryFn: () => originalSize(url),
    enabled: Boolean(url),
    staleTime: Infinity,
  })
}
