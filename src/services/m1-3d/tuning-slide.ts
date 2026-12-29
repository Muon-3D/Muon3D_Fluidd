import type { MachineState } from './look/clips/state'
import type { MotionReport } from './motion'

/**
 * Where the toolhead is while the printer tunes its resonance. It doesn't tremble on the spot: it slides slowly to and fro along
 * the axis that is tuned, and the vibration that is measured, a tenth of a millimetre at most, lies on top of that and can't be
 * seen. This is Klipper's SweepingVibrationsTestGenerator (klippy/extras/resonance_tester.py) as a closed formula: a constant
 * acceleration that changes its sign, first after 0.18 of a period, then after 0.43, from then on after every half. On an M1 that
 * is 400 mm/s² and 1.2 s: 18 mm to each side, whatever the frequency is.
 *
 * Its beat is taken from where the printer reports the head to be, four times a second. Without such reports it runs by the
 * frequencies the printer writes: 2 Hz more every second.
 */
export interface TuningSettings {
  /** Where it is done, printer millimetres (probe_points). */
  place: [number, number];
  /** sweeping_accel, mm/s², and sweeping_period, s; a period of 0: no slide. */
  accel: number;
  period: number;
}
export const M1_TUNING: TuningSettings = { place: [100, 100], accel: 400, period: 1.2 }

/** How far the slide is from the place, mm, so many seconds after it has begun. */
export function slideAt (t: number, { accel, period }: Pick<TuningSettings, 'accel' | 'period'> = M1_TUNING): number {
  if (t <= 0 || !(period > 0)) return 0
  const first = period * Math.SQRT2 / 8
  if (t < first) return accel * t * t / 2
  // From the second change of sign on it is the same every period: down through the middle, and up again.
  const half = period / 2
  const p = (((t - 2 * first - period / 4) % period) + period) % period
  return p < half ? accel / 2 * p * (p - half) : -accel / 2 * (p - half) * (p - period)
}

/** The settings as the printer's own configuration has them (configfile.settings.resonance_tester), the M1's where it says nothing. */
export function tuningSettings (of: Record<string, unknown> | undefined): TuningSettings {
  const points = typeof of?.probe_points === 'string' ? of.probe_points.split(/[\s,]+/).filter(Boolean).map(Number) : (of?.probe_points as unknown[] | undefined)?.flat().map(Number)
  const own = (v: unknown, or: number) => typeof v === 'number' && Number.isFinite(v) ? v : or
  return {
    place: points && points.length >= 2 && points.slice(0, 2).every(Number.isFinite) ? [points[0], points[1]] : M1_TUNING.place,
    accel: own(of?.sweeping_accel, M1_TUNING.accel),
    period: own(of?.sweeping_period, M1_TUNING.period)
  }
}

type Shaking = NonNullable<MachineState['shaking']>
/**
 * The first line comes when the moves are handed on, before the half second the head stands still for and the quarter in which
 * Klipper gathers them: so long until the slide begins, ms.
 */
const BEGINS_MS = 700
/** The reports the beat is taken from: no older than this, ms; and how well the slide has to fit them, mm. */
const RECENT_MS = 2300
const FITS_MM = 4
/** The drawn slide may run this much faster or slower to get into step: it never jumps. */
const CATCH_UP = 0.5
/** Reported as standing, it is waited for so much longer than expected, ms: a printer reports only what changes, so it may say nothing. */
const WAITS_MS = 1200
/** The lines run ahead of the motion by what the printer has gathered: after the last the head still goes on for up to so long, ms. */
const AFTER_MS = 1600
/** The way to the place before it begins, ms. */
const THERE_MS = 450

interface Run { axis: Shaking['axis'], first: number, hz: number, began: number, start: number, from: [number, number], over: number | null }

export class TuningSlide {
  settings: TuningSettings = M1_TUNING
  private run: Run | null = null
  /** Where it was reported lately while it slid. */
  private reports: Array<{ at: number, live: readonly number[] }> = []
  private startTo: number | null = null
  private last = 0
  private misfits = 0
  private stands = false
  /** When it was last reported as standing, with nothing of a movement since; null where that isn't known. */
  private stood: number | null = null

  /** The last frequency has been written: it runs out, or stands where it stopped. */
  get over (): boolean {
    return !!this.run && this.run.over !== null
  }

  /** Whether it goes on by itself. */
  get moving (): boolean {
    return !!this.run && !this.stands
  }

