import { uploadErrorText } from '@/mixins/files'

/** Where the printer keeps the live calibration, and the read-only copy that came with it (Moonraker roots). */
export const CALIBRATION_ROOT = 'calibration'
export const CALIBRATION_FILE = 'calibration.cfg'
export const DEFAULTS_ROOT = 'defaults'

/**
 * The file the Reset to defaults button belongs to: calibration.cfg at the top of the calibration root.
 * `path` is the editor's folder, with or without the root in front of it.
 */
export function isCalibrationCfg (root: string, path: string, filename: string): boolean {
  if (root !== CALIBRATION_ROOT || filename !== CALIBRATION_FILE) return false
  const folder = path === root ? '' : path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path
  return folder === ''
}

/** Why the button is off right now, or '' when it may be used. */
export function resetBlockedReason (state: { printing: boolean, savePending: boolean, away: boolean, uploading: boolean }): string {
  // The printer's access policy makes the calibration upload home-network only, so away it would only be refused.
  if (state.away) return "Only on the printer's home network."
  if (state.printing) return 'Not while a print is running or paused.'
  if (state.savePending) return 'Save or restart first: there are unsaved SAVE_CONFIG results waiting for a Klipper restart.'
  if (state.uploading) return 'Wait for the save in progress to finish.'
  return ''
}

export function resetConfirmText (dirty: boolean): string {
  return 'This replaces calibration.cfg with the version that came with this printer. ' +
    'Your saved calibration (Z offset, bed mesh, input shaper and so on) will be lost. ' +
    'The printer uses the defaults after Klipper restarts.' +
    (dirty ? ' Your unsaved edits in this editor will be discarded.' : '')
}

export const RESET_DONE = 'Calibration reset to the defaults. Restart Klipper to load them.'
export const RESET_READ_FAILED = "This printer's default calibration couldn't be read"

export type ResetResult = { ok: true, contents: string } | { ok: false, message: string }

/**
 * Reads the image default, then writes it with the editor's own upload, so the printer's calibration
 * content guard checks the bytes. Never a copy or a move (the printer refuses defaults to calibration
 * without developer mode, on purpose). A failed read writes nothing.
 */
export async function resetCalibration (io: {
  read: () => Promise<string>
  write: (contents: string) => Promise<unknown>
}): Promise<ResetResult> {
  let contents: string
  try {
    contents = await io.read()
  } catch {
    return { ok: false, message: RESET_READ_FAILED }
  }
  if (typeof contents !== 'string' || contents.length === 0) return { ok: false, message: RESET_READ_FAILED }
  try {
    await io.write(contents)
  } catch (error) {
    return { ok: false, message: `The printer didn't accept the reset: ${uploadErrorText(error)}` }
  }
  return { ok: true, contents }
}
