import { plateState } from '@/services/plate/reading'
import { heaterTile, type HeaterTile } from '@/services/heater'
import type { LedStrip } from '../../live-state'

/**
 * What the printer says of itself, as far as the 3D view can show it: the one thing that goes into the clips (play.ts).
 * It holds only what is reported. Two words stand for the rest, and no clip may turn either into a guess:
 * - 'unknown': the printer has this sensor but can't say now (its first readings, a restart, no connection);
 * - 'unsensed': this printer has no such sensor. The part is drawn where it belongs and nothing is said about it.
 */
export type Unknown = 'unknown'
export type Unsensed = 'unsensed'
export type Axis = 'x' | 'y' | 'z'

/** One touch of the plate with the nozzle, printer millimetres. `no` counts up, so a second touch of one place is a new one. */
export interface Touch { x: number, y: number, z: number, no: number, homing: boolean }
/**
 * A bed measurement: the heights found so far, where the rest will be (null: not told), and whether it is over. The printer
 * touches each place twice, and twice again where the two don't agree: `taps` has the height of every touch, in order.
 */
export interface Mesh { points: Array<{ x: number, y: number, z: number, taps?: number[] }>, planned: Array<[number, number]> | null, over: boolean }
/** A heater, °C. A target of 0 is off. */
export interface Heat { now: number, target: number, status?: HeaterTile['status'] }

export interface MachineState {
  /** The glass plate. */
  plate: 'on' | 'off' | Unknown | Unsensed;
  /** What hangs from it: a print that grows, one that is finished and still there, nothing. No sensor sees it: 'none' only once somebody has confirmed the plate is clear, 'unsensed' on a printer that doesn't ask for that. */
  part: 'growing' | 'left' | 'none' | Unknown | Unsensed;
  /** Something is drawn on the plate: what this page saw being laid there (live-sync.ts), not a word of the printer's. */
  laid?: boolean;
  /** The nozzle lays a line at the start of a print that is in no file: seen by this page too, out of the printer's reports. */
  purging?: boolean;
  /** The desktop start strip by the spine, rather than a lane beside the part. */
  purgeCorner?: boolean;
  /** Live flow, independent of the filament sensor. */
  extruding?: boolean;
  /** The hose's connector on the toolhead; 'unlocking' while its button is held. */
  connector: 'on' | 'unlocking' | 'off' | Unknown | Unsensed;
  /** The lever at the back, and the spine it locks: up, or folded down into the base, where it lies in the toolhead's way. One sensor for both. */
  lever: 'closed' | 'open' | Unknown | Unsensed;
  spine: 'up' | 'folded' | Unknown | Unsensed;
  filament: 'loaded' | 'empty' | Unknown | Unsensed;
  /** Filament on its way, as far as the printer tells. */
  feed: 'still' | 'loading' | 'unloading' | 'grabbed' | 'failed';
  /** The record of what is loaded: its colour (0xRRGGBB) and material. */
  colour: number | Unknown;
  material: string | Unknown;
  /** What there is to show of the last change of that record (colour.ts changeOf): the page's own sum from the reports. */
  change?: 'whole' | 'spool' | 'run';
  /** The axis being homed now, and the ones that are. */
  homing: Axis | 'none' | Unknown;
  homed: Record<Axis, boolean>;
  /** The last touch of the plate, while the printer touches it. */
  touch: Touch | null;
  mesh: Mesh | null;
  /**
   * The printer tunes its resonance: it slides its toolhead along an axis, vibrating faster and faster, and says how fast, Hz;
   * `first`: what it began with. The axis only if it is told or follows from what is.
   */
  shaking: { axis: 'x' | 'y' | Unknown, hz: number, first: number } | null;
  /** The filament ran out and the printer says so. */
  runOut: boolean;
  nozzle: Heat | Unknown;
  bed: Heat | Unknown;
  /** The part fan's speed, 0 to 1, whether the printer is cooling down in a pause, and a fan fault it has latched. */
  fan: number | Unknown;
  cooling: boolean;
  fanFault: boolean;
  /**
   * Whether the printer is being heard: there is a connection and its first report has come. While it is not, what is said
   * here is nothing new; the clips then keep what they showed last, pale (play.ts).
   */
  heard: boolean;
  /** What it is doing. 'stopped': an emergency stop or a shutdown. 'offline': nobody can say anything. */
  activity: 'idle' | 'moving' | 'preparing' | 'waiting' | 'printing' | 'paused' | 'updating' | 'fault' | 'stopped' | 'offline' | Unknown;
  /** The printer's own codes, and why it paused. */
  faults: readonly string[];
  pauseReason: string | null;
  /** Each strip's pixels, or null for a strip that isn't there. */
  leds: { left: LedStrip, right: LedStrip };
}

