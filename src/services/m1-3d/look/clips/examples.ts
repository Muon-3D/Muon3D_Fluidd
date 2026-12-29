import { NOTHING_KNOWN, type MachineState } from './state'
import type { HomingEnds } from '../../homing-glide'
import { FLASH, lightsAt, type Lights, type StatusLook } from './status-lights'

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
  axes?: ReadonlyArray<{ at: number, x?: number, y?: number, z?: number, ms?: number, e?: number }>;
  /** A part hangs from the glass: this share of the preview's print. */
  printed?: number;
  /** What hangs there is several things that haven't met yet. */
  apart?: boolean;
  /** It goes on growing by this share, over the story. */
  grows?: number;
  /** It is being printed: the head goes along its lines, as reports from a printer would have it. */
  prints?: boolean;
  /** Before that it draws its purge line, until so many ms; meanwhile the head is where `axes` say. */
  purges?: number;
  /** What a real M1's status lights show meanwhile (status-lights.ts). None: the printer says nothing about them. */
  lights?: Lights;
}

/** Desktop M1 start code. Absolute axes, relative filament in mm, feed in mm/min, played at 5x. */
function cornerPurge () {
  const axes: Array<NonNullable<Example['axes']>[number]> = [
    { at: 0, x: 160, y: 30, z: 7 },
    { at: 200, x: 199, y: 0.9, ms: 400 },
    { at: 600, z: 0.9, ms: 300 }
  ]
  let at = 900
  const run = (distance: number, end: { x: number } | { y: number }, e: number, feed = 333) => {
    const ms = distance * 12000 / feed
    axes.push({ at, ...end, ms, e })
    at += ms
  }
  run(60, { x: 139 }, 35.92)
  run(1.6, { y: 2.5 }, 0.96)
  run(60, { x: 199 }, 35.92)
  run(2.3, { y: 4.8 }, 0.86)
  // The test lanes use the mean feed of filament over the small steps.
  for (let x = 198; x >= 136; x--) run(1, { x }, 0.30)
  run(2, { y: 6.8 }, 0)
  for (let x = 137; x <= 199; x++) run(1, { x }, 0.37, 600)
  axes.push({ at, z: 7, ms: 220 })
  return { axes, purges: at + 220 }
}
const corner = cornerPurge()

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
  shaking: null,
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

/**
 * Where an M1 measures the whole plate, in its order: Klipper's own generator with the M1's settings (bed_mesh.py). Four by three
 * places row by row, back and forth; the two over the wiper are left out, and four beside it are measured on the way.
 */
const PLAN: Array<[number, number]> = [
  [10, 13], [40, 15], [73, 35], [102, 35], [135, 15], [190, 13],
  [190, 94.5], [130, 94.5], [70, 94.5], [10, 94.5],
  [10, 176], [70, 176], [130, 176], [190, 176]
]
/** A plate that hangs: high at the back left, low at the front right, so that every colour is to be seen. */
const heightAt = (x: number, y: number) => 0.17 * Math.cos(x / 62) + 0.12 * Math.cos(y / 60)
const POINTS = PLAN.map(([x, y], i) => {
  const z = heightAt(x, y)
  // Two touches; at one place they don't agree, so there are two more, and at another the second pair doesn't either.
  const taps = [z + 0.006, z - 0.006]
  if (i === 5 || i === 9) taps.unshift(z + 0.13, z - 0.01)
  if (i === 9) taps.unshift(z - 0.02, z + 0.11)
  return { x, y, z, taps }
})
/** To the next place, and from one touch to the next, as on an M1. */
const [GO_MS, TAP_MS] = [520, 430]
/** Every touch: when, at which place, and which it is there. */
const TAPS = POINTS.flatMap((p, i) => p.taps.map((_, k) => ({ i, k })))
  .map(({ i, k }, n) => ({ i, k, at: 400 + (i + 1) * GO_MS + n * TAP_MS }))
