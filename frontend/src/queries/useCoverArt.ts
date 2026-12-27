import { useQuery } from '@tanstack/react-query'

import { emojiArt, fineIcon } from '../lib/coverArt'
import { queryKeys } from './queryKeys'

/** A genre's icon with a finer line (see fineIcon), once drawn. */
export function useFineIcon(file: string | null) {
  return useQuery({
    queryKey: queryKeys.fineIcon(file),
    queryFn: () => fineIcon(file!),
    enabled: file !== null,
    staleTime: Infinity,
  }).data
}

/** An emoji's drawing and colour (see emojiArt), once read. */
export function useEmojiArt(src: string | null) {
  return useQuery({
    queryKey: queryKeys.emojiArt(src),
    queryFn: () => emojiArt(src!),
    enabled: src !== null,
    staleTime: Infinity,
  }).data
}
