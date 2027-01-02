/**
 * Settings › General (v3 storyboard): the five accent colours, light or dark,
 * the one-choice pickers over today's multi-choice settings, the model line,
 * what is each person's own on a printer, and what a restored copy changes.
 */
import type { PersonalSettings, ThemeConfig, ThemeMode, UiSettings } from '@/store/config/types'

export interface Accent {
  color: string;
  name: string;
}

/** Five accents that keep text readable on glass; the first is the default. */
export const ACCENTS: readonly Accent[] = [
  { color: '#80d6d1', name: 'Teal' },
  { color: '#7aa7ff', name: 'Blue' },
  { color: '#c9a7ff', name: 'Purple' },
  { color: '#ffb36b', name: 'Orange' },
  { color: '#9be38f', name: 'Green' }
]

/** The swatch for a stored colour, or null for a colour from before the swatches (it stays until one is picked). */
export function accentFor (color: string | null | undefined): Accent | null {
  const c = (color ?? '').trim().toLowerCase()
  return ACCENTS.find(a => a.color === c) ?? null
}

/** Dark, Light or Auto: a theme saved before Auto existed is the one its isDark says. */
export function themeModeOf (theme: Pick<ThemeConfig, 'isDark'> & { mode?: ThemeMode }): ThemeMode {
  if (theme.mode === 'dark' || theme.mode === 'light' || theme.mode === 'auto') return theme.mode
  return theme.isDark ? 'dark' : 'light'
}

export function systemPrefersDark (): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true
  } catch {
    return true
  }
}

/** The serial a printer's /server/muon/identity reports, if it does. */
export function serialFromIdentity (identity: unknown): string | null {
  if (!identity || typeof identity !== 'object') return null
  const record = identity as Record<string, unknown>
  const source = (record.result && typeof record.result === 'object' ? record.result : record) as Record<string, unknown>
  for (const key of ['serial', 'serial_number']) {
    const v = source[key]
    if (typeof v === 'string' && v.trim()) return v.trim()
  }
  return null
}

/** The Look and Ask before settings: each person's own on this printer. */
export const PERSONAL_THEME_KEYS = ['color', 'isDark', 'mode'] as const
export const PERSONAL_GENERAL_KEYS = [
  'confirmOnSaveConfigAndRestart',
  'confirmOnPowerDeviceChange',
  'showUploadAndPrint'
] as const

export type { PersonalSettings }

/** The printer-wide values of the personal settings: what someone sees before they change one. */
export function pickPersonal (ui: Pick<UiSettings, 'theme' | 'general'>): Required<PersonalSettings> {
  const theme: PersonalSettings['theme'] = {}
  const general: PersonalSettings['general'] = {}
  for (const key of PERSONAL_THEME_KEYS) {
    if (ui.theme[key] !== undefined) (theme as Record<string, unknown>)[key] = ui.theme[key]
  }
  for (const key of PERSONAL_GENERAL_KEYS) {
    if (ui.general[key] !== undefined) (general as Record<string, unknown>)[key] = ui.general[key]
  }
  return { theme, general }
}

/** Someone's own values over the printer's. */
export function mergePersonal (shared: PersonalSettings, mine: PersonalSettings | null | undefined): Required<PersonalSettings> {
  return {
    theme: { ...shared.theme, ...(mine?.theme ?? {}) },
    general: { ...shared.general, ...(mine?.general ?? {}) }
  }
}

export const isPersonalPath = (path: string): boolean => {
  const [section, key] = path.split('.')
  return (section === 'theme' && (PERSONAL_THEME_KEYS as readonly string[]).includes(key)) ||
    (section === 'general' && (PERSONAL_GENERAL_KEYS as readonly string[]).includes(key))
}
