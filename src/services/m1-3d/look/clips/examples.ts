import { NOTHING_KNOWN, type MachineState } from './state'
import type { HomingEnds } from '../../homing-glide'

/**
 * Every state the 3D view can show, without a printer: for the preview (src/dev/m1-stage), the tests and the pictures.
 * Each is a short story: what the printer reports, and when, ms from its start.
 */
export interface Example {
  /** What it is about, as the page's address names it: ?play=plate. */
  name: string;
  title: string;
  /** What is true before it starts, on top of FITTED. */
  before?: Partial<MachineState>;
  steps: ReadonlyArray<{ at: number, set: Partial<MachineState> }>;
  /** Where the head and the plate are meanwhile, printer millimetres: the axes are the printer's, never a clip's. */
  axes?: ReadonlyArray<{ at: number, x?: number, y?: number, z?: number, ms?: number }>;
  /** A part hangs from the glass: this share of the preview's print. */
  printed?: number;
  /** It goes on growing by this share, over the story. */
  grows?: number;
  /** It is being printed: the head goes along its lines, as reports from a printer would have it. */
  prints?: boolean;
}

/** Where an M1 finds the ends of its axes, as its configuration says. */
export const M1_ENDS: HomingEnds = { x: { at: 200, up: true, speed: 60 }, y: { at: 180, up: true, speed: 60 }, z: { at: 0, up: false, speed: 10 } }

/** A machine at rest with everything fitted and nothing on. */
export const FITTED: Readonly<MachineState> = Object.freeze({
  heard: true,
  plate: 'on',
  part: 'none',
  connector: 'on',
  lever: 'closed',
  spine: 'up',
  filament: 'loaded',
  feed: 'still',
  colour: 0x0f9a8e,
  material: 'PLA',
  homing: 'none',
  homed: { x: true, y: true, z: true },
  touch: null,
  mesh: null,
  runOut: false,
  nozzle: { now: 24, target: 0 },
  bed: { now: 23, target: 0 },
  fan: 0,
  cooling: false,
  fanFault: false,
  activity: 'idle',
  faults: [],
  pauseReason: null,
  leds: { left: null, right: null }
})

const HOT = { nozzle: { now: 220, target: 220 }, bed: { now: 60, target: 60 } }
const PRINTING: Partial<MachineState> = { ...HOT, activity: 'printing', part: 'growing', fan: 0.8 }

const PLAN: Array<[number, number]> = []
for (const y of [15, 65, 115, 165]) for (const x of [20, 73, 127, 180]) PLAN.push([x, y])
/** A plate that hangs: high at the back left, low at the front right, so that every colour is to be seen. */
const heightAt = (x: number, y: number) => 0.17 * Math.cos(x / 62) + 0.12 * Math.cos(y / 60)
/** Row by row, back and forth. */
const POINTS = PLAN.map((_, i) => PLAN[(i >> 2) % 2 ? (i | 3) - (i & 3) : i]).map(([x, y]) => ({ x, y, z: heightAt(x, y) }))
const POINT_MS = 720
const rainbow = (shift: number, n = 14) => Array.from({ length: n }, (_, i) => [0, 1, 2].map(k => 0.5 + 0.5 * Math.cos((i / n + shift + k / 3) * Math.PI * 2)))

