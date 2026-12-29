import type { ModelPose } from './pose'
import type { HeadOrder } from '@/services/control/head-orders'
import { OrderedMove } from './ordered-move'
import { TuningSlide } from './tuning-slide'
import { MotionPredictor, drawnAt, pointAt, type MotionPath, type MotionReport, type Vec3 } from './motion'
import { ClipPlayer } from './look/clips/play'
import { CLIPS } from './look/clips'
import { changeOf } from './look/clips/colour'
import type { Axis, MachineState } from './look/clips/state'
import { HomingGlide, type HomingEnds } from './homing-glide'
import { onStrip, stripSize } from './start-strip'
import { Reel } from './reel'

/**
 * The live M1 kept in step with one printer: where its head and bed are
 * between reports (motion.ts), how much of the print is on the plate, and
 * the lines the printer laid that no file drew (a purge, a macro's
 * extrusion, a print whose file Fluidd hasn't read). It belongs to the
 * printer, not to a view, so leaving the page and coming back keeps them.
 * The viewer asks it, every frame it draws, what to show.
 */

/** Further than this from where the head was drawn, a report is a jump, not a correction. */
const SNAP_MM = 25
/** A correction fades over about this long, so the head never jumps by a millimetre or two. */
const SMOOTH_MS = 90
/** Reports older than this, and the printer's own position elsewhere, and the reports have stopped. */
const STALE_MS = 3000
/** The most lines kept on the plate; past it the oldest half go. */
export const MAX_TRACE = 20000
/** Points closer than this are one point. */
const TRACE_STEP_MM = 0.2

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const length = (a: Vec3) => Math.hypot(a[0], a[1], a[2])

/**
 * Filament the printer laid that no file drew, as line segments in the
 * printer's millimetres: six numbers a segment. It grows from the reports,
 * so it is as fine as they are (four a second), which is plenty for a
 * purge line.
 */
export class PlateTrace {
  readonly positions = new Float32Array(MAX_TRACE * 6)
  /** Width and height in mm per segment. Zero keeps the renderer’s normal layer estimate. */
  readonly sizes = new Float32Array(MAX_TRACE * 2)
  tipSize: [number, number] = [0, 0]
  count = 0
  /** Bumped when lines already drawn change (cleared, or the oldest dropped), so a view loads them all again. */
  version = 0
  private last: Vec3 | null = null
  /** Filament laid and way gone with it, mm³ and mm: the thickness of these lines. A purge line is several times as thick as a print's. */
  private laid = 0
  private way = 0

  /** How much there is of them, mm² across; 0: not told. */
  get area (): number {
    return this.way > 0 ? this.laid / this.way : 0
  }

  /** Where the line being laid ends, or null between lines. */
  get tip (): Vec3 | null {
    return this.last
  }

  /** Lays filament from the last point to `p`: so many mm² of it across, if that is told. */
  add (p: Vec3, area = 0, width = 0, height = 0) {
    this.tipSize = [width, height]
    const last = this.last
    if (!last) {
      this.last = [...p]
      return
    }
    if (length(sub(p, last)) < TRACE_STEP_MM) return
    if (this.count >= MAX_TRACE) {
      const keep = MAX_TRACE >> 1
      this.positions.copyWithin(0, (this.count - keep) * 6, this.count * 6)
      this.sizes.copyWithin(0, (this.count - keep) * 2, this.count * 2)
      this.count = keep
      this.version++
    }
    this.positions.set([last[0], last[1], last[2], p[0], p[1], p[2]], this.count * 6)
    this.sizes.set(this.tipSize, this.count * 2)
    this.count++
    this.last = [...p]
    if (area > 0) {
      const far = length(sub(p, last))
      this.laid += area * far
      this.way += far
    }
  }

  /** The head stopped laying filament: the next point starts a new line. */
  lift () {
    this.last = null
  }

  clear () {
    this.count = this.laid = this.way = 0
    this.last = null
    this.version++
  }
}