const ALL_TAPPED = TAPS[TAPS.length - 1].at + 500
/** What is known of a place after so many touches: the mean of the last pair, or of what there is of it. */
const after = (p: typeof POINTS[number], n: number) => {
  const taps = p.taps.slice(0, n)
  const pair = taps.slice((n - 1) >> 1 << 1)
  return { x: p.x, y: p.y, z: pair.reduce((a, b) => a + b, 0) / pair.length, taps }
}
/** A sweep as the printer writes it: a line for each whole frequency, two a second. */
const sweep = (axis: 'x' | 'y', first: number, last: number, at: number) =>
  Array.from({ length: last - first + 1 }, (_, i) => ({ at: at + i * 500, set: { shaking: { axis, hz: first + i, first } } }))
const rainbow = (shift: number, n = 14) => Array.from({ length: n }, (_, i) => [0, 1, 2].map(k => 0.5 + 0.5 * Math.cos((i / n + shift + k / 3) * Math.PI * 2)))

/** The printer's own look when it waits for something to do; most of what happens doesn't change it. */
const READY: Lights = [{ at: 0, look: 'ready' }]
/** A flash as a part comes off or goes on, then the look that was on record. */
const flash = (at: number, then: StatusLook): Lights => [{ at, look: 'connected' }, { at: at + FLASH * 1000, look: then }]
const printed = (progress: number, at = 0): Lights => [{ at, look: 'printing', progress }]
/** The eight looks, one after the other, for the story that shows them all; the flash goes back to "ready" each time. */
const EIGHT: Lights = [
  ...READY, ...flash(3000, 'ready'), ...flash(4500, 'ready'), { at: 6000, look: 'setup', perSecond: 34 }, { at: 9000, look: 'printing', perSecond: 34 },
  { at: 12000, look: 'info' }, { at: 15000, look: 'warning' }, { at: 18000, look: 'error' }, { at: 21000, look: 'complete' }
]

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
    axes: [{ at: 0, x: 200, y: 180, z: 0 }, { at: 1900, y: 170 }, { at: 3700, x: 100, y: 66, ms: 900 }, { at: 9400, z: 10, ms: 600 }, { at: 10100, x: 195, y: 175, z: 60, ms: 1800 }],
    lights: READY
  },
  {
    name: 'touch',
    title: 'One touch of the plate',
    before: { activity: 'moving' },
    steps: [{ at: 700, set: { touch: { x: 100, y: 90, z: 0.012, no: 1, homing: true } } }, { at: 1700, set: { touch: { x: 100, y: 90, z: 0.010, no: 2, homing: true } } }],
    axes: [{ at: 0, x: 100, y: 90, z: 8 }, { at: 450, z: 0.2 }, { at: 900, z: 4 }, { at: 1450, z: 0.2 }, { at: 1900, z: 8 }],
    lights: READY
  },
  {
    name: 'mesh',
    title: 'Measuring the plate, touch by touch',
    before: { activity: 'moving', mesh: { points: [], planned: PLAN, over: false } },
    steps: [
      ...TAPS.map(({ i, k, at }, n) => ({
        at,
        set: {
          touch: { x: POINTS[i].x, y: POINTS[i].y, z: POINTS[i].taps[k], no: n + 1, homing: false },
          mesh: { points: [...POINTS.slice(0, i), after(POINTS[i], k + 1)], planned: PLAN, over: false }
        }
      })),
      { at: ALL_TAPPED, set: { touch: null, mesh: { points: POINTS, planned: PLAN, over: true }, activity: 'idle' as const } }
    ],
    // Off to the next place, down onto the glass, a little off it, down again.
    axes: TAPS.flatMap(({ i, k, at }) => [
      ...(k ? [] : [{ at: at - GO_MS - TAP_MS + 120, x: POINTS[i].x, y: POINTS[i].y, z: 3, ms: 480 }, { at: at - 300, z: 0.4, ms: 190 }]),
      { at: at - 80, z: 0, ms: 80 }, { at: at + 60, z: k === POINTS[i].taps.length - 1 ? 3 : 0.4, ms: 90 }
    ]),
    lights: READY
  },
  {
    name: 'resonance',
    title: 'Tuning the resonance: X, back to the middle, then Y',
    before: { activity: 'moving' },
    // The short sweep of a printer that has been tuned before, 10 Hz to each side of what was found then.
    steps: [...sweep('x', 47, 67, 300), { at: 10_600, set: { shaking: null } }, ...sweep('y', 64, 84, 13_000), { at: 23_300, set: { shaking: null } }, { at: 24_500, set: { activity: 'idle' } }],
    axes: [{ at: 0, x: 100, y: 100, z: 20 }],
    lights: READY
  },
  {
    name: 'purge',
    title: 'The M1 purge at the back corner, then the print',
    before: { ...PRINTING, activity: 'preparing', fan: 0 },
    steps: [{ at: corner.purges, set: { activity: 'printing' } }],
    ...corner,
    printed: 0,
    prints: true,
    lights: printed(0)
  },
  {
    name: 'purge-lane',
    title: 'The browser slicer’s purge lane beside the print',
    before: { ...PRINTING, fan: 0 },
    steps: [],
    // The M1's own: slowly to begin with, along the lane, 2 mm towards the print, and half of the way back.
    axes: [
      { at: 0, x: 66, y: 142, z: 12 }, { at: 200, x: 70, y: 150, ms: 400 }, { at: 700, z: 0.15, ms: 300 }, { at: 1100, x: 74, ms: 800, e: 3.2 }, { at: 1900, x: 130, ms: 4200, e: 16.8 },
      { at: 6100, y: 148, ms: 150, e: 0.6 }, { at: 6250, x: 100, ms: 3000, e: 3.3 }, { at: 9250, z: 3, ms: 200 }
    ],
    printed: 0,
    prints: true,
    purges: 9450,
    lights: printed(0)
  },
  { name: 'printing', title: 'Printing, line after line', before: PRINTING, steps: [], printed: 0.3, prints: true, lights: printed(30) },
  { name: 'plate', title: 'The plate comes off and goes back', steps: [{ at: 300, set: { plate: 'off' } }, { at: 3000, set: { plate: 'on' } }], lights: [...READY, ...flash(300, 'ready'), ...flash(3000, 'ready')] },
  { name: 'plate-with-print', title: 'A finished print is taken off with the plate, and the plate goes back without it', before: { part: 'unsensed' }, steps: [{ at: 300, set: { plate: 'off' } }, { at: 3200, set: { plate: 'on' } }], printed: 0.4, lights: [{ at: 0, look: 'complete' }, ...flash(300, 'ready'), ...flash(3200, 'ready')] },
  { name: 'plate-with-parts', title: 'A print that was stopped before its parts met: each falls by itself', before: { part: 'unsensed' }, steps: [{ at: 300, set: { plate: 'off' } }, { at: 3200, set: { plate: 'on' } }], printed: 1, apart: true, lights: [...READY, ...flash(300, 'ready'), ...flash(3200, 'ready')] },
  { name: 'plate-mid-print', title: 'The plate comes off in the middle of a print, and goes back with it', before: PRINTING, steps: [{ at: 300, set: { plate: 'off', activity: 'paused', pauseReason: 'plate_removed' } }, { at: 3200, set: { plate: 'on' } }], printed: 0.4, lights: [...printed(40), ...flash(300, 'warning'), ...flash(3200, 'warning')] },
  { name: 'plate-unknown', title: 'The printer can’t say whether the plate is on', steps: [{ at: 300, set: { plate: 'unknown' } }, { at: 3000, set: { plate: 'on' } }], lights: READY },
  { name: 'part', title: 'A finished print, until somebody says the plate is clear', before: PRINTING, steps: [{ at: 600, set: { activity: 'idle', part: 'left', fan: 0, nozzle: { now: 200, target: 0 }, bed: { now: 58, target: 0 } } }, { at: 4000, set: { part: 'none' } }], printed: 1, lights: [...printed(100), { at: 600, look: 'complete' }, { at: 4000, look: 'ready' }] },
  { name: 'part-unknown', title: 'After a restart: is there still a print?', before: { part: 'unknown' }, steps: [], lights: READY },
  { name: 'both-off', title: 'A printer whose plate is off and whose toolhead is disconnected, as the page opens', before: { plate: 'off', connector: 'off', laid: true }, steps: [{ at: 3000, set: { connector: 'on' } }, { at: 5600, set: { plate: 'on' } }], printed: 0.25, lights: [...READY, ...flash(3000, 'ready'), ...flash(5600, 'ready')] },
  { name: 'belts-sideways', title: 'The toolhead goes from side to side: the belt in the channel runs both ways', before: { plate: 'off', laid: true }, steps: [], axes: [{ at: 0, x: 55, y: 145 }, ...[0, 1, 2].flatMap(i => [{ at: 400 + i * 2600, x: 150, ms: 1300 }, { at: 1700 + i * 2600, x: 55, ms: 1300 }])], lights: READY },
  { name: 'belts-back-and-forth', title: 'The rail goes back and forth: both strands in the channel run with it', before: { plate: 'off', laid: true }, steps: [], axes: [{ at: 0, x: 150, y: 60 }, ...[0, 1, 2].flatMap(i => [{ at: 400 + i * 2600, y: 155, ms: 1300 }, { at: 1700 + i * 2600, y: 60, ms: 1300 }])], lights: READY },
  { name: 'belts-round', title: 'The toolhead goes round: the belt does both at once', before: { plate: 'off', laid: true }, steps: [], axes: [{ at: 0, x: 145, y: 115 }, ...Array.from({ length: 49 }, (_, i) => ({ at: 400 + i * 160, x: 105 + 40 * Math.cos((i + 1) * Math.PI / 8), y: 115 + 40 * Math.sin((i + 1) * Math.PI / 8), ms: 160 }))], lights: READY },
  { name: 'connector', title: 'The hose’s connector comes off and goes on', steps: [{ at: 300, set: { connector: 'unlocking' } }, { at: 1100, set: { connector: 'off' } }, { at: 4700, set: { connector: 'on' } }], lights: [...READY, ...flash(300, 'ready'), ...flash(1100, 'ready'), ...flash(4700, 'ready')] },
  { name: 'connector-unknown', title: 'The printer can’t say whether the toolhead is there', steps: [{ at: 300, set: { connector: 'unknown' } }], lights: READY },
  { name: 'lever', title: 'The lever at the back opens and closes', steps: [{ at: 300, set: { lever: 'open' } }, { at: 2400, set: { lever: 'closed' } }], lights: READY },
  { name: 'spine', title: 'The spine is folded down, with everything still on it', before: { laid: true }, steps: [{ at: 400, set: { spine: 'folded', lever: 'unknown', plate: 'unknown', homed: { x: false, y: false, z: false } } }], printed: 0.25, lights: READY },
  { name: 'spine-up', title: 'The spine comes up again, is locked, and the plate goes on', before: { spine: 'folded', lever: 'unknown', plate: 'unknown', homed: { x: false, y: false, z: false } }, steps: [{ at: 500, set: { spine: 'up', lever: 'open' } }, { at: 3900, set: { lever: 'closed' } }, { at: 8000, set: { plate: 'on' } }], lights: [...READY, ...flash(8000, 'ready')] },
  { name: 'spine-flush', title: 'Folded and its hose unplugged: the toolhead lies against the spine, and clears the way before that comes up', before: { spine: 'folded', lever: 'unknown', plate: 'unknown', homed: { x: false, y: false, z: false } }, steps: [{ at: 700, set: { connector: 'off' } }, { at: 5200, set: { spine: 'up', lever: 'open' } }], lights: [...READY, ...flash(700, 'ready')] },
  { name: 'spine-cleared', title: 'The spine is folded down after everything has been taken off it', before: { plate: 'off', filament: 'empty', lever: 'open' }, steps: [{ at: 400, set: { spine: 'folded', lever: 'unknown', homed: { x: false, y: false, z: false } } }, { at: 7500, set: { spine: 'up', lever: 'open' } }], lights: READY },
  { name: 'filament', title: 'Filament loaded, then taken out', before: { filament: 'empty', colour: 'unknown', material: 'unknown' }, steps: [{ at: 300, set: { feed: 'loading' } }, { at: 900, set: { filament: 'loaded', colour: 0x0f9a8e, material: 'PLA' } }, { at: 3600, set: { feed: 'still' } }, { at: 4600, set: { feed: 'unloading' } }, { at: 5000, set: { filament: 'empty' } }, { at: 7200, set: { feed: 'still' } }], lights: [...READY, { at: 300, look: 'info' }, { at: 3600, look: 'ready' }, ...printed(0, 4600), { at: 7200, look: 'info' }] },
  { name: 'grab', title: 'The toolhead takes hold of the filament, or doesn’t', before: { filament: 'empty' }, steps: [{ at: 300, set: { feed: 'loading' } }, { at: 1500, set: { feed: 'failed' } }, { at: 3200, set: { feed: 'loading' } }, { at: 4400, set: { feed: 'grabbed', filament: 'loaded' } }], lights: [...READY, { at: 300, look: 'info' }, { at: 4400, look: 'ready' }] },
  { name: 'run-out', title: 'The filament has run out', before: PRINTING, steps: [{ at: 800, set: { runOut: true, filament: 'empty', activity: 'paused', pauseReason: 'filament_out' } }], printed: 0.4, lights: [...printed(40), { at: 800, look: 'warning' }] },
  { name: 'change', title: 'Another filament: the old one out, its spool off, a new spool on, the new one in', steps: [{ at: 500, set: { colour: 0xe8622c, material: 'PETG' } }], lights: [...READY, ...printed(0, 500), { at: 2100, look: 'info' }, { at: 8500, look: 'ready' }] },
  { name: 'change-by-hand', title: 'The same by hand: the sensor sees the old one go and the new one come', steps: [{ at: 400, set: { feed: 'unloading' } }, { at: 700, set: { filament: 'empty' } }, { at: 3600, set: { feed: 'loading', filament: 'loaded', colour: 0x3b6fe0, material: 'PETG' } }, { at: 9000, set: { feed: 'still' } }], lights: [...READY, ...printed(0, 400), { at: 2000, look: 'info' }, { at: 9000, look: 'ready' }] },
  { name: 'colour', title: 'Another colour, in the middle of a print', before: PRINTING, steps: [{ at: 600, set: { colour: 0xe8622c, material: 'PETG' } }, { at: 4600, set: { colour: 0x3b6fe0 } }], printed: 0.15, grows: 0.55, lights: [{ at: 0, look: 'printing', progress: 15, perSecond: 6.9 }, { at: 600, look: 'info' }, { at: 2400, look: 'printing', progress: 31, perSecond: 6.9 }, { at: 4600, look: 'info' }, { at: 6400, look: 'printing', progress: 59, perSecond: 6.9 }] },
  { name: 'heating', title: 'Heating up, then cooling down', steps: [...[24, 60, 110, 160, 200, 219].map((now, i) => ({ at: 300 + i * 600, set: { nozzle: { now, target: 220 }, bed: { now: 23 + i * 7, target: 60 } } })), { at: 4200, set: { ...HOT } }, { at: 5600, set: { nozzle: { now: 190, target: 0 }, bed: { now: 55, target: 0 } } }, { at: 7000, set: { nozzle: { now: 60, target: 0 }, bed: { now: 35, target: 0 } } }], lights: READY },
  { name: 'fans', title: 'The fans, and one that fails', before: { ...HOT, activity: 'printing', part: 'growing' }, steps: [{ at: 300, set: { fan: 0.4 } }, { at: 1500, set: { fan: 1 } }, { at: 3600, set: { fan: 0, fanFault: true, faults: ['fan_fault'], activity: 'paused', pauseReason: 'fan_fault' } }], printed: 0.2, lights: [...printed(20), { at: 3600, look: 'warning' }] },
  { name: 'pause', title: 'Paused, then going on', before: PRINTING, steps: [{ at: 600, set: { activity: 'paused', pauseReason: 'user', cooling: true, nozzle: { now: 180, target: 0 } } }, { at: 3600, set: { ...PRINTING, pauseReason: null, cooling: false } }], printed: 0.4, lights: [...printed(40), { at: 600, look: 'info' }, ...printed(40, 3600)] },
  { name: 'fault-bed', title: 'The bed has no power', before: PRINTING, steps: [{ at: 600, set: { activity: 'paused', faults: ['bed_power_fault'], pauseReason: 'bed_power_fault' } }], printed: 0.4, lights: [...printed(40), { at: 600, look: 'error' }, { at: 3000, look: 'warning' }] },
  { name: 'fault-hotend', title: 'The hot end’s sensor fails', steps: [{ at: 600, set: { activity: 'fault', faults: ['hotend_failed'] } }], lights: READY },
  { name: 'stopped', title: 'An emergency stop', before: PRINTING, steps: [{ at: 900, set: { activity: 'stopped' } }], axes: [{ at: 0, x: 60, y: 60, z: 30 }, { at: 100, x: 150 }, { at: 700, x: 60 }], printed: 0.4, lights: [...printed(40), { at: 900, look: 'error' }] },
  { name: 'offline', title: 'No connection', before: PRINTING, steps: [{ at: 600, set: { ...NOTHING_KNOWN, activity: 'offline' } }, { at: 4000, set: { ...FITTED, ...PRINTING } }], printed: 0.4, lights: [...printed(40), { at: 600, look: null }, ...printed(40, 4000)] },
  { name: 'leds', title: 'The light under the deck, pixel by pixel', steps: Array.from({ length: 24 }, (_, i) => ({ at: 200 + i * 160, set: { leds: { left: rainbow(i / 24), right: rainbow(0.5 - i / 24) } } })) },
  { name: 'status-lights', title: 'The printer’s eight status lights, three seconds each', before: { plate: 'off', laid: true }, steps: [], axes: [{ at: 0, x: 150, y: 120 }], lights: EIGHT },
  { name: 'update', title: 'The printer updates itself', steps: [{ at: 300, set: { activity: 'updating' } }, { at: 4300, set: { activity: 'idle' } }], lights: [...READY, { at: 3000, look: 'dark' }, { at: 4300, look: 'ready' }] },
  { name: 'restart', title: 'The printer’s firmware starts again: nothing is heard for a moment', before: { ...PRINTING }, steps: [{ at: 600, set: { ...NOTHING_KNOWN } }, { at: 4000, set: { ...FITTED, nozzle: { now: 196, target: 0 }, bed: { now: 57, target: 0 }, part: 'unknown' } }], printed: 0.4, lights: [...printed(40), { at: 600, look: null }, { at: 4000, look: 'ready' }] },
  { name: 'heat-unknown', title: 'Hot, and then the temperatures don’t come any more', before: { nozzle: { now: 215, target: 215 }, bed: { now: 60, target: 60 } }, steps: [{ at: 1200, set: { nozzle: 'unknown', bed: 'unknown' } }, { at: 4200, set: { nozzle: { now: 205, target: 0 }, bed: { now: 58, target: 0 } } }], lights: READY },
  { name: 'nothing', title: 'Nothing is known yet', before: { ...NOTHING_KNOWN }, steps: [] }
]

