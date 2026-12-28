import { ACCURATE_RIG, plateTopAt } from './klipper-map'
import { RESTING } from './pose'
import { Y_TOWARD_FRONT } from '@/services/machine/orientation'
import type { Axis } from './look/clips/state'

/**
 * Homing, shown smoothly. While an axis looks for its end the printer has no place for it: Klipper then reports numbers
 * that only serve the search (Y begins at about -90 and jumps when the end is found). So for as long as a homing goes on,
 * the picture doesn't follow those numbers. The part glides from where it is drawn to where its axis finds its end, waits
 * there until that axis is done, and glides on to the place that is then reported.
 *
 * Nothing in it is guessed: the ends, the directions and the speeds are the printer's own settings, and which axis is
 * looking for its end is seen from which one moves towards it (the M1 takes Y before X). An axis without such a setting
 * stays where it is drawn. This is the one exception to "only a report moves the head and the plate"; it is for homing alone.
 */
export interface AxisEnd {
  /** Where the end is, printer millimetres. */
  at: number;
  /** Whether it is looked for towards higher numbers. */
  up: boolean;
  /** mm/s. */
  speed: number;
}
export type HomingEnds = Partial<Record<Axis, AxisEnd>>
type Place = Record<Axis, number | null>

const AXES: readonly Axis[] = ['x', 'y', 'z']
const number = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}

/** The ends as the printer's own configuration has them (Klipper's configfile.settings). */
export function homingEnds (settings: Record<string, any> | undefined): HomingEnds {
  const ends: HomingEnds = {}
  for (const axis of AXES) {
    const s = settings?.[`stepper_${axis}`]
    const at = number(s?.position_endstop)
    if (at === null) continue
    const [low, high] = [number(s.position_min) ?? 0, number(s.position_max)]
    // Not said: worked out the way Klipper does.
    const up = typeof s.homing_positive_dir === 'boolean' ? s.homing_positive_dir : high !== null && at >= high - (high - low) / 4
    // The M1 lowers the plate onto the nozzle at a speed of its own.
    const own = axis === 'z' ? number(settings?.load_cell_home_z?.fast_speed) : null
    ends[axis] = { at, up, speed: Math.max(1, own ?? number(s.homing_speed) ?? 5) }
  }
  return ends
}

/** The model's resting pose in printer millimetres: where an axis is drawn that was never known. */
const REST: Record<Axis, number> = {
  x: ACCURATE_RIG.nozzleX + RESTING.headX * (ACCURATE_RIG.travelX[1] - ACCURATE_RIG.travelX[0]) / 2 + ACCURATE_RIG.plateHalfX,
  y: ACCURATE_RIG.plateHalfZ + (ACCURATE_RIG.nozzleZ + RESTING.headZ * (ACCURATE_RIG.travelZ[1] - ACCURATE_RIG.travelZ[0]) / 2) * (Y_TOWARD_FRONT ? 1 : -1),
  z: plateTopAt(RESTING.z) - ACCURATE_RIG.tipY - ACCURATE_RIG.plateThickness
}

/** Nothing is drawn beyond the machine, printer millimetres. */
const REACH: Record<Axis, [number, number]> = { x: [0, 200], y: [0, 180], z: [0, 160] }
/** This far towards its end, and by no other axis's side, and an axis is looking for it. */
const SEEN_MM = 2
/** A search that failed also moves off: there the number is still far from the end. */
const NEAR_MM = 20
/** A step between two reports that is longer than the speed allows is a number set, not a way gone. */
const possible = (step: number, velocity: number, ms: number) => step <= Math.abs(velocity) * ms / 1000 * 2 + 3
const [LEAST_MS, MOST_MS] = [450, 9000]
/** On to the place reported: a little faster than the head travels. */
const catchUp = (mm: number) => Math.min(1400, Math.max(300, 250 + Math.abs(mm) * 6))
/** Starts and ends softly, and goes evenly in between, as a machine does. */
export function evenly (t: number, soft = 0.2): number {
  const k = Math.min(1, Math.max(0, t))
  const top = 1 / (1 - soft)
  if (k < soft) return top * k * k / (2 * soft)
  if (k > 1 - soft) return 1 - top * (1 - k) * (1 - k) / (2 * soft)
  return top * (k - soft / 2)
}

