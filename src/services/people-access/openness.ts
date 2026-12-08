import type { AccessEntry, LevelsPreset } from '@/services/muon-access/api'
import { PRESETS, presetLabel, type PresetState } from '@/services/permissions/presets'

/**
 * "How open is this printer" (KAN-9230 PR A): one plain statement that ties
 * together the three things the page shows separately.
 * - Who can get in: Open or Protected (`entry`, server.muon.access).
 * - What those people may do: the Open / Protected / Locked-down permission
 *   preset, worked out from the printer's own permission settings.
 * - The access levels table: Relaxed / Standard / Strict (`levelsPreset`).
 * Reads only; every change stays where it is made today.
 */
export interface Openness {
  headline: string;
  lines: Array<{ id: 'entry' | 'preset' | 'levels', label: string, text: string }>;
}

const ENTRY_TEXT: Record<AccessEntry, string> = {
  open: 'Open: anyone on the same network can use it as an Operator.',
  protected: 'Protected: only people you have let in can get in.'
}

/** The Security section's own blurbs (services/permissions/presets), so the two places say the same thing. */
const PRESET_TEXT: Record<string, string> = {
  open: PRESETS.find(p => p.id === 'open')!.blurb,
  protected: PRESETS.find(p => p.id === 'protected')!.blurb,
  'locked-down': "Only the owner can use any of the printer's Security settings.",
  custom: 'Its Security settings are not one of the three presets, so some may be more open than others.'
}

const LEVEL_WORDS: Record<string, string> = { relaxed: 'Relaxed', standard: 'Standard', strict: 'Strict' }

/** Null when nothing is known about who can get in: nothing is said on a guess. */
export function opennessOf (entry: AccessEntry | null | undefined, preset: PresetState | null, levels: LevelsPreset | string | null | undefined): Openness | null {
  if (entry !== 'open' && entry !== 'protected') return null
  const lines: Openness['lines'] = [{ id: 'entry', label: 'Who can get in', text: ENTRY_TEXT[entry] }]
  if (preset) lines.push({ id: 'preset', label: 'Security setting', text: `${presetLabel(preset)}. ${PRESET_TEXT[preset]}` })
  if (levels) lines.push({ id: 'levels', label: 'Access levels', text: `${LEVEL_WORDS[levels] ?? levels}.` })
  const word = entry === 'open' ? 'open' : 'protected'
  // Said only as far as it is known: no preset read (loading, refused, failed) is just the entry; a custom mix is not "protected".
  let headline: string
  if (!preset) headline = `Entry is ${word}.`
  else if (preset === 'locked-down') headline = `Entry is ${word}, and only the owner may use its Security settings.`
  else if (preset === 'custom') headline = entry === 'protected' ? 'Entry is protected; some settings are not.' : 'Entry is open; its Security settings are custom.'
  else if (preset === entry) headline = `This printer is ${word}.`
  else headline = `Entry is ${word}, but its Security settings follow the ${presetLabel(preset)} preset.`
  return { headline, lines }
}
