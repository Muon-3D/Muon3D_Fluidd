import type { SetupStep } from './setup-anim'

/**
 * Which parts the printer says are missing, as the four setup steps (KAN-6012).
 *
 * The printer's `m1_machine` object (Muon3D_Klipper, klippy/extras/m1_machine.py)
 * lists, for each action, the reason codes of what that action still needs:
 *   missing: { print: [...], resume: [...], home_z: [...], home_xy: [...] }
 *   gate:    { action, missing: [...], since } while a print waits for parts
 * Only the codes that are a part to fit become a step. Every other code (filament,
 * bed power, fan, a plate not yet confirmed clear...) has its own place and is left
 * out, and so are the two "checking" codes, which are a moment at start-up, not a part.
 */
export const STEP_OF: Record<string, SetupStep> = {
  toolhead_disconnected: 'toolhead',
  column_absent: 'spine',
  column_unlocked: 'lever',
  // Part way between the bands: the lever is not fully down.
  column_unknown: 'lever',
  plate_absent: 'plate'
}

// The other reasons in m1_machine.REASONS (47cb4cb4). A print may start with
// these: the printer waits for them or reports its own fault. A hand move
// cannot wait on the printer's print gate, so give its reason here.
export const PRINTER_CHECKS: Record<string, string> = {
  column_reading: 'The printer is still checking the spine.',
  plate_unknown: 'The printer is still checking the build plate.',
  hotend_detecting: 'The printer is still checking the hot end.',
  hotend_failed: 'The hot end sensor has a fault.',
  load_cell_fault: 'The load cell has a fault. Check the printer before moving.',
  filament_absent: 'The printer is waiting for filament.',
  filament_not_grabbed: 'The printer has not picked up the filament.',
  bed_power_starting: 'Bed power is starting.',
  bed_power_inhibited: 'Bed power is off.',
  bed_power_fault: 'The bed power supply has a fault.',
  fan_fault: 'The hot end fan has a fault.'
}

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

/** The actions Control can ask the printer for that need parts. `home` is Home all. */
export type PartsAction = 'print' | 'resume' | 'home_z' | 'home_xy' | 'home' | 'print_home' | 'print_xy'

export const ACTIONS: Record<PartsAction, string[]> = {
  print: ['print'],
  // One submission, one list and one answer even when it also moves.
  print_home: ['print', 'home_z', 'home_xy'],
  print_xy: ['print', 'home_xy'],
  resume: ['resume'],
  home_z: ['home_z'],
  home_xy: ['home_xy'],
  home: ['home_z', 'home_xy']
}

function steps (codes: unknown, into: Set<SetupStep>): void {
  if (!Array.isArray(codes)) return
  for (const code of codes) {
    const step = typeof code === 'string' && Object.prototype.hasOwnProperty.call(STEP_OF, code) ? STEP_OF[code] : undefined
    if (step) into.add(step)
  }
}

// Keep the drawing in the dialog's own chunk. The order matches SETUP_STEPS.
const order = [...new Set(Object.values(STEP_OF))]
const inOrder = (set: Set<SetupStep>): SetupStep[] => order.filter(s => set.has(s))

/** The steps `action` is missing, in the order a person does them. Empty when the printer says nothing. */
export function missingFor (status: unknown, action: PartsAction): SetupStep[] {
  const machine = isObject(status) ? status.m1_machine : undefined
  const missing = isObject(machine) && isObject(machine.missing) ? machine.missing : {}
  const out = new Set<SetupStep>()
  for (const key of ACTIONS[action]) steps(missing[key], out)
  return inOrder(out)
}

/** The steps a print that is waiting for parts (the printer's own gate) still needs. Empty when none waits. */
export function gateMissing (status: unknown): SetupStep[] {
  const machine = isObject(status) ? status.m1_machine : undefined
  const gate = isObject(machine) ? machine.gate : undefined
  const out = new Set<SetupStep>()
  if (isObject(gate)) steps(gate.missing, out)
  return inOrder(out)
}