export const exampleOf = (name: string | null): Example | undefined => EXAMPLES.find(e => e.name === name)

/** The machine's state in a story, `at` ms after its start. Without motion its status lights stand still. */
export function stateAt (e: Example, at: number, moves = true): MachineState {
  return Object.assign({}, FITTED, e.before, ...e.steps.filter(s => s.at <= at).map(s => s.set), e.lights && { leds: lightsAt(e.lights, at, moves) })
}

/** When the last thing happens in a story, ms from its start. */
export const lastOf = (e: Example) => Math.max(0, ...[e.steps, e.axes ?? [], e.lights ?? []].flatMap(list => list.map(s => s.at)))

/** Where its axes are then: each goes from one place to the next at an even speed, as a printer's do. */
export function axesAt (e: Example, at: number): { x: number, y: number, z: number } {
  const now = { x: 100, y: 90, z: 40 }
  const MOVE_MS = 380
  for (const s of e.axes ?? []) {
    if (s.at > at) break
    const k = s.at === 0 || at >= s.at + (s.ms ?? MOVE_MS) ? 1 : (at - s.at) / (s.ms ?? MOVE_MS)
    for (const a of ['x', 'y', 'z'] as const) if (s[a] !== undefined) now[a] = k === 1 ? s[a]! : now[a] + (s[a]! - now[a]) * k
  }
  return now
}