/** Nothing heard yet. */
export const NOTHING_KNOWN: Readonly<MachineState> = Object.freeze({
  heard: false,
  plate: 'unknown',
  part: 'unknown',
  connector: 'unknown',
  lever: 'unknown',
  spine: 'unknown',
  filament: 'unknown',
  feed: 'still',
  colour: 'unknown',
  material: 'unknown',
  homing: 'unknown',
  homed: { x: false, y: false, z: false },
  touch: null,
  mesh: null,
  shaking: null,
  runOut: false,
  nozzle: 'unknown',
  bed: 'unknown',
  fan: 'unknown',
  cooling: false,
  fanFault: false,
  activity: 'unknown',
  faults: [],
  pauseReason: null,
  leds: { left: null, right: null }
})

/** Where the state is read from: Klipper's status objects as Moonraker gives them, and what the page knows besides. */
export interface MachineFacts {
  readings?: { nozzle: HeaterTile, bed: HeaterTile };
  printer: Record<string, any>;
  /** The printer's first status has come: before, nothing is known. */
  arrived: boolean;
  /** There is a connection to it, and its firmware is ready. */
  online: boolean;
  ready: boolean;
  updating?: boolean;
  /** The axis that was seen to look for its end (homing-glide.ts), 'unknown' while a homing goes on and none was. */
  homing?: MachineState['homing'];
  touches?: ReadonlyArray<{ x: number, y: number, z: number, homing: boolean }>;
  mesh?: Mesh | null;
  shaking?: MachineState['shaking'];
  colour?: number | null;
  material?: string | null;
  /** The open prompt's title: loading and unloading aren't reported as a field yet. */
  prompt?: string | null;
}

const PARTS = ['printing', 'paused']
const FEED: Record<string, MachineState['feed']> = { 'Filament Load': 'loading', 'Unload Filament': 'unloading', 'Load Mode': 'grabbed', 'Filament Load Failed': 'failed' }
function heat (r: HeaterTile): Heat | Unknown {
  if (r.temperature === null || r.target === null) return 'unknown'
  return { now: r.temperature, target: r.target, status: r.status }
}

/** One of the printer's own words turned into ours; anything it hasn't settled on is unknown. */
function read<T extends string> (said: unknown, words: Record<string, T>): T | Unknown | Unsensed | null {
  if (typeof said !== 'string') return null
  if (said === 'none') return 'unsensed'
  return words[said] ?? 'unknown'
}