/** Nothing laid for so long: the purge line is done, ms. */
const PURGING_MS = 900
/** What there is of a filament of 1.75 mm across, mm². */
const FILAMENT_MM2 = Math.PI * (1.75 / 2) ** 2

/** What to draw this frame. */
export interface SyncFrame {
  /** Where the head and the bed are, with the printer's homed axes. */
  pose: ModelPose;
  /** Where to draw them: the same, but while the printer homes (homing-glide.ts) and has no place for them. `guided`: then. */
  drawn: ModelPose;
  guided: boolean;
  /** How many of the print's segments are on the plate. */
  printDone: number;
  /** The line being laid right now, from where it began to the nozzle, or null. */
  nib: [Vec3, Vec3] | null;
  /** That line is in no file. */
  nibLoose: boolean;
  nibSize?: [number, number];
  /** It is known to the moment where the head is: nothing may lag behind that. */
  exact: boolean;
  /** Still moving: draw again soon. */
  moving: boolean;
  /** The part was taken off the plate; stop drawing it until the next print. */
  partGone: boolean;
  /** Which lines of the print were laid in which colour. */
  inks: readonly Ink[];
  /** How far the spool has turned while printing, radians; and whether it is printing, so that it may turn. */
  reel: number;
  reeling: boolean;
}

/** From this line of the file on, the print was laid in this colour (0xRRGGBB). */
export interface Ink { from: number, colour: number }
/** A head followed longer ago than this says nothing about how far the print is now. */
const FOLLOWED_MS = 2000

export class LiveSync {
  /** The toolhead's slide while the resonance is tuned. */
  readonly tuning = new TuningSlide()
  /** A move ordered on this page, until the printer has done it. */
  private ordered: OrderedMove | null = null
  readonly predictor = new MotionPredictor()
  readonly trace = new PlateTrace()
  /** What the printer reports besides its axes, shown moving (look/clips). */
  readonly clips = new ClipPlayer(CLIPS)
  /** The head and the plate on their way through a homing. */
  readonly homing = new HomingGlide()
  private readonly reel = new Reel()
  private used: number | null = null
  /** The last that was heard, what its record's last change is shown as, and whether the filament has been out since then. */
  private recorded: MachineState | null = null
  private change: MachineState['change'] = undefined
  private outSince = false
  /** The machine as it was told last, and when a purge was last seen. */
  private said: MachineState | null = null
  private purgeAt = -Infinity
  private corner = false
  private feeding = false
  partGone = false
  private plate: MachineState['plate'] = 'unknown'
  private path: MotionPath | null = null
  private pose: ModelPose = { x: null, y: null, z: null, led: false, progress: 0 }
  /** The segments the file says are done (read ahead of the nozzle); used only until the head is found on the file. */
  private fileDone = 0
  /** The segments done as far as the head has got along the file; it never goes back within a print. */
  private placeDone: number | null = null
  private placedAt = -Infinity
  /**
   * The colours of the print as far as they were seen to change; empty: all of it in the present colour. Where a change
   * happened that nobody saw (the page opened later, the connection lost) is never guessed.
   */
  private inks: Ink[] = []
  private ink: number | null = null
  private inkUnseen = false
  private shown: Vec3 | null = null
  private sliding = false
  private offset: Vec3 = [0, 0, 0]
  private offsetAt = 0

  /** Where the printer says it is (toolhead.position), which axes are homed, the light. */
  setPose (pose: ModelPose) {
    // Sent somewhere after a tuning that no report has ended: the commanded place counts again.
    if (this.tuning.over && (pose.x !== this.pose.x || pose.y !== this.pose.y)) this.tuning.end()
    this.pose = pose
  }

  /** The file being printed, as a path to follow, or null. */
  setPath (path: MotionPath | null) {
    if (path === this.path) return
    this.path = path
    this.placeDone = null
    this.predictor.setPath(path)
  }