  /** What the printer writes now: a sweep, a new one, or no more. `shown`: where the head is drawn. */
  set (shaking: MachineState['shaking'], shown: readonly number[] | null, now: number): void {
    const run = this.run
    if (!shaking) {
      if (run) run.over ??= now
      return
    }
    // The other axis, or the same from the beginning: a narrow sweep that wasn't trusted is followed by a full one.
    if (run && run.over === null && run.axis === shaking.axis && run.first === shaking.first && shaking.hz >= run.hz) {
      run.hz = shaking.hz
      return
    }
    const from: [number, number] = shown ? [shown[0], shown[1]] : [...this.settings.place]
    this.run = { axis: shaking.axis, first: shaking.first, hz: shaking.hz, began: now, start: now + BEGINS_MS - (shaking.hz - shaking.first) * 500, from, over: null }
    this.reports = []
    this.startTo = null
    this.last = now
    this.misfits = 0
  }

  /** Nothing goes on: a stop, or nobody hears the printer. */
  end (): void {
    this.run = null
  }

  observe (r: MotionReport): void {
    const stood = this.stood
    this.stood = r.velocity === 0 ? r.at : null
    const run = this.run
    if (!run) return
    if (r.velocity === 0) {
      if (run.over !== null && this.reports.length) this.run = null
      // Before the sweep: what was taken for its beat was the way to the place.
      else {
        this.reports = []
        this.startTo = null
      }
      return
    }
    const off = this.settings.place.map((p, i) => Math.abs(r.live[i] - p))
    if (run.axis === 'unknown' && Math.max(...off) > 1) run.axis = off[0] > off[1] ? 'x' : 'y'
    if (off[run.axis === 'x' ? 1 : 0] > 1) {
      // Still on its way to the place, from the other axis's sweep or from elsewhere.
      this.stood = r.at
      return
    }
    this.reports.push({ at: r.at, live: r.live })
    while (r.at - this.reports[0].at > RECENT_MS) this.reports.shift()
    this.fit(run, r.at, this.startTo === null ? stood ?? undefined : undefined)
  }

  /** The beginning at which the slide goes best through what was reported lately. */
  private fit (run: Run, now: number, notBefore = -Infinity): void {
    if (run.axis === 'unknown' || !(this.settings.period > 0)) return
    const i = run.axis === 'x' ? 0 : 1
    const middle = this.settings.place[i]
    const reach = this.settings.period * 500
    const about = this.startTo ?? run.start
    let [best, error] = [about, Infinity]
    for (let start = Math.max(notBefore, about - reach); start < about + reach; start += 10) {
      if (start > now) break
      const e = this.reports.reduce((sum, q) => sum + (slideAt((q.at - start) / 1000, this.settings) - (q.live[i] - middle)) ** 2, 0) / this.reports.length
      if (e < error - 1e-6) [best, error] = [start, e]
    }
    if (Math.sqrt(error) <= FITS_MM) {
      this.startTo = best
      this.misfits = 0
    } else if (++this.misfits >= 4) {
      // It does something else there: then the reports are drawn as they come.
      this.run = null
    }
  }

  /** Where to draw the head at `now`, or null while nothing is tuned and the reports alone count. */
  step (now: number, still = false): [number, number] | null {
    const run = this.run
    if (!run) return null
    this.stands = still
    // Somebody has asked for less motion: at the place, and that is that.
    if (still) return [...this.settings.place]
    const dt = Math.max(0, now - this.last)
    this.last = now
    if (this.startTo !== null) {
      const by = this.startTo - run.start
      // Before it is seen to slide it can begin whenever the printer does.
      run.start += now < run.start ? by : Math.max(-dt * CATCH_UP, Math.min(dt * CATCH_UP, by))
    }
    // It stands: the slide begins when the printer's does.
    if (this.stood !== null && this.startTo === null && run.over === null && now - run.began < BEGINS_MS + WAITS_MS) run.start = Math.max(run.start, now)
    const heard = this.reports.length > 0 && now - this.reports[this.reports.length - 1].at < 1000
    let t = (now - run.start) / 1000
    if (run.over !== null) {
      // The last frequency is reached so long after the first; there it brakes, and stands where it is.
      const whole = (run.hz - run.first) / 2
      if (!heard) {
        this.stands = t >= whole
        t = Math.min(t, whole)
      } else if (now - run.over > AFTER_MS) {
        this.run = null
        return null
      }
    }
    const { place } = this.settings
    const come = Math.min(1, (now - run.began) / THERE_MS)
    const k = come * come * (3 - 2 * come)
    const at: [number, number] = [run.from[0] + (place[0] - run.from[0]) * k, run.from[1] + (place[1] - run.from[1]) * k]
    if (run.axis !== 'unknown') at[run.axis === 'x' ? 0 : 1] += slideAt(t, this.settings)
    return at
  }
}
