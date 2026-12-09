/**
 * What the account menu (storyboard v3, frames 2.8 and 2.9) shows, as plain data:
 * the Theme pill's choices, the quiet Units and Language rows, and which of the
 * Printers rows are locked or inert. The component only draws it.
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

export type PrinterRowState = 'locked' | 'link' | 'inert'

/**
 * Signed out, Share printers and Remote access carry a lock. Signed in, Share printers
 * goes to Account > Printers and access (where sharing lives today) when that page is
 * built; Remote access has no backend of its own yet, so its row stays inert.
 */
export function printerRowStates (signedIn: boolean, accessBuilt: boolean): { share: PrinterRowState, remote: PrinterRowState } {
  if (!signedIn) return { share: 'locked', remote: 'locked' }
  return { share: accessBuilt ? 'link' : 'inert', remote: 'inert' }
}

/**
 * Rows with no backend yet (KAN-9519 re-enables them): Remote access, Units, Language, Slicer, Send a report
 * and What's new. Hidden for now: nothing renders. Set to false when their backends exist.
 */
export const INERT_ROWS_HIDDEN = true

/** A printers row that has no working target while the inert rows are hidden. */
export function printerRowVisible (id: 'share' | 'remote', state: PrinterRowState, hidden = INERT_ROWS_HIDDEN): boolean {
  if (!hidden) return true
  return id === 'share' && state !== 'inert'
}
