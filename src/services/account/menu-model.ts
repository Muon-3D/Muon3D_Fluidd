/**
 * What the account menu (storyboard v3, frames 2.8 and 2.9) shows, as plain data:
 * the Theme pill's choices and the quiet Units and Language rows. The component only draws it.
 */
import { SupportedLocales } from '@/globals'
import type { ThemeMode } from '@/store/config/types'

export const THEME_CHOICES: ReadonlyArray<{ value: ThemeMode, label: string }> = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'auto', label: 'Auto' }
]

/** Control has no units setting yet: the menu says what it uses. */
export const UNITS_LABEL = '°C · mm'

/** The language row's right-hand text: the saved choice, or "Same as this device". */
export function languageLabel (code: string | undefined | null): string {
  const found = SupportedLocales.find(l => l.code === code)
  return found ? found.name : 'Same as this device'
}

/** Rows with no backend yet (KAN-9519): Units, Language, Slicer, Send a report and What's new. */
export const INERT_ROWS_HIDDEN = true
