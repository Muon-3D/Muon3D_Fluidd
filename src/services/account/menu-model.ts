/**
 * What the account menu (storyboard v3, frames 2.8 and 2.9) shows, as plain data:
 * the Theme pill's choices. The component only draws it.
 */
import type { ThemeMode } from '@/store/config/types'

export const THEME_CHOICES: ReadonlyArray<{ value: ThemeMode, label: string }> = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'auto', label: 'Auto' }
]
