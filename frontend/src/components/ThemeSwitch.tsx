import type { Theme } from '../theme/theme'
import { MonitorIcon, MoonIcon, SunIcon } from './icons'
import { SegmentedControl } from './SegmentedControl'

const OPTIONS = [
  { value: 'light', label: 'Light', icon: SunIcon },
  { value: 'dark', label: 'Dark', icon: MoonIcon },
  { value: 'system', label: 'Follow the system', icon: MonitorIcon },
] satisfies { value: Theme; label: string; icon: typeof SunIcon }[]

interface ThemeSwitchProps {
  theme: Theme
  onChange: (theme: Theme) => void
}

/**
 * Three states rather than a toggle, because "follow the system" is a real
 * answer and not the absence of one. Shown as a segmented control so that the
 * current choice is readable without opening anything.
 */
export function ThemeSwitch({ theme, onChange }: ThemeSwitchProps) {
  return (
    <SegmentedControl
      aria-label="Theme"
      options={OPTIONS}
      value={theme}
      onChange={onChange}
      // The same height as Select/Field's h-9, so the two line up wherever
      // they sit side by side (see Account's Appearance section).
      className="h-9"
    />
  )
}