/** The state from what the printer reports: from its own state machine (`m1_machine`) where it has one, else sensor by sensor. */
export function machineState (f: MachineFacts): MachineState {
  if (!f.arrived) return { ...NOTHING_KNOWN, activity: f.online ? 'unknown' : 'offline' }
  const p = f.printer
  const machine = p.m1_machine ?? {}
  const c = machine.conditions ?? {}
  const print = String(p.print_stats?.state ?? '')
  const head = p['mcu toolhead']
  const sensor = p['filament_switch_sensor filament_sensor_toolhead']
  const band = c.column === undefined || c.column === 'none' ? p.z_power?.z : c.column

  const plate = plateState(p, !p.readingsStale, p.heater_bed?.temperature)
  const plugged = read(c.toolhead, { connected: 'on', disconnected: 'off' } as const)
  const connector = plugged && plugged !== 'unsensed' ? plugged : head ? (head.non_critical_disconnected ? 'off' : 'on') : 'unsensed'
  const loaded = read(c.filament, { present: 'loaded', absent: 'empty' } as const)
  const spine = band === undefined || band === null || band === 'none' ? 'unsensed' : band === 'absent' ? 'folded' : band === 'locked' || band === 'unlocked' ? 'up' : 'unknown'
  const lever = spine === 'unsensed' ? 'unsensed' : band === 'locked' ? 'closed' : band === 'unlocked' ? 'open' : 'unknown'
  const homed = String(p.toolhead?.homed_axes ?? '').toLowerCase()
  const done = { x: homed.includes('x'), y: homed.includes('y'), z: homed.includes('z') }
  const touches = f.touches ?? []
  const last = touches[touches.length - 1]
  const faults = Array.isArray(machine.faults) ? machine.faults.filter((v: unknown): v is string => typeof v === 'string') : []

  return {
    heard: f.online,
    plate,
    part: PARTS.includes(print) ? 'growing' : c.plate_cleared === false ? 'left' : c.plate_cleared === true ? 'none' : c.plate_cleared === undefined ? 'unsensed' : 'unknown',
    connector: connector === 'on' && p['gcode_button toolhead_umbilical_unlock_button']?.state === 'PRESSED' ? 'unlocking' : connector,
    lever,
    spine,
    filament: loaded && loaded !== 'unsensed' ? loaded : !sensor ? 'unsensed' : sensor.enabled === false ? 'unknown' : sensor.filament_detected ? 'loaded' : 'empty',
    feed: FEED[f.prompt ?? ''] ?? 'still',
    colour: typeof f.colour === 'number' ? f.colour : 'unknown',
    material: f.material || 'unknown',
    homing: f.homing ?? 'none',
    homed: done,
    touch: last ? { x: last.x, y: last.y, z: last.z, homing: last.homing, no: touches.length } : null,
    mesh: f.mesh ?? null,
    shaking: f.shaking ?? null,
    runOut: print === 'paused' && machine.pause_reason === 'filament_out',
    nozzle: heat(f.readings?.nozzle ?? heaterTile(p.extruder?.temperature, p.extruder?.target, undefined, false, false, p.readingsStale)),
    bed: heat(f.readings?.bed ?? heaterTile(p.heater_bed?.temperature, p.heater_bed?.target, undefined, false, false, p.readingsStale)),
    fan: Number.isFinite(p.fan?.speed) ? Math.min(1, Math.max(0, p.fan.speed)) : 'unknown',
    cooling: machine.cooling === true,
    fanFault: c.fan_fault === true,
    activity: doing(f, print, faults, machine.activity),
    faults,
    pauseReason: typeof machine.pause_reason === 'string' ? machine.pause_reason : null,
    leds: { left: p['neopixel Left']?.color_data ?? null, right: p['neopixel Right']?.color_data ?? null }
  }
}

function doing (f: MachineFacts, print: string, faults: readonly string[], activity: unknown): MachineState['activity'] {
  if (!f.online) return 'offline'
  // The firmware's own word for a halt; an emergency stop ends there too.
  if (f.printer.webhooks?.state === 'shutdown' || f.printer.webhooks?.state === 'error') return 'stopped'
  if (f.updating) return 'updating'
  if (!f.ready) return 'unknown'
  if (print === 'paused') return 'paused'
  if (activity === 'waiting' || activity === 'preparing') return activity
  if (print === 'printing') return 'printing'
  if (faults.length || activity === 'error') return 'fault'
  return activity === 'busy' ? 'moving' : 'idle'
}
