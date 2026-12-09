/** The printer's one filament record: Muon3D_Klipper core/M1/macros/filament.cfg (KAN-9485), a save_variables entry. Control only reads it. */
export const FILAMENT_RECORD_VARIABLE = 'muon_filament'

/** "#RRGGBB" (any case, hash optional) as "#RRGGBB" upper case, else null. Same rule as model.ts normaliseColour; kept here so the two files do not import each other. */
function hexColour (value: unknown): string | null {
  if (typeof value !== 'string') return null
  const hex = value.trim().replace(/^#/, '')
  return /^[0-9a-f]{6}$/i.test(hex) ? `#${hex.toUpperCase()}` : null
}

/** The macros' own allowlist for MATERIAL: 1 to 16 characters from A-Z, 0-9, _ + . - (upper case when written; read leniently). */
const MATERIAL_ALLOWLIST = /^[A-Za-z0-9_+.-]{1,16}$/

export interface FilamentRecord {
  /** What the macros say: true after MUON_SET_FILAMENT, false after MUON_CLEAR_FILAMENT (the material, colour and name are kept). */
  loaded: boolean;
  material: string | null;
  /** "#RRGGBB", or null when unknown. */
  colour: string | null;
  name: string | null;
  source: 'user' | 'spool' | 'file' | null;
}

/**
 * The record from save_variables.variables, or null when the printer has none
 * yet (it arrives with a MuonOS pin bump) or it is malformed: the caller then
 * falls back to the legacy variables, as before. A record whose material or
 * colour fails validation is malformed as a whole, never half-trusted.
 */
export function readFilamentRecord (variables: unknown): FilamentRecord | null {
  const raw = (variables as Record<string, unknown> | null | undefined)?.[FILAMENT_RECORD_VARIABLE]
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>
  if (rec.v !== 1 || typeof rec.loaded !== 'boolean') return null
  let material: string | null = null
  if (rec.material !== null && rec.material !== undefined) {
    if (typeof rec.material !== 'string' || !MATERIAL_ALLOWLIST.test(rec.material)) return null
    material = rec.material.toUpperCase()
  }
  let colour: string | null = null
  if (rec.colour !== null && rec.colour !== undefined) {
    colour = hexColour(rec.colour)
    if (!colour) return null
  }
  if (rec.loaded && !material) return null
  const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim().slice(0, 40) : null
  const source = rec.source === 'user' || rec.source === 'spool' || rec.source === 'file' ? rec.source : null
  return { loaded: rec.loaded, material, colour, name, source }
}

/**
 * The G-code that sets the loaded filament on a printer that keeps the record: MUON_SET_FILAMENT, the printer's one
 * writer (it validates again). Null when an argument fails the same patterns as the panel's G-code allowlist
 * (src/services/panel-embed/allow.ts, PR #693; Klipper's own client_allow), so nothing invalid is ever sent.
 * COLOUR is quoted: an unquoted # starts a G-code comment. NAME only when given.
 */
export function muonSetFilamentCommand (args: { material: string, colour?: string | null, name?: string | null, source: 'user' | 'file' | 'spool' }): string | null {
  if (!MATERIAL_ALLOWLIST.test(args.material)) return null
  const parts = [`MATERIAL=${args.material}`]
  if (args.colour) {
    const hex = hexColour(args.colour)
    if (!hex) return null
    parts.push(`COLOUR="${hex}"`)
  }
  if (args.name) {
    if (!/^[A-Za-z0-9 _+.(),/&:-]{1,40}$/.test(args.name)) return null
    parts.push(`NAME="${args.name}"`)
  }
  if (!/^(?:user|spool|file)$/.test(args.source)) return null
  parts.push(`SOURCE=${args.source}`)
  return `MUON_SET_FILAMENT ${parts.join(' ')}`
}

/** MUON_CLEAR_FILAMENT: loaded=false, the material, colour and name are kept. It takes no argument. */
export const MUON_CLEAR_FILAMENT = 'MUON_CLEAR_FILAMENT'