  /** The segments done by the file's read position, for when the head can't be followed along it. */
  /** Returns whether the count moved, so a caller can skip a redraw of the same picture. */
  setFileDone (segments: number): boolean {
    if (segments === this.fileDone) return false
    this.fileDone = segments
    return true
  }

  /** What the printer says of itself besides its axes, for the clips. The first is simply there; from then on what changes moves. */
  setMachine (machine: MachineState, now: number): void {
    // The plate taken off and put back: whatever hung there is taken for gone. Not in the middle of a print, which goes on.
    // There is none on a folded spine, whatever its sensor reads: that is wired through the spine.
    const plate = machine.spine === 'folded' ? 'off' : machine.plate
    if (this.plate === 'off' && plate === 'on' && machine.part !== 'growing') this.partGone = true
    if (plate === 'on' || plate === 'off') this.plate = plate
    this.setInk(machine, now)
    this.said = { ...machine, laid: !this.partGone && (this.fileDone > 0 || this.trace.count > 0), change: this.changed(machine) }
    this.clips.set({ ...this.said, extruding: this.feeding, purgeCorner: this.corner, purging: this.purging(now) }, now)
    // Stopped, or nobody hears it: nothing goes on that was only ordered.
    if (this.clips.halted || !machine.heard) {
      this.ordered = null
      this.tuning.end()
    } else this.tuning.set(machine.shaking, this.shown, now)
    // The same end of a stop for the axes: the printer's own word.
    this.homing.freeze(this.clips.halted || !machine.heard)
  }

  /** At the start of a known job, either off the file or along its desktop start strip. */
  private purging (now: number): boolean {
    const doing = this.said?.activity
    return (doing === 'printing' || doing === 'preparing') && !!this.path && (this.placeDone === null || this.corner) && now - this.purgeAt < PURGING_MS
  }

  /** That begins and ends with what is laid, not with a report of the machine's state. */
  private tellFlow (now: number): void {
    const purging = this.purging(now)
    const last = this.clips.last
    if (this.said && (purging !== !!last?.purging || this.feeding !== !!last?.extruding || this.corner !== !!last?.purgeCorner)) {
      this.clips.set({ ...this.said, extruding: this.feeding, purgeCorner: this.corner, purging }, now)
    }
  }

  /** What is to be shown when the record of the loaded filament changes. The sensor may have told its part before that. */
  private changed (machine: MachineState): MachineState['change'] {
    // Another printer, or the first word of this one: nothing before it counts.
    if (!this.clips.last) this.recorded = null
    if (!machine.heard) return this.change
    const was = this.recorded
    if (!was) this.outSince = false
    else if (machine.colour !== was.colour || machine.material !== was.material) {
      this.change = changeOf(was, machine, this.outSince)
      this.outSince = false
    }
    if (machine.filament === 'empty') this.outSince = true
    this.recorded = machine
    return this.change
  }

  /** The axes a homing under way was asked for, empty when none is, and where they find their ends. */
  setHoming (asked: readonly Axis[], ends: HomingEnds, now: number): void {
    this.homing.set(asked, ends, now)
  }

  /** The filament used in this print so far, mm, as the printer counts it; null when it doesn't. */
  setUsed (mm: number | null): void {
    this.used = mm
  }

  /** Nobody is watching from here on: a change of colour found later has no known place in the print. */
  unseen (): void {
    this.inkUnseen = true
  }

  /** What is laid keeps its colour: a change holds from the line the print has got to. */
  private setInk ({ colour, heard, activity }: MachineState, now: number): void {
    if (!heard || activity === 'offline') return this.unseen()
    const done = this.placeDone !== null && now - this.placedAt < FOLLOWED_MS ? this.placeDone : this.fileDone
    if (colour !== 'unknown') {
      if (colour !== this.ink) {
        if (this.ink === null || this.inkUnseen || done <= 0) {
          this.inks = []
        } else {
          const inks = this.inks.length ? this.inks.filter(i => i.from < done) : [{ from: 0, colour: this.ink }]
          if (inks[inks.length - 1]?.colour !== colour) inks.push({ from: inks.length ? done : 0, colour })
          this.inks = inks
        }
        this.ink = colour
      }
      this.inkUnseen = false
    }
    // Also held once the record goes: taking the filament out doesn't repaint the print.
    if (!this.inks.length && done > 0 && this.ink !== null && !this.inkUnseen) this.inks = [{ from: 0, colour: this.ink }]
  }