type Way =
  /** Where the printer says, `off` millimetres away from it at first. */
  | { is: 'follow', off: number, start: number, ms: number }
  /** Where it is drawn. */
  | { is: 'hold' }
  | { is: 'seek', from: number, to: number, start: number, ms: number }

export class HomingGlide {
  /** The axis that is looking for its end now, as far as it was seen; null while none was. */
  axis: Axis | null = null
  /** Every change is there at once: the person has asked for less motion. */
  reducedMotion = false
  private asked: readonly Axis[] = []
  private frozen = false
  private ends: HomingEnds = {}
  private ways: Record<Axis, Way> = { x: FOLLOW(), y: FOLLOW(), z: FOLLOW() }
  private shown: Record<Axis, number> = { ...REST }
  private reported: Place = { x: null, y: null, z: null }
  private before: { at: number, live: readonly number[] } | null = null
  private toward = 0
  private mover: Axis | null = null
  private readonly found = new Set<Axis>()

  get active (): boolean {
    return this.asked.length > 0
  }

  /** In one word: the axis that is looking for its end, 'unknown' while none was seen to, 'none' once it is over. */
  get now (): Axis | 'none' | 'unknown' {
    // The plate comes last: once it is found, so are the others.
    if (!this.active || this.found.has('z') || this.asked.every(a => this.found.has(a))) return 'none'
    return this.axis ?? 'unknown'
  }

  /** The axes a homing under way was asked for; empty: none is. */
  set (asked: readonly Axis[], ends: HomingEnds, now: number): void {
    this.ends = ends
    if (asked.length === this.asked.length && asked.every((a, i) => a === this.asked[i])) return
    const began = !this.asked.length
    this.asked = [...asked]
    if (asked.length) {
      if (began) {
        this.axis = this.mover = this.before = null
        this.toward = 0
        this.found.clear()
      }
      // Its number is about to stop being a place.
      for (const a of asked) if (a !== this.axis && this.ways[a].is === 'follow') this.ways[a] = { is: 'hold' }
      return
    }
    this.axis = null
    this.release(AXES, now)
  }

  /** Everything stands where it is drawn, whatever is still reported: a stop, or nothing heard any more. */
  freeze (on: boolean): void {
    this.frozen = on
    if (!on || !this.asked.length) return
    this.asked = []
    this.axis = null
    for (const a of AXES) if (this.ways[a].is !== 'follow') this.ways[a] = { is: 'hold' }
  }

  /** A report of where the printer thinks it is, and how fast it moves: which axis goes towards its end? */
  observe (live: readonly number[], velocity: number, at: number): void {
    const was = this.before
    this.before = { at, live: [...live] }
    if (!this.active || !was) return
    const steps = AXES.map((_, i) => live[i] - was.live[i])
    const moved = AXES.filter((_, i) => Math.abs(steps[i]) > 0.05)
    // Two at once is a travel, or numbers being set. A travel off the end the head was looking for: that is found, and from here
    // on both go where the printer says, together.
    if (moved.length > 1 && this.axis && this.axis !== 'z' && moved.includes(this.axis) && possible(Math.hypot(...steps), velocity, at - was.at)) {
      const [i, end] = [AXES.indexOf(this.axis), this.ends[this.axis]]
      if (end && (steps[i] > 0) !== end.up && Math.abs(was.live[i] - end.at) < NEAR_MM) {
        this.found.add(this.axis)
        this.release(moved, at)
      }
    }
    // Only the plate is homed: the head's two axes keep their places, and it is taken over to the touch.
    const travels = moved.filter(b => b !== 'z')
    if (travels.length > 1 && !this.axis && travels.every(b => this.reported[b] !== null) && possible(Math.hypot(...steps), velocity, at - was.at)) this.release(travels, at)
    const a = moved.length === 1 ? moved[0] : null
    const step = a ? steps[AXES.indexOf(a)] : 0
    const end = a ? this.ends[a] : undefined
    if (!a || !end || !this.asked.includes(a) || !possible(Math.abs(step), velocity, at - was.at)) {
      this.toward = 0
      return
    }
    if ((step > 0) !== end.up) {
      this.toward = 0
      // A little way back before the search: from where to where isn't known, but how far is.
      if (this.ways[a].is === 'hold' && !this.found.has(a) && a !== this.axis) this.shown[a] = Math.min(REACH[a][1], Math.max(REACH[a][0], this.shown[a] + step))
      // Off its end again, and the number says so too: it is found, and what is reported is a place.
      if (a === this.axis && Math.abs(step) >= SEEN_MM && Math.abs(live[AXES.indexOf(a)] - end.at) < NEAR_MM) {
        this.found.add(a)
        this.release([a], at)
      }
      return
    }
    if (a !== this.mover) this.toward = 0
    this.mover = a
    this.toward += Math.abs(step)
    if (this.toward >= SEEN_MM) this.seeks(a, at)
  }

