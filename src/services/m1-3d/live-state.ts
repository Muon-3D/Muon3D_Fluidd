import { plateState } from '@/services/plate/reading'
import { heaterTile, noPlate, type HeaterTile } from '@/services/heater'

/**
 * What the live M1 shows besides where its parts are: the base's round
 * screen, the two LED strips down the trough, and the touches of the plate.
 * The model's own contract for these is m1-model's STATE.md.
 */

export type ScreenStatus = 'idle' | 'printing' | 'paused' | 'heating' | 'cooling' | 'unknown' | 'homing' | 'probing' | 'updating'

/** The base's round screen: MuonUI's Home, as the printer's own panel shows it. */
export interface ScreenState {
  status: ScreenStatus;
  heatLabel?: string;
  /** 0 to 100; shown while printing or paused. */
  progress: number;
  /** Null: not known. */
  nozzleTemp: number | null;
  nozzleTarget: number;
  bedTemp: number | null;
  bedTarget: number;
  jobName: string;
  connected: boolean;
  /** While a print starts: the step it is at, from 0, as the panel's Start screen counts them. Null: it prints, or nothing does. */
  step: number | null;
  /** Seconds left, and the layer it is at of how many; null: not known. */
  left: number | null;
  layer: [number, number] | null;
  /** The filament's colour, as CSS has it. */
  colour: string;
}

export interface Heater {
  temperature?: number;
  target?: number;
}

export interface ScreenFacts {
  /** Klipper's print_stats.state. */
  printState: string;
  /** An update of the printer is under way. */
  updating: boolean;
  /** Homing is under way. */
  homing: boolean;
  /** A bed measurement is under way. */
  probing: boolean;
  /** 0 to 1. */
  progress: number;
  nozzle: Heater | HeaterTile | null;
  bed: Heater | HeaterTile | null;
  /** print_stats.filename. */
  filename: string;
  connected: boolean;
  /** _PRINT_START_MARK.phase: the part of a print's start that has just ended; '' or none while none is starting. */
  phase?: string;
  /** Seconds printed, and what the file was reckoned to take. */
  printed?: number;
  reckoned?: number | null;
  layer?: number | null;
  layers?: number | null;
  colour?: string;
}

/** The steps of a print's start, as the panel names them (MuonUI, src/panel/screens/start.ts). */
export const START_STEPS = ['Homing', 'Wiping nozzle', 'Probing Z', 'Tuning resonance', 'Heating plate', 'Plate mesh', 'Heating nozzle', 'Purge line']
/** Which one runs once this phase has ended. */
const STEP_AFTER: Record<string, number> = {
  start: 0, home: 1, wipe: 2, home_z: 3, resonance: 4, dock_pre_mesh: 4, bed_wait: 5, mesh: 6, save_config: 6, dock: 6, hotend_wait_180: 6, hotend_wait_target: 7, bed_settle: 7, handover: 7
}

/** Seconds left, as the panel reckons them: by its own pace once that says something, else by the file. */
function leftOf ({ progress, printed = 0, reckoned = null }: ScreenFacts): number | null {
  if (progress > 0.05 && printed > 0) return printed / progress * (1 - progress)
  return typeof reckoned === 'number' && Number.isFinite(reckoned) ? reckoned * (1 - progress) : null
}

const reading = (h: ScreenFacts['nozzle']) => h && 'status' in h ? h : heaterTile(h?.temperature, h?.target)

/**
 * What the screen says the printer is doing. A print wins, since the
 * printer homes and measures inside one and its own panel stays on Print;
 * then an update, a measurement, homing, and a heater warming.
 */
export function screenFrom (f: ScreenFacts): ScreenState {
  const nozzle = reading(f.nozzle)
  const bed = f.bed && !('status' in f.bed) && plateState({}, true, f.bed.temperature) === 'off' ? noPlate() : reading(f.bed)
  const heat = [nozzle.status, bed.status]
  let status: ScreenStatus = 'idle'
  if (f.printState === 'printing') status = 'printing'
  else if (f.printState === 'paused') status = 'paused'
  else if (f.updating) status = 'updating'
  else if (f.probing) status = 'probing'
  else if (f.homing) status = 'homing'
  else if (heat.includes('heating')) status = 'heating'
  else if (heat.includes('cooling')) status = 'cooling'
  else if (heat.includes('unknown')) status = 'unknown'
  const name = f.filename.split('/').pop() ?? ''
  return {
    status,
    progress: Math.max(0, Math.min(100, Math.round(f.progress * 100))),
    nozzleTemp: nozzle.temperature,
    nozzleTarget: nozzle.target ?? 0,
    bedTemp: bed.temperature,
    bedTarget: bed.target ?? 0,
    jobName: name,
    connected: f.connected,
    step: status === 'printing' && f.phase ? STEP_AFTER[f.phase] ?? null : null,
    left: status === 'printing' || status === 'paused' ? leftOf(f) : null,
    layer: f.layer ? [f.layer, f.layers ?? 0] : null,
    colour: f.colour ?? '#9aa6a8'
  }
}

/** One place the plate was touched. */
export interface PlateTap {
  x: number;
  y: number;
  /** The height found there, mm. */
  z: number;
  /** A touch homing Z (a PROBE), not a point of the mesh. */
  homing: boolean;
}

/** Past this far from the middle of the mesh's heights a mark is fully blue (low) or red (high). */
export const TAP_SPAN_MM = 0.2

const LOW = [0x4a, 0x8f, 0xe0]
const LEVEL = [0x5c, 0xc9, 0x8f]
const HIGH = [0xf0, 0x6b, 0x61]
/** The accent: homing's touches are not heights of the mesh. */
export const HOMING_COLOUR = 0x80d6d1

/** The middle of the mesh marks' heights, which reads as level. */
export function middleHeight (taps: PlateTap[]): number {
  const zs = taps.filter(t => !t.homing).map(t => t.z).sort((a, b) => a - b)
  if (!zs.length) return 0
  const mid = zs.length >> 1
  return zs.length % 2 ? zs[mid] : (zs[mid - 1] + zs[mid]) / 2
}

/** A mark's colour: green where level with the middle, toward blue lower and red higher. */
export function tapColour (tap: PlateTap, middle: number): number {
  if (tap.homing) return HOMING_COLOUR
  const t = Math.max(-1, Math.min(1, (tap.z - middle) / TAP_SPAN_MM))
  const to = t < 0 ? LOW : HIGH
  const k = Math.abs(t)
  const c = LEVEL.map((v, i) => Math.round(v + (to[i] - v) * k))
  return (c[0] << 16) | (c[1] << 8) | c[2]
}

/** Klipper's color_data for one strip: a [r, g, b, w] per pixel, each 0 to 1. */
export type LedStrip = number[][] | null

/** Whether any pixel of the strips is lit. */
export function stripsLit (left: LedStrip, right: LedStrip): boolean {
  return [left, right].some(strip => !!strip && strip.some(px => px.some(v => v > 0.004)))
}
