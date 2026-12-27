import { CLIPS } from '..'
import { ClipPlayer } from '../play'
import { plainLook } from '../look'
import { machineState, type MachineFacts, type MachineState } from '../state'
import { FITTED } from '../examples'

/** The page's own clips, as the live view runs them. */
export const machine = (part: Partial<MachineState> = {}): MachineState => ({ ...FITTED, ...part })
export const player = (first: MachineState = machine()) => {
  const p = new ClipPlayer(CLIPS)
  p.set(first, 0)
  return p
}
export const at = (p: ClipPlayer, now: number) => p.frame(now, plainLook())
/** What every printer reports, whatever else it does. */
const COLD = { extruder: { temperature: 24, target: 0 }, heater_bed: { temperature: 23, target: 0 }, fan: { speed: 0 } }
/** A state read from the printer's own reports, as the page reads it. */
export const reported = (printer: Record<string, any>, more: Partial<MachineFacts> = {}) =>
  machineState({ printer: { ...COLD, ...printer }, arrived: true, online: true, ready: true, ...more })
