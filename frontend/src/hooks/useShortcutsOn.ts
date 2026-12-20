import { usePreference } from '../queries/useSession'

/** Whether the account has the single-key shortcuts on (see Preferences).
 * Off, they do nothing, and nothing names them either: not the key in the
 * search box, nor a tooltip's, nor `aria-keyshortcuts`. Combinations, such
 * as the palette's, work either way (see commands/catalogue). */
export function useShortcutsOn(): boolean {
  return usePreference('keyboard_shortcuts') === 'on'
}