  /** The page has sent the head somewhere (head-orders.ts); while a live drag goes on, again and again. */
  order (order: HeadOrder, now: number): void {
    const running = this.ordered && !this.ordered.over ? this.ordered : null
    if (order === 'halt') {
      running?.halt(now)
      return
    }
    const told = this.clips.last
    if (!order.length || !this.homed() || this.clips.halted || (told && !told.heard)) return
    if (running) return running.turn(order, now)
    const from = this.shown ?? this.predictor.last?.live
    if (from) this.ordered = new OrderedMove(from, order, now)
  }

  /** A new print puts a part back on the plate. */
  newPrint (): void {
    this.partGone = false
    this.purgeAt = -Infinity
    this.placeDone = null
    this.corner = this.feeding = false
    this.inks = []
  }

  private homed (): boolean {
    return this.pose.x !== null && this.pose.y !== null && this.pose.z !== null
  }

  /** A report from the printer: correct the head, and lay filament where no file draws it. */
  observe (report: MotionReport) {
    if (this.clips.halted) return
    this.homing.observe(report.live, report.velocity, report.at)
    const before = this.shown
    this.predictor.observe(report)
    this.ordered?.observe(report)
    this.tuning.observe(report)
    const now = this.predictor.at(report.at)
    if (before && now && !this.ordered) {
      const off = sub(before, now.position)
      this.offset = length(off) < SNAP_MM ? off : [0, 0, 0]
      this.offsetAt = report.at
    }
    // Before a print whose file is known has begun, only what is laid on the glass stays: filament pushed out higher up hangs in the air and is wiped off.
    const [x, y, z] = report.live
    const starting = !!this.path && this.placeDone === null
    // Only the M1 start strip gets the extra mesh allowance. The glass, not the corrected Z, is its reference.
    const corner = this.placeDone === null && onStrip(x, y, z)
    if (now?.place && now.place.i <= (this.path?.purgeEnd ?? -1) && report.extruderVelocity > 0.05 && onStrip(x, y, z)) {
      this.corner = true
      this.purgeAt = report.at
    }
    const onGlass = z < 1 || corner
    if (this.homed() && report.extruderVelocity > 0.05 && !now?.place && (!starting || onGlass)) {
      const area = report.velocity > 1 ? FILAMENT_MM2 * report.extruderVelocity / report.velocity : 0
      const height = corner ? 0.9 : starting ? Math.min(0.6, Math.max(0.06, z)) : 0
      // The test lanes have a nominal 1 mm footprint even at the lower of their two flow rates.
      const width = height ? Math.min(2.4, Math.max(corner ? 1 : 0.44, area / height)) : 0
      this.trace.add(corner ? [x, y, height] : report.live, area, width, height)
      if (onGlass) {
        this.purgeAt = report.at
        this.corner = corner
      }
    } else this.trace.lift()
    this.tellFlow(report.at)
  }

  /** Whether the last report agrees with where the printer says it is, on the axes it knows. */
  private agrees (live: Vec3): boolean {
    const p = this.pose
    return [p.x, p.y, p.z].every((v, i) => v === null || Math.abs(v - live[i]) < 0.5)
  }

