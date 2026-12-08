import type { AccessEntry, LevelsPreset } from '@/services/muon-access/api'
import { presetLabel, type PresetState } from '@/services/permissions/presets'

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

const PRESET_TEXT: Record<string, string> = {
  open: 'Anyone who can reach it may change its settings.',
  protected: 'The owner and the people you share it with may change its settings; the hotspot and developer mode stay with the owner.',
  'locked-down': 'Only the owner may change its settings.',
  custom: 'Its settings are not one of the three presets.'
}

const LEVEL_WORDS: Record<string, string> = { relaxed: 'Relaxed', standard: 'Standard', strict: 'Strict' }

/** Null when nothing is known about who can get in: nothing is said on a guess. */
export function opennessOf (entry: AccessEntry | null | undefined, preset: PresetState | null, levels: LevelsPreset | string | null | undefined): Openness | null {
  if (entry !== 'open' && entry !== 'protected') return null
  const lines: Openness['lines'] = [{ id: 'entry', label: 'Who can get in', text: ENTRY_TEXT[entry] }]
  if (preset) lines.push({ id: 'preset', label: 'Who can change settings', text: `${presetLabel(preset)}. ${PRESET_TEXT[preset]}` })
  if (levels) lines.push({ id: 'levels', label: 'Access levels', text: `${LEVEL_WORDS[levels] ?? levels}.` })
  const entryWord = entry === 'open' ? 'open' : 'protected'
  const headline = preset && preset !== 'custom' && preset !== entry && preset !== 'locked-down'
    ? `Entry is ${entryWord}, but its settings follow the ${presetLabel(preset)} preset.`
    : preset === 'locked-down'
      ? `Entry is ${entryWord}, and only the owner may change its settings.`
      : `This printer is ${entryWord}.`
  return { headline, lines }
}
