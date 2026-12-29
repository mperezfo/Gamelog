import { useMediaQuery } from './useMediaQuery'

/** Whether the screen is as narrow as a phone held upright: below Tailwind's
 * `sm`. */
export function usePhone(): boolean {
  return useMediaQuery('(width < 40rem)')
}