  /** This axis is looking for its end from now on. */
  seeks (a: Axis, now: number): void {
    if (this.axis === a && !this.found.has(a)) return
    const done = this.axis !== a ? this.axis : null
    this.found.delete(a)
    this.axis = a
    const end = this.ends[a]
    const from = this.shown[a]
    this.ways[a] = end ? { is: 'seek', from, to: end.at, start: now, ms: Math.min(MOST_MS, Math.max(LEAST_MS, Math.abs(end.at - from) / end.speed * 1000)) } : { is: 'hold' }
    // The one before it is found; and the plate comes down only once the head's two axes are.
    const over: Axis[] = a === 'z' ? ['x', 'y'] : done ? [done] : []
    for (const b of over) this.found.add(b)
    this.release(over, now)
  }

  /** These have a place again, if the printer says so; one that was not found stays where it is drawn. */
  private release (axes: readonly Axis[], now: number): void {
    for (const a of axes) {
      if (this.ways[a].is === 'follow') continue
      const to = this.reported[a]
      this.ways[a] = to === null ? { is: 'hold' } : { is: 'follow', off: this.shown[a] - to, start: now, ms: catchUp(this.shown[a] - to) }
    }
  }

  /**
   * Where to draw each axis: `now`'s place as reported, or where a homing shows it. Null: nobody knows, and nothing says where.
   * `live`: where the printer's motion reports have the head. That an axis is homed comes up to a second later than those (the
   * page gathers it); once it was seen to be found, they are a place already.
   */
  frame (told: Place, now: number, live: readonly number[] | null = null): { place: Place, moving: boolean, guided: boolean } {
    const reported: Place = { ...told }
    AXES.forEach((a, i) => { if (reported[a] === null && this.active && live && this.found.has(a)) reported[a] = live[i] })
    this.reported = reported
    const place: Place = { ...reported }
    let moving = false
    let guided = false
    for (const a of AXES) {
      let way = this.ways[a]
      const said = reported[a]
      // It is found, or the homing was given up: it goes on as soon as the printer has a place for it.
      if (way.is === 'hold' && (!this.active || this.found.has(a)) && !this.frozen && said !== null) {
        this.release([a], now)
        way = this.ways[a]
      }
      if (way.is === 'follow') {
        if (said === null) continue
        const left = this.reducedMotion || !way.ms ? 0 : 1 - evenly((now - way.start) / way.ms)
        if (left > 0) moving = true
        else way.ms = 0
        this.shown[a] = place[a] = said + way.off * left
        continue
      }
      if (way.is === 'seek') {
        const k = this.reducedMotion ? 1 : evenly((now - way.start) / way.ms)
        if (k < 1) moving = true
        this.shown[a] = way.from + (way.to - way.from) * k
      }
      guided = true
      place[a] = this.shown[a]
    }
    return { place, moving, guided }
  }
}
function FOLLOW (): Way {
  return { is: 'follow', off: 0, start: 0, ms: 0 }
}