  frame (now: number): SyncFrame {
    const last = this.predictor.last
    const held = this.clips.halted
    const predicted = last && !held && (now - last.at < STALE_MS || this.agrees(last.live)) ? this.predictor.at(now) : null
    let position: Vec3 | null = null
    let settling = false
    const slid = this.tuning.step(now, this.clips.reducedMotion)
    const ordered = this.ordered?.step(now) ?? null
    if ((this.ordered && !ordered) || (this.sliding && !slid)) {
      // From where it is drawn to where the printer says, softly.
      this.ordered = null
      if (predicted && this.shown) {
        this.offset = sub(this.shown, predicted.position)
        this.offsetAt = now
      }
    }
    this.sliding = !!slid
    if (slid) {
      position = [...slid, this.pose.z ?? last?.live[2] ?? 0]
    } else if (ordered) {
      position = ordered
    } else if (predicted) {
      const k = Math.exp(-Math.max(0, now - this.offsetAt) / SMOOTH_MS)
      position = [
        predicted.position[0] + this.offset[0] * k,
        predicted.position[1] + this.offset[1] * k,
        predicted.position[2] + this.offset[2] * k
      ]
      settling = length(this.offset) * k > 0.02
    }
    if (held) position = last && last.extruderVelocity > 0 ? this.shown : last?.live ?? null
    this.shown = position
    const pose = this.pose
    const shown: ModelPose = {
      ...pose,
      x: pose.x === null ? null : position ? position[0] : pose.x,
      y: pose.y === null ? null : position ? position[1] : pose.y,
      z: pose.z === null ? null : position ? position[2] : pose.z
    }

    this.homing.reducedMotion = this.clips.reducedMotion
    const homing = this.homing.frame(shown, now, position)

    let nib: [Vec3, Vec3] | null = null
    let nibLoose = false
    let nibSize: SyncFrame['nibSize']
    let printDone = this.fileDone
    if (this.path) {
      const place = predicted?.place
      if (place) {
        const drawn = drawnAt(this.path, place)
        if (this.placeDone === null || drawn.segments >= this.placeDone) {
          this.placeDone = drawn.segments
          this.placedAt = now
          if (drawn.partial > 0) {
            if (place.i <= (this.path.purgeEnd ?? -1)) nibSize = stripSize(this.path.y[place.i])
            const z = this.path.z[place.i]
            const from = pointAt(this.path, { i: place.i, f: 0 })
            const to = pointAt(this.path, place)
            nib = [[from[0], from[1], z], [to[0], to[1], z]]
          }
        }
      }
      if (this.placeDone !== null) printDone = this.placeDone
    }
    const told = this.clips.last
    const active = !held && !!told?.heard && !told.runOut && (told.activity === 'printing' || told.activity === 'preparing')
    const recent = last && now - last.at < 600 ? last : null
    const pushing = !!recent && recent.extruderVelocity > 0.05
    // A travel or retraction cancels any turn in progress. Without reports, only the counter can start a turn.
    const allowed = active && (recent ? pushing : this.used !== null)
    const reel = this.reel.turn(allowed, this.used, this.clips.reducedMotion, now)
    this.feeding = active && (pushing || reel.moving)
    this.tellFlow(now)
    const tip = this.trace.tip
    if (!nib && tip && predicted && !predicted.place && predicted.extruding && position) {
      nib = [tip, this.corner ? [position[0], position[1], tip[2]] : position]
      nibLoose = true
      nibSize = this.trace.tipSize
    }

    return {
      pose: shown,
      drawn: { ...shown, ...homing.place },
      guided: homing.guided,
      printDone,
      nib,
      nibLoose,
      nibSize,
      exact: this.sliding,
      moving: !held && (!!ordered || this.tuning.moving || !!predicted?.moving || settling || homing.moving || reel.moving),
      partGone: this.partGone,
      inks: this.inks,
      reel: reel.angle,
      reeling: reel.moving
    }
  }
}

const syncs = new Map<string, LiveSync>()

/** The printer's sync, made the first time it's asked for. */
export function liveSyncFor (printer: string): LiveSync {
  let sync = syncs.get(printer)
  if (!sync) {
    sync = new LiveSync()
    syncs.set(printer, sync)
  }
  return sync
}
