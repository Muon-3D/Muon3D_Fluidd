/** The printer's one filament record: Muon3D_Klipper core/M1/macros/filament.cfg (KAN-9485), a save_variables entry. Control only reads it. */
export const FILAMENT_RECORD_VARIABLE = 'muon_filament'

/** "#RRGGBB" (any case, hash optional) as "#RRGGBB" upper case, else null. Same rule as model.ts normaliseColour; kept here so the two files do not import each other. */
function hexColour (value: unknown): string | null {
  if (typeof value !== 'string') return null
  const hex = value.trim().replace(/^#/, '')
  return /^[0-9a-f]{6}$/i.test(hex) ? `#${hex.toUpperCase()}` : null
}

/**
 * MUON_SET_FILAMENT's parameters, the same patterns as Klipper's own client_allow (Muon3D_Klipper #192, ca505c07),
 * anchored here: MATERIAL "[A-Za-z0-9_+.-]{1,16}", COLOUR "#?[0-9A-Fa-f]{6}", NAME "[A-Za-z0-9 _+.(),/&:-]{0,40}",
 * SOURCE "user|spool|file". Klipper upper-cases the command word and the parameter names, so they are compared
 * upper-case; the values are checked exactly as written.
 */
const FILAMENT_PARAMS: Record<string, RegExp> = {
  MATERIAL: /^[A-Za-z0-9_+.-]{1,16}$/,
  COLOUR: /^#?[0-9A-Fa-f]{6}$/,
  NAME: /^[A-Za-z0-9 _+.(),/&:-]{0,40}$/,
  SOURCE: /^(?:user|spool|file)$/
}

/** MUON_SET_FILAMENT: MATERIAL required, COLOUR/NAME/SOURCE optional, each once, no other key, no free text, no comment. */
export function setFilamentOk (line: string): boolean {
  const m = /^[ \t]*MUON_SET_FILAMENT((?:[ \t]+[A-Za-z_]+=(?:"[^"]*"|[^#\s"';*]+))*)[ \t]*$/i.exec(line)
  if (!m) return false
  const seen = new Set<string>()
  for (const t of m[1].matchAll(/([A-Za-z_]+)=(?:"([^"]*)"|(\S+))/g)) {
    const key = t[1].toUpperCase()
    const value = t[2] ?? t[3]
    if (seen.has(key) || !FILAMENT_PARAMS[key]?.test(value)) return false
    seen.add(key)
  }
  return seen.has('MATERIAL')
}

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
    if (typeof rec.material !== 'string' || !FILAMENT_PARAMS.MATERIAL.test(rec.material)) return null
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
 * Whose word the loaded filament is. `person`: someone set it on the printer
 * or in Control, or scanned the spool. `slicer`: it was picked in the
 * slicer's material drawer (SOURCE=file), which says what the next file is
 * for and nothing about what is in the printer. `unknown`: the printer keeps
 * no record of whose it is (the legacy variables, or no source).
 */
export function filamentSaidBy (variables: unknown): 'person' | 'slicer' | 'unknown' {
  const source = readFilamentRecord(variables)?.source
  if (source === 'user' || source === 'spool') return 'person'
  return source === 'file' ? 'slicer' : 'unknown'
}

/**
 * The G-code that sets the loaded filament on a printer that keeps the record: MUON_SET_FILAMENT, the printer's one
 * writer (it validates again). Null when an argument fails the same patterns as the panel's G-code allowlist
 * (src/services/panel-embed/allow.ts, PR #693; Klipper's own client_allow), so nothing invalid is ever sent.
 * COLOUR is quoted: an unquoted # starts a G-code comment. NAME only when given.
 */
export function muonSetFilamentCommand (args: { material: string, colour?: string | null, name?: string | null, source: 'user' | 'file' | 'spool' }): string | null {
  if (!FILAMENT_PARAMS.MATERIAL.test(args.material) || !FILAMENT_PARAMS.SOURCE.test(args.source)) return null
  const parts = [`MATERIAL=${args.material}`]
  if (args.colour) {
    const hex = hexColour(args.colour)
    if (!hex) return null
    parts.push(`COLOUR="${hex}"`)
  }
  if (args.name) {
    if (!FILAMENT_PARAMS.NAME.test(args.name)) return null
    parts.push(`NAME="${args.name}"`)
  }
  parts.push(`SOURCE=${args.source}`)
  const command = `MUON_SET_FILAMENT ${parts.join(' ')}`
  return setFilamentOk(command) ? command : null
}