export const EXAMPLES: readonly Example[] = [
  {
    name: 'homing',
    title: 'Homing, axis by axis',
    before: { homed: { x: false, y: false, z: false } },
    steps: [
      // The M1's own order. Where an axis is, it says again once that axis is found.
      { at: 400, set: { homing: 'y', activity: 'moving' } },
      { at: 1900, set: { homing: 'x', homed: { x: false, y: true, z: false } } },
      { at: 3700, set: { homing: 'z', homed: { x: true, y: true, z: false } } },
      { at: 9400, set: { homing: 'none', homed: { x: true, y: true, z: true }, activity: 'idle' } }
    ],
    axes: [{ at: 0, x: 200, y: 180, z: 0 }, { at: 1900, y: 170 }, { at: 3700, x: 100, y: 66, ms: 900 }, { at: 9400, z: 10, ms: 600 }, { at: 10100, x: 195, y: 175, z: 60, ms: 1800 }]
  },
  {
    name: 'touch',
    title: 'One touch of the plate',
    before: { activity: 'moving' },
    steps: [{ at: 700, set: { touch: { x: 100, y: 90, z: 0.012, no: 1, homing: true } } }, { at: 1700, set: { touch: { x: 100, y: 90, z: 0.010, no: 2, homing: true } } }],
    axes: [{ at: 0, x: 100, y: 90, z: 8 }, { at: 450, z: 0.2 }, { at: 900, z: 4 }, { at: 1450, z: 0.2 }, { at: 1900, z: 8 }]
  },
  {
    name: 'mesh',
    title: 'Measuring the plate, point by point',
    before: { activity: 'moving', mesh: { points: [], planned: PLAN, over: false } },
    steps: [
      ...POINTS.map((p, i) => ({ at: 400 + i * POINT_MS, set: { touch: { ...p, no: i + 1, homing: false }, mesh: { points: POINTS.slice(0, i + 1), planned: PLAN, over: false } } })),
      { at: 700 + POINTS.length * POINT_MS, set: { touch: null, mesh: { points: POINTS, planned: PLAN, over: true }, activity: 'idle' as const } }
    ],
    // Off to the next place, down onto the glass for the touch, and off it again.
    axes: POINTS.flatMap((p, i) => [{ at: i * POINT_MS, x: p.x, y: p.y, z: 3, ms: 330 }, { at: i * POINT_MS + 330, z: 0, ms: 70 }, { at: i * POINT_MS + 470, z: 3, ms: 100 }])
  },
  { name: 'printing', title: 'Printing, line after line', before: PRINTING, steps: [], printed: 0.3, prints: true },
  { name: 'plate', title: 'The plate comes off and goes back', steps: [{ at: 300, set: { plate: 'off' } }, { at: 3000, set: { plate: 'on' } }] },
  { name: 'plate-with-print', title: 'A finished print is taken off with the plate, and the plate goes back without it', before: { part: 'unsensed' }, steps: [{ at: 300, set: { plate: 'off' } }, { at: 3200, set: { plate: 'on' } }], printed: 0.4 },
  { name: 'plate-mid-print', title: 'The plate comes off in the middle of a print, and goes back with it', before: PRINTING, steps: [{ at: 300, set: { plate: 'off', activity: 'paused', pauseReason: 'plate_removed' } }, { at: 3200, set: { plate: 'on' } }], printed: 0.4 },
  { name: 'plate-unknown', title: 'The printer can’t say whether the plate is on', steps: [{ at: 300, set: { plate: 'unknown' } }, { at: 3000, set: { plate: 'on' } }] },
  { name: 'part', title: 'A finished print, until somebody says the plate is clear', before: PRINTING, steps: [{ at: 600, set: { activity: 'idle', part: 'left', fan: 0, nozzle: { now: 200, target: 0 }, bed: { now: 58, target: 0 } } }, { at: 4000, set: { part: 'none' } }], printed: 1 },
  { name: 'part-unknown', title: 'After a restart: is there still a print?', before: { part: 'unknown' }, steps: [] },
  { name: 'both-off', title: 'A printer whose plate is off and whose toolhead is disconnected, as the page opens', before: { plate: 'off', connector: 'off', laid: true }, steps: [{ at: 3000, set: { connector: 'on' } }, { at: 5600, set: { plate: 'on' } }], printed: 0.25 },
  { name: 'belts-sideways', title: 'The toolhead goes from side to side: the belt in the channel runs both ways', before: { plate: 'off', laid: true }, steps: [], axes: [{ at: 0, x: 55, y: 145 }, ...[0, 1, 2].flatMap(i => [{ at: 400 + i * 2600, x: 150, ms: 1300 }, { at: 1700 + i * 2600, x: 55, ms: 1300 }])] },
  { name: 'belts-back-and-forth', title: 'The rail goes back and forth: both strands in the channel run with it', before: { plate: 'off', laid: true }, steps: [], axes: [{ at: 0, x: 150, y: 60 }, ...[0, 1, 2].flatMap(i => [{ at: 400 + i * 2600, y: 155, ms: 1300 }, { at: 1700 + i * 2600, y: 60, ms: 1300 }])] },
  { name: 'belts-round', title: 'The toolhead goes round: the belt does both at once', before: { plate: 'off', laid: true }, steps: [], axes: [{ at: 0, x: 145, y: 115 }, ...Array.from({ length: 49 }, (_, i) => ({ at: 400 + i * 160, x: 105 + 40 * Math.cos((i + 1) * Math.PI / 8), y: 115 + 40 * Math.sin((i + 1) * Math.PI / 8), ms: 160 }))] },
  { name: 'connector', title: 'The hose’s connector comes off and goes on', steps: [{ at: 300, set: { connector: 'unlocking' } }, { at: 1100, set: { connector: 'off' } }, { at: 4700, set: { connector: 'on' } }] },
  { name: 'connector-unknown', title: 'The printer can’t say whether the toolhead is there', steps: [{ at: 300, set: { connector: 'unknown' } }] },
  { name: 'lever', title: 'The lever at the back opens and closes', steps: [{ at: 300, set: { lever: 'open' } }, { at: 2400, set: { lever: 'closed' } }] },
  { name: 'spine', title: 'The spine is folded down, with everything still on it', before: { laid: true }, steps: [{ at: 400, set: { spine: 'folded', lever: 'unknown', plate: 'unknown', homed: { x: false, y: false, z: false } } }], printed: 0.25 },
  { name: 'spine-up', title: 'The spine comes up again, is locked, and the plate goes on', before: { spine: 'folded', lever: 'unknown', plate: 'unknown', homed: { x: false, y: false, z: false } }, steps: [{ at: 500, set: { spine: 'up', lever: 'open' } }, { at: 3900, set: { lever: 'closed' } }, { at: 8000, set: { plate: 'on' } }] },
  { name: 'spine-flush', title: 'Folded and its hose unplugged: the toolhead lies against the spine, and clears the way before that comes up', before: { spine: 'folded', lever: 'unknown', plate: 'unknown', homed: { x: false, y: false, z: false } }, steps: [{ at: 700, set: { connector: 'off' } }, { at: 5200, set: { spine: 'up', lever: 'open' } }] },
  { name: 'spine-cleared', title: 'The spine is folded down after everything has been taken off it', before: { plate: 'off', filament: 'empty', lever: 'open' }, steps: [{ at: 400, set: { spine: 'folded', lever: 'unknown', homed: { x: false, y: false, z: false } } }, { at: 7500, set: { spine: 'up', lever: 'open' } }] },
  { name: 'filament', title: 'Filament loaded, then taken out', before: { filament: 'empty', colour: 'unknown', material: 'unknown' }, steps: [{ at: 300, set: { feed: 'loading' } }, { at: 900, set: { filament: 'loaded', colour: 0x0f9a8e, material: 'PLA' } }, { at: 3600, set: { feed: 'still' } }, { at: 4600, set: { feed: 'unloading' } }, { at: 5000, set: { filament: 'empty' } }, { at: 7200, set: { feed: 'still' } }] },
  { name: 'grab', title: 'The toolhead takes hold of the filament, or doesn’t', before: { filament: 'empty' }, steps: [{ at: 300, set: { feed: 'loading' } }, { at: 1500, set: { feed: 'failed' } }, { at: 3200, set: { feed: 'loading' } }, { at: 4400, set: { feed: 'grabbed', filament: 'loaded' } }] },
  { name: 'run-out', title: 'The filament has run out', before: PRINTING, steps: [{ at: 800, set: { runOut: true, filament: 'empty', activity: 'paused', pauseReason: 'filament_out' } }], printed: 0.4 },
  { name: 'change', title: 'Another filament: the old one out, its spool off, a new spool on, the new one in', steps: [{ at: 500, set: { colour: 0xe8622c, material: 'PETG' } }] },
  { name: 'change-by-hand', title: 'The same by hand: the sensor sees the old one go and the new one come', steps: [{ at: 400, set: { feed: 'unloading' } }, { at: 700, set: { filament: 'empty' } }, { at: 3600, set: { feed: 'loading', filament: 'loaded', colour: 0x3b6fe0, material: 'PETG' } }, { at: 9000, set: { feed: 'still' } }] },
  { name: 'colour', title: 'Another colour, in the middle of a print', before: PRINTING, steps: [{ at: 600, set: { colour: 0xe8622c, material: 'PETG' } }, { at: 4600, set: { colour: 0x3b6fe0 } }], printed: 0.15, grows: 0.55 },
  { name: 'heating', title: 'Heating up, then cooling down', steps: [...[24, 60, 110, 160, 200, 219].map((now, i) => ({ at: 300 + i * 600, set: { nozzle: { now, target: 220 }, bed: { now: 23 + i * 7, target: 60 } } })), { at: 4200, set: { ...HOT } }, { at: 5600, set: { nozzle: { now: 190, target: 0 }, bed: { now: 55, target: 0 } } }, { at: 7000, set: { nozzle: { now: 60, target: 0 }, bed: { now: 35, target: 0 } } }] },
  { name: 'fans', title: 'The fans, and one that fails', before: { ...HOT, activity: 'printing', part: 'growing' }, steps: [{ at: 300, set: { fan: 0.4 } }, { at: 1500, set: { fan: 1 } }, { at: 3600, set: { fan: 0, fanFault: true, faults: ['fan_fault'], activity: 'paused', pauseReason: 'fan_fault' } }], printed: 0.2 },
  { name: 'pause', title: 'Paused, then going on', before: PRINTING, steps: [{ at: 600, set: { activity: 'paused', pauseReason: 'user', cooling: true, nozzle: { now: 180, target: 0 } } }, { at: 3600, set: { ...PRINTING, pauseReason: null, cooling: false } }], printed: 0.4 },
  { name: 'fault-bed', title: 'The bed has no power', before: PRINTING, steps: [{ at: 600, set: { activity: 'paused', faults: ['bed_power_fault'], pauseReason: 'bed_power_fault' } }], printed: 0.4 },
  { name: 'fault-hotend', title: 'The hot end’s sensor fails', steps: [{ at: 600, set: { activity: 'fault', faults: ['hotend_failed'] } }] },
  { name: 'stopped', title: 'An emergency stop', before: PRINTING, steps: [{ at: 900, set: { activity: 'stopped' } }], axes: [{ at: 0, x: 60, y: 60, z: 30 }, { at: 100, x: 150 }, { at: 700, x: 60 }], printed: 0.4 },
  { name: 'offline', title: 'No connection', before: PRINTING, steps: [{ at: 600, set: { ...NOTHING_KNOWN, activity: 'offline' } }, { at: 4000, set: { ...FITTED, ...PRINTING } }], printed: 0.4 },
  { name: 'leds', title: 'The light under the deck, pixel by pixel', steps: Array.from({ length: 24 }, (_, i) => ({ at: 200 + i * 160, set: { leds: { left: rainbow(i / 24), right: rainbow(0.5 - i / 24) } } })) },
  { name: 'update', title: 'The printer updates itself', steps: [{ at: 300, set: { activity: 'updating' } }, { at: 4300, set: { activity: 'idle' } }] },
  { name: 'restart', title: 'The printer’s firmware starts again: nothing is heard for a moment', before: { ...PRINTING }, steps: [{ at: 600, set: { ...NOTHING_KNOWN } }, { at: 4000, set: { ...FITTED, nozzle: { now: 196, target: 0 }, bed: { now: 57, target: 0 }, part: 'unknown' } }], printed: 0.4 },
  { name: 'heat-unknown', title: 'Hot, and then the temperatures don’t come any more', before: { nozzle: { now: 215, target: 215 }, bed: { now: 60, target: 60 } }, steps: [{ at: 1200, set: { nozzle: 'unknown', bed: 'unknown' } }, { at: 4200, set: { nozzle: { now: 205, target: 0 }, bed: { now: 58, target: 0 } } }] },
  { name: 'nothing', title: 'Nothing is known yet', before: { ...NOTHING_KNOWN }, steps: [] }
]

export const exampleOf = (name: string | null): Example | undefined => EXAMPLES.find(e => e.name === name)

/** The machine's state in a story, `at` ms after its start. */
export function stateAt (e: Example, at: number): MachineState {
  return Object.assign({}, FITTED, e.before, ...e.steps.filter(s => s.at <= at).map(s => s.set))
}

/** Where its axes are then: each goes from one place to the next at an even speed, as a printer's do. */
export function axesAt (e: Example, at: number): { x: number, y: number, z: number } {
  const now = { x: 100, y: 90, z: 40 }
  const MOVE_MS = 380
  for (const s of e.axes ?? []) {
    if (s.at > at) break
    const k = s.at === 0 ? 1 : Math.min(1, (at - s.at) / (s.ms ?? MOVE_MS))
    for (const a of ['x', 'y', 'z'] as const) if (s[a] !== undefined) now[a] += (s[a]! - now[a]) * k
  }
  return now
}
