import type { DrawnState, M1Viewer } from '../m1-viewer'
import type { LiveSync } from '../live-sync'
import type { ModelPose } from '../pose'
import type { ScreenState, LedStrip, PlateTap } from '../live-state'
import { light, plainLook, TEAL, type Look, type Part, type Ring, type Watch } from './clips/look'
import type { Playing } from './clips/play'
import { middleHeight, tapColour, tapKey } from '../live-state'
import { PlacementSmoother } from '../smooth-placement'
import { placeAccurate, plateTopAt } from '../klipper-map'
import { placementToNozzle } from '../drag-map'
import { NO_COLOUR, type Toolpath } from '../toolpath'
import { KNOB_PRESS_MM, KNOB_PRESS_MS, knobGoal, knobPressDepth } from '../knob'
import { createFrameLoop } from '../frame-loop'
import { createRenderGate } from '../render-gate'
import { liveRenderOptions, modelSettings } from '../device-settings'
import { modelDetail, modelGlass } from '../render-options'
import { LEAN_LIMIT, NO_LEAN, PART_IDS, leanToward, type Lean, type LightMode, type PartId } from '../parts'
import { HOLD_MS, stopUnderWay } from '../slow-graphics'
import { stopState } from '@/services/control/emergency-stop'
import { corners, HOSE_CARRIED, LYING } from './framing'
import { camera, fit, project, sight, type Camera, type Shot } from './camera'
import { FALL_MS } from './fall'
import { along, ASIDE, at, dot, GLASS, hosePath, KNOB, NOZZLE, SCREEN, SEAT, SPOOL, sub, type V3 } from './rig'
import { WALL_HOLE } from './shapes'
import type { Frame } from './engine'
import { serve, type Answer, type Ask } from './serve'
import { breath, edgeLight, nozzleGlow, plateWarmth, warming } from './warmth'
import { cutChoice, keyChoice, softChoice, workerDraws } from './choice'
import { restAfter } from './pace'
import { THIN_CHIP, THIN_SOFT, type Thin } from './thin'

/**
 * The live M1 in its studio, by night or by day, in step with one printer. What is drawn is worked out here, a few numbers a
 * frame; the drawing itself happens in a worker (serve.ts), so the page answers a press whatever the picture costs.
 *
 * It shows only what the printer reports: the head and the plate where it says they are, the nozzle's glow by its
 * temperature, the print as far as the file has got. What isn't known stays where it was, dark.
 */
/** Seen from the left of the front, from above; lower while a print hangs from the glass, so that it can be seen. */
const HOME = { yaw: -0.50, pitch: 0.43 }
const HOME_PRINT = { yaw: -0.60, pitch: 0.215 }
const PITCH = [-0.045, 0.86]
const DIST = 1100
const FRAME_MS = 1000 / 30
/** Only breathing: slow enough for fewer frames. */
const CALM_MS = 1000 / 20
/** A computer without a graphics chip: this many a second at most. */
const SOFT_MS = 1000 / 16
/** Such a computer, while a print's lines arrive: a picture this often, and this long at most. */
const HELD_GAP_MS = 500
const HELD_MS = 15_000
const ENTER_MS = 1300
const PULSE_MS = 900
/** A lost graphics context gets this long to come back. */
const GIVE_UP_MS = 4000
/** Asked for something and heard nothing for so many seconds: what is drawn is no longer now; and after so many, nobody will answer. */
const STALLED_S = 3
const SILENT_S = 12
/** Until it is ready nothing old is shown, and a slow computer builds for long: this many seconds without a word. */
const STARTING_S = 45
const SCREEN_FILL = 0.62

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const ease = (t: number) => 1 - (1 - t) ** 3
/** 0 to 1, softly at both ends. */
const smoothly = (t: number) => {
  const k = Math.min(1, Math.max(0, t))
  return k * k * (3 - 2 * k)
}
/** A share of the way that depends on time, not on how many frames there were. */
const share = (dt: number, tau: number) => 1 - Math.exp(-dt / tau)
/** The knob's ridges repeat after this angle, and the model has only the side that shows: it never turns by more. */
const RIDGE = 10.43 * Math.PI / 180
const ridge = (a: number) => a - Math.round(a / RIDGE) * RIDGE
const linear = (hex: number): V3 => [16, 8, 0].map(s => (((hex >> s) & 255) / 255) ** 2.2) as V3

/** The strips' white pixel as a colour, and the light with no pixels reported: a warm white. */
const WHITE: V3 = [1, 0.86, 0.68]
const LAMP: V3 = [0.6, 0.45, 0.3]
/** What lights up when a person points at a part. */
const POINTED: Record<PartId, Part[]> = { plate: ['glass'], toolhead: ['head', 'connector'], filament: ['spool', 'hose'], screen: ['screen', 'knob'] }

let entered = false

export function createLookViewer (canvas: HTMLCanvasElement, model: Promise<ArrayBuffer>): M1Viewer {
  performance.mark('m1:create')
  // ---- who draws
  let send: (a: Ask, give?: Transferable[]) => void
  let worker: Worker | null = null
  let lost = false
  let ready = false
  let handed = false
  let soft = false
  let disposed = false
  const early: Array<[Ask, Transferable[]]> = []
  const tell = (a: Ask, give: Transferable[] = []) => {
    if (send) send(a, give)
    else early.push([a, give])
  }
  const begin = async () => {
    const buffer = await model
    const look = { low: modelDetail(modelSettings.detail) === 'low', glass: modelGlass(modelSettings.glass) }
    if (disposed) return
    if (workerDraws()) {
      const { default: LookWorker } = await import('./look.worker.ts?worker')
      if (disposed) return
      worker = new LookWorker()
      worker.onmessage = (e: MessageEvent<Answer>) => hear(e.data)
      worker.onerror = e => hear({ t: 'failed', why: e.message })
      send = (a, give = []) => worker!.postMessage(a, give)
      const off = canvas.transferControlToOffscreen()
      const copy = buffer.slice(0)
      send({ t: 'start', canvas: off, model: copy, soft: softChoice(), ...look }, [off, copy])
    } else {
      const take = serve(hear)
      send = a => take(a)
      send({ t: 'start', canvas, model: buffer, soft: softChoice(), ...look })
    }
    for (const [a, give] of early.splice(0)) send(a, give)
  }

  // ---- what is shown
  let sync: LiveSync | null = null
  const smoother = new PlacementSmoother()
  let screen: ScreenState | null = null
  let leds: { left: V3[], right: V3[] } | null = null
  let day = false
  let shift = 0
  let ink = linear(NO_COLOUR)
  let colourShown = NO_COLOUR
  let printCount = 0
  /** The print as it was handed over, until it is known who draws; and who takes the lines out of it that nobody can see. */
  let printPath: Toolpath | null = null
  let printWhole: Float32Array | null = null
  let thinner: Worker | null = null
  /**
   * A print's lines are being read for this page, or sorted out. Without a graphics chip the drawing takes every core,
   * and whatever the page has to wait for then, a press on the emergency stop waits for too. So it is held: the first picture
   * comes after the lines, one that is shown moves twice a second, and no shader is built. Never for longer than HELD_MS.
   */
  const [cut, key] = [cutChoice(), keyChoice()]
  let arriving = false
  let thinning = false
  let holding = false
  let heldTimer = 0
  function hold () {
    const on = arriving || thinning
    if (on === holding) return
    if (!on) return letGo()
    holding = true
    heldTimer = window.setTimeout(letGo, HELD_MS)
    tell({ t: 'hold', on })
  }
  function letGo () {
    holding = false
    clearTimeout(heldTimer)
    tell({ t: 'hold', on: false })
    invalidate()
  }
  let printNo = 0
  let traceVersion = -1
  let traceCount = -1
  let taps: PlateTap[] = []
  const tapSeen = new Map<string, number>()
  /** The strips as they were lit when the printer was heard last. */
  let ledsHeard: { left: V3[], right: V3[] } | null = null
  /** The nozzle's glow and the plate's warmth as drawn: they follow the temperatures, which come a few times a second. */
  let heat = 0
  let warmth = 0
  let fresh = 0
  let glassSeen = 1
  /** How far the spine is folded, as drawn. */
  let foldSeen = 0
  /** The hose is on its way between the machine and its place beside it. */
  let carried = 0
  let hoseOff = 0
  /** How much room the spine needs above itself while it is lifted out of its seat. */
  let lifted = 0
  /** How high the plate is drawn, and how much room it needs above that while it is put on or taken off. */
  let plateDrawn = 0
  let raised = 0
  /** How far the plate, and the hose, are on their way to where they lie. */
  let plateLies = 0
  /** When the print last let go of the plate, by the page's clock. */
  let pull: number | null = null
  let hoseLies = 0
  let printed: { done: number, nib: Frame['nib'] } = { done: 0, nib: null }
  let clips: Record<string, Playing> = {}
  let headSeen = 1
  let hoseLine: V3[] = []
  let hoseFor = ''

  // ---- the camera
  let width = 0
  let height = 0
  let printing = false
  let touched = false
  const home = () => printing ? HOME_PRINT : HOME
  const view = { yaw: HOME.yaw, pitch: HOME.pitch, toYaw: HOME.yaw, toPitch: HOME.pitch }
  let free = { yaw: HOME.yaw, pitch: HOME.pitch }
  let mode: 'free' | 'top' | 'screen' = 'free'
  /** 0 the whole machine, 1 close to its screen. */
  let zoom = 0
  let lean: Lean = { ...NO_LEAN }
  let leanTo: Lean = { ...NO_LEAN }
  let focus: { part: PartId, mode: LightMode, lean: boolean } | null = null
  const lit: Record<PartId, number> = { plate: 0, toolhead: 0, filament: 0, screen: 0 }
  let orbit = true
  let drag: { x: number, y: number } | null = null
  /** The last view a clip asked for, and how far the camera has gone to it: followed smoothly, so that nothing jumps. */
  let wished: Watch | null = null
  let heed = 0
  let cam: Camera | null = null
  let shot: Shot | null = null
  let plateAt = plateTopAt(0.42)
  let nozzleAt: V3 = [NOZZLE.x, NOZZLE.y, NOZZLE.z]
  let nozzleKnown = false
  let enter = 1
  let enterAt = 0

  // ---- the knob, only ever turned and pushed by the page
  /** How far the page has turned it, and is on its way to; drawn, it never turns by more than half a ridge. */
  let knob = 0
  let knobTo = 0
  let push = 0
  /** How far into its press the knob is, ms. */
  let pressed = Infinity
  let presses = 0
  let deepest = 0

  let before = 0
  let asked = 0
  let awaiting = false
  let again = false
  /** Seconds without a word from whoever draws, while something was asked of it. */
  let silent = 0
  let silentTimer = 0
  let stalled = false
  let shown = false
  let last: DrawnState | null = null
  let sharp = 1
  let slow = 0
  let calmTimer = 0
  let holdTimer = 0
  let goneTimer = 0
  const animate = () => liveRenderOptions(width || 800).animate

  /** Looks where a clip has asked to while something moves (`wished`), as far as `k`. */
  function aim (): Shot {
    const e = 1 - ease(enter)
    const [watch, k] = [wished, wished ? heed : 0]
    const towards = (from: number, to: number | undefined) => to === undefined ? from : from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * k
    const yaw = towards(view.yaw + lean.theta - 0.20 * e, watch?.yaw)
    const pitch = clamp(towards(view.pitch - lean.phi + 0.06 * e, watch?.pitch), mode === 'free' ? PITCH[0] : -1, Math.PI / 2 - 0.0015)
    const look = { at: [0, -30, 0] as V3, yaw, pitch, dist: DIST }
    const level = clamp(plateDrawn, -76, 74)
    const spool = mode !== 'top'
    /** What has to be seen, eased between what stands and what lies beside the machine. */
    const seen = (folded: boolean, more: V3[] = []): Shot => {
      const one = (laid: boolean, unplugged: boolean) => fit([...corners({ plate: level, spool, laid, unplugged, folded }), ...more], look, width, height, folded && !laid && !unplugged ? 0.84 : 0.93)
      const between = (a: Shot, k: number, b: () => Shot): Shot => {
        if (k <= 0) return a
        const to = b()
        return { ...a, scale: a.scale + (to.scale - a.scale) * k, x: a.x + (to.x - a.x) * k, y: a.y + (to.y - a.y) * k }
      }
      const away = (unplugged: boolean) => between(one(folded, unplugged), folded ? 0 : plateLies, () => one(true, unplugged))
      return between(away(false), hoseLies, () => away(true))
    }
    const all = seen(false)
    const blend = (to: Shot, by: number) => { for (const key of ['scale', 'x', 'y'] as const) all[key] += (to[key] - all[key]) * by }
    // Held at an angle to be hooked in or out, the plate reaches this far above its place.
    if (raised > 0) blend(seen(false, [[-GLASS.x, level + 146, 14], [GLASS.x, level + 146, 14]]), raised)
    if (lifted > 0) blend(seen(false, [[-34, 108 + SEAT.lift, -140], [34, 108 + SEAT.lift, -104]]), lifted)
    if (carried > 0) blend(seen(false, HOSE_CARRIED), carried)
    if (foldSeen > 0) blend(seen(true), foldSeen)
    if (k > 0 && watch?.keep) {
      blend(seen(false, watch.keep), k)
    }
    if (k > 0 && watch?.at) {
      all.scale *= 1 + ((watch.closer ?? 1) - 1) * k
      const q = project(camera(all, width, height), watch.at)
      all.x += (width / 2 - q.x) * 0.7 * k
      all.y += (height / 2 - q.y) * 0.7 * k
    }
    // On a phone the machine stands a little higher, clear of what is said at the foot of the stage.
    let { scale, x, y } = all
    scale *= 1 + LEAN_LIMIT.closer * lean.closer
    if (focus?.lean && lean.closer > 0) {
      const p = partPoint(focus.part)
      const q = project(camera({ ...all, scale, x, y }, width, height), p)
      x += (width / 2 - q.x) * 0.10 * lean.closer
      y += (height / 2 - q.y) * 0.10 * lean.closer
    }
    x -= shift * width
    if (zoom > 1e-4) {
      const z = zoom
      const near = (SCREEN_FILL * Math.min(width, height)) / (2 * SCREEN.r)
      const c: V3 = [SCREEN.x, SCREEN.y, SCREEN.z]
      const q = project(camera({ ...all, scale, x, y }, width, height), c)
      const to = [width / 2 - shift * width, height / 2]
      return { ...look, at: c, scale: scale * (near / scale) ** z, x: q.x + (to[0] - q.x) * z, y: q.y + (to[1] - q.y) * z }
    }
    return { ...all, scale, x, y }
  }

  function partPoint (part: PartId): V3 {
    switch (part) {
      case 'plate': return plateLies > 0.5 ? at(LYING, [0, 0, 0]) : [0, plateAt, 0]
      case 'toolhead': return [nozzleAt[0] + 17, -80, nozzleAt[2] + 30]
      case 'filament': return [SPOOL.x, SPOOL.y + 40, SPOOL.z]
      default: return [SCREEN.x, SCREEN.y, SCREEN.z]
    }
  }

  /** Where the head and the plate are drawn: they glide to where the printer says, and stay while it doesn't know. True while they do. */
  function place (pose: ModelPose, guided: boolean, now: number): boolean {
    const known = { headX: pose.x !== null, headZ: pose.y !== null, z: pose.z !== null }
    const placed = smoother.step(placeAccurate(pose), known, now)
    // On its way through a homing it is drawn somewhere, but nobody has said where it is.
    const state = !guided && known.headX && known.headZ && known.z ? 'known' : 'unknown'
    if (canvas.dataset.place !== state) canvas.dataset.place = state
    const w = placementToNozzle(placed)
    nozzleAt = [w.x, w.y, w.z]
    nozzleKnown = !guided && known.headX && known.headZ
    plateAt = plateTopAt(placed.z)
    return smoother.moving
  }

  /** The lines the printer laid that no file drew, when there are new ones. */
  function sendLoose () {
    const { trace } = sync!
    if (trace.version === traceVersion && trace.count === traceCount) return
    traceVersion = trace.version
    traceCount = trace.count
    const copy = trace.positions.slice(0, trace.count * 6)
    tell({ t: 'loose', positions: copy }, [copy.buffer])
  }

  /** Marks where the printer touched the plate, a new one swelling for a moment. True while one does. */
  function marks (look: Look, now: number, moves: boolean): boolean {
    const middle = taps.length ? middleHeight(taps) : 0
    let swelling = false
    look.rings = taps.map((t): Ring => {
      const k = moves ? clamp((now - (tapSeen.get(tapKey(t)) ?? 0)) / PULSE_MS, 0, 1) : 1
      if (k < 1) swelling = true
      return { x: t.x, y: t.y, size: 2.6 * (1 + 0.9 * Math.sin(k * Math.PI) * (1 - k)), colour: linear(tapColour(t, middle)), amount: 0.9, fill: 1 }
    })
    return swelling
  }

  /**
   * Hands the print over. A big one without the lines that nobody can see: that takes seconds, so a worker of its own does
   * it, in every browser, never the page or whoever draws. Until it is done there is no print in the picture.
   */
  async function sendPrint () {
    const no = ++printNo
    thinner?.terminate()
    thinner = null
    thinning = false
    const whole = printWhole
    const give = (positions: Float32Array | null, before: Uint32Array | null) => {
      tell({ t: 'print', positions, before }, [positions, before].filter(a => !!a).map(a => a!.buffer))
      invalidate()
    }
    if (!whole || whole.length / 6 <= (soft ? THIN_SOFT : THIN_CHIP)) {
      hold()
      return give(whole && whole.slice(), null)
    }
    thinning = true
    hold()
    give(null, null)
    performance.mark('m1:thin')
    const { default: Thinner } = await import('./thin.worker.ts?worker')
    if (no !== printNo || disposed || lost) return
    const own = thinner = new Thinner()
    const done = () => {
      own.terminate()
      if (thinner !== own) return
      thinner = null
      thinning = false
      hold()
    }
    own.onmessage = (e: MessageEvent<Thin>) => {
      done()
      if (no === printNo) give(e.data.positions, e.data.before)
    }
    own.onerror = e => {
      done()
      console.warn('[m1] the print is not shown: its lines could not be sorted out', e.message)
    }
    const copy = whole.slice()
    own.postMessage(copy, [copy.buffer])
  }

  const stopBusy = () => stopUnderWay(stopState)

  function draw (now: number) {
    if (disposed || !ready || !width || !height || !sync) return
    // Nothing moves and nothing is drawn while an emergency stop is on its way.
    if (stopBusy()) {
      clearTimeout(holdTimer)
      holdTimer = window.setTimeout(invalidate, HOLD_MS)
      return
    }
    if (awaiting) {
      again = true
      return
    }
    if (soft && holding && (!shown || now - asked < HELD_GAP_MS)) {
      clearTimeout(holdTimer)
      // The first picture: letGo asks for it.
      if (shown) holdTimer = window.setTimeout(invalidate, HELD_GAP_MS - (now - asked))
      return
    }
    const gap = soft ? SOFT_MS : FRAME_MS
    if (!drag && now - asked < gap - 4) {
      loop.invalidate()
      return
    }
    const dt = before ? Math.min(80, now - before) : 16
    before = now
    asked = now
    const moves = animate()

    // -- the heat, as reported; it glides between two reports and never leads them
    let moving = false
    const settle = (v: number, to: number, k: number) => Math.abs(to - v) < 0.002 ? to : v + (to - v) * k
    const glide = shown ? share(dt, 420) : 1
    // Not known: as it was drawn last (clips/heat.ts makes it dull). Never cold because nobody can say.
    const told = sync.clips.last
    const [nozzle, bed] = [told?.nozzle ?? 'unknown', told?.bed ?? 'unknown']
    const glowTo = nozzle === 'unknown' ? heat : nozzleGlow(nozzle.now)
    const warmTo = bed === 'unknown' ? warmth : plateWarmth(bed.now)
    heat = settle(heat, glowTo, glide)
    warmth = settle(warmth, warmTo, glide)
    if (heat !== glowTo || warmth !== warmTo) moving = true

    // -- what is live, then what the clips lay on it
    const f = sync.frame(now)
    const plateHeats = !!told?.heard && bed !== 'unknown' && warming(bed.now, bed.target)
    const nozzleHeats = !!told?.heard && nozzle !== 'unknown' && warming(nozzle.now, nozzle.target)
    const look = plainLook()
    look.spool = mode === 'free'
    look.reel = f.reel
    look.ink = look.inkBefore = ink
    look.partSeen = f.partGone ? 0 : 1
    if (told?.heard !== false) ledsHeard = leds ?? (f.pose.led ? { left: [LAMP], right: [LAMP] } : null)
    const strips = ledsHeard
    if (strips) {
      look.ledLeft = strips.left
      look.ledRight = strips.right
    }
    if (marks(look, now, moves)) moving = true
    const heatInto = (breathing: number) => {
      look.nozzle = heat * (nozzleHeats && moves ? 0.93 + 0.07 * breathing : 1)
      look.edge = edgeLight(warmth, plateHeats, breathing, day)
    }
    heatInto(plateHeats && moves ? breath(now) : 0.5)
    sync.clips.reducedMotion = !moves
    const played = sync.clips.frame(now, look)
    clips = played.clips
    if (played.moving) moving = true
    // Held (a stop, no connection): nothing goes on by itself, whatever still comes in.
    const held = look.hold && shown
    const breathes = plateHeats && moves && !held
    if (mode !== 'free') look.plateSeen = look.partSeen = 0
    glassSeen = look.plateSeen
    // Nearer only once its end has come down.
    foldSeen = smoothly((look.spineFold - 0.55) / 0.45)
    lifted = smoothly(look.spineFold / 0.3) * smoothly((0.75 - look.spineFold) / 0.3)
    for (const [part, lights] of Object.entries(POINTED) as Array<[PartId, Part[]]>) for (const p of lights) light(look, p, TEAL, lit[part])

    // -- where the printer is, and its print
    if (!held) {
      if (place(f.drawn, f.guided, now)) moving = true
      if (f.moving) moving = true
      const extruding = !!f.nib && f.moving && heat > 0.3
      fresh = settle(fresh, extruding ? 1 : 0, share(dt, extruding ? 120 : 900))
      if (fresh !== (extruding ? 1 : 0)) moving = true
      printed = { done: f.printDone, nib: f.nib }
      sendLoose()
    }

    // -- the camera
    const prints = printCount > 0 || screen?.status === 'printing' || screen?.status === 'paused'
    if (prints !== printing) {
      printing = prints
      if (!touched && mode === 'free') {
        view.toYaw = home().yaw
        view.toPitch = home().pitch
        if (!shown || !moves) Object.assign(view, { yaw: view.toYaw, pitch: view.toPitch })
      }
      if (!touched) free = { ...home() }
    }
    if (enter < 1) {
      enter = moves ? Math.min(1, (now - enterAt) / ENTER_MS) : 1
      moving = true
    }
    const turnBy = moves ? share(dt, drag ? 45 : 150) : 1
    const go = (v: number, to: number, k: number, near: number) => Math.abs(to - v) < near ? to : v + (to - v) * k
    view.yaw = go(view.yaw, view.toYaw, turnBy, 4e-4)
    view.pitch = go(view.pitch, view.toPitch, turnBy, 4e-4)
    zoom = go(zoom, mode === 'screen' ? 1 : 0, turnBy, 1e-3)
    const leanBy = moves ? share(dt, 180) : 1
    leanTo = focus?.lean && mode === 'free' ? leanToward(vec(partPoint(focus.part)), { x: 0, y: -30, z: 0 }, view.toYaw, Math.PI / 2 - view.toPitch) : { ...NO_LEAN }
    lean = { theta: go(lean.theta, leanTo.theta, leanBy, 2e-4), phi: go(lean.phi, leanTo.phi, leanBy, 2e-4), closer: go(lean.closer, leanTo.closer, leanBy, 2e-3) }
    if (view.yaw !== view.toYaw || view.pitch !== view.toPitch || zoom !== (mode === 'screen' ? 1 : 0) || lean.theta !== leanTo.theta || lean.phi !== leanTo.phi || lean.closer !== leanTo.closer) moving = true
    for (const p of PART_IDS) {
      const to = focus?.part === p ? (focus.mode === 'active' ? 1 : 0.45) : 0
      lit[p] = go(lit[p], to, moves ? share(dt, 90) : 1, 0.01)
      if (lit[p] !== to) moving = true
    }
    const headTo = mode === 'screen' ? 0.1 : 1
    headSeen = go(headSeen, headTo, moves ? share(dt, 90) : 1, 0.01)
    if (headSeen !== headTo) moving = true

    // -- the knob
    knob = go(knob, knobTo, moves ? share(dt, 60) : 1, 1e-3)
    // In steps no longer than `dt` allows, not by the clock: a computer that draws few pictures a second would show no press at all.
    pressed += dt
    push = moves ? knobPressDepth(pressed) * KNOB_PRESS_MM : 0
    deepest = Math.max(deepest, push)
    if (knob !== knobTo || pressed < KNOB_PRESS_MS) moving = true

    // A view somebody holds, a part being pointed at or a wish for less motion comes before a clip's wish.
    const heeds = moves && mode === 'free' && !touched && !drag && !focus
    wished = look.watch ?? wished
    const heedTo = heeds ? look.watch?.amount ?? 0 : 0
    heed = go(heed, heedTo, moves ? share(dt, 150) : 1, 0.004)
    if (heed !== heedTo) moving = true
    plateDrawn = plateAt + (ASIDE.plate - plateAt) * look.topAside
    raised = smoothly(look.plateOff / 0.14) * smoothly((0.8 - look.plateOff) / 0.3)
    plateLies = smoothly((look.plateOff - 0.3) / 0.5)
    // Pulled out from under a print, the plate finishes that movement even if it is taken off again meanwhile.
    if (look.partFallen !== undefined) pull = now - look.partFallen
    else if (pull !== null && now - pull > FALL_MS) pull = null
    hoseOff = look.hoseOff
    hoseLies = smoothly((hoseOff - 0.35) / 0.6)
    carried = smoothly((hoseOff - 0.08) / 0.22) * smoothly((1 - hoseOff) / 0.25)
    shot = aim()
    cam = camera(shot, width, height)
    const still = !moving && !drag
    const options = liveRenderOptions(width)
    const frame: Frame = {
      w: width,
      h: height,
      ratio: soft ? Math.min(options.pixelRatio, 1.25) : options.pixelRatio * sharp,
      shot,
      pose: { plate: plateDrawn, head: [0, 1].map(i => nozzleAt[i * 2] + ((i ? ASIDE.head[1] : ASIDE.head[0] + (ASIDE.flush - ASIDE.head[0]) * look.headFlush) - nozzleAt[i * 2]) * look.headAside) as [number, number], off: look.plateOff, over: look.plateOver, since: pull === null ? undefined : now - pull, fold: look.spineFold, lever: look.leverOpen, unplugged: look.hoseOff, turn: ridge(knob), push },
      day,
      dim: soft ? 1 : 0.25 + 0.75 * ease(enter),
      done: Math.min(printed.done, printCount),
      inks: f.inks.map(i => [i.from, linear(i.colour)]),
      fresh,
      nib: printed.nib,
      head: headSeen,
      reeling: f.reeling,
      reeled: f.reel,
      look
    }
    awaiting = true
    if (cut !== undefined) frame.cut = cut
    if (key !== undefined) frame.key = key
    tell({ t: 'frame', f: frame, still })
    listen()
    const at = cam && nozzleKnown && look.headAside === 0 ? project(cam, nozzleAt) : null
    const px = (v: V3) => {
      const q = project(cam!, v)
      return { x: Math.round(q.x), y: Math.round(q.y) }
    }
    const rim = KNOB.x - 24
    last = {
      clips,
      look,
      colour: colourShown,
      headSee: headSeen,
      phi: Math.PI / 2 - view.pitch,
      nozzle: at ? { x: Math.round(at.x), y: Math.round(at.y) } : null,
      knob: { angle: knob, drawn: ridge(knob), pushed: push > KNOB_PRESS_MM / 2, ...px([KNOB.x, -118, KNOB.z]), rim: px([rim, -118, KNOB.z]), presses, peak: deepest },
      strand: { ...px([WALL_HOLE[0] + 4, WALL_HOLE[1], WALL_HOLE[2] + 4]), hole: px(WALL_HOLE) }
    }
    if (moving) {
      again = true
    } else if (breathes || (played.looping && !held)) {
      clearTimeout(calmTimer)
      calmTimer = window.setTimeout(invalidate, soft ? SOFT_MS * 1.5 : CALM_MS)
    } else {
      before = 0
    }
  }

  /** It can't draw any more: whoever shows it puts the picture back, and may start another. */
  function gone (forGood = false) {
    if (lost || disposed) return
    lost = true
    ready = false
    clearTimeout(silentTimer)
    viewer.onGone?.(forGood)
  }

  /** What was drawn last is no longer now. The next frame counts as a first one again. */
  function stall () {
    if (stalled || disposed || lost) return
    stalled = true
    shown = false
    viewer.onStall?.()
  }

  /**
   * Whoever draws has been asked for something: it has to say so every now and then, a picture or at least that it is at
   * work. Counted in seconds the page is seen and awake, so a computer that slept hasn't been silent.
   */
  function listen () {
    if (silentTimer || disposed || lost) return
    silentTimer = window.setTimeout(() => {
      silentTimer = 0
      if (ready && !awaiting) return
      if (!document.hidden) silent++
      if (ready && silent >= STALLED_S) stall()
      if (silent >= (ready ? SILENT_S : STARTING_S)) {
        console.warn('[m1] whoever draws the live printer has gone silent')
        gone()
        return
      }
      listen()
    }, 1000)
  }

  function hear (a: Answer) {
    if (disposed || lost) return
    silent = 0
    if (a.t === 'busy') {
      // Graphics that come back take their time on a slow computer.
      clearTimeout(goneTimer)
      return
    }
    if (a.t === 'ready') {
      ready = true
      clearTimeout(goneTimer)
      soft = a.soft
      canvas.dataset.draws = soft ? 'soft' : 'chip'
      performance.mark(`m1:look-ready:${soft ? 'soft' : 'chip'}`)
      if (!entered && animate() && !soft) {
        enter = 0
        enterAt = performance.now()
      }
      entered = true
      if (soft) canvas.style.imageRendering = 'auto'
      // What it was told before a context was lost, it still has.
      if (!handed) sendPrint().catch(e => console.warn('[m1] the print is not shown', e))
      handed = true
      invalidate()
    } else if (a.t === 'drawn') {
      canvas.dataset.how = a.how
      canvas.dataset.ms = a.ms.toFixed(1)
      if (a.how === 'over' && !a.whole) {
        invalidate()
        return
      }
      awaiting = false
      stalled = false
      if (!shown) {
        shown = true
        performance.mark('m1:first-frame')
      }
      viewer.onFrame?.()
      if (last) viewer.onDraw?.(last)
      // A chip that can't keep up draws fewer pixels, unless the person has asked for all of them.
      if (!soft && modelDetail(modelSettings.detail) !== 'high') {
        slow = a.ms > 26 ? slow + 1 : Math.max(0, slow - 0.25)
        if (slow > 6 && sharp > 0.5) {
          sharp *= 0.8
          slow = 0
        }
      }
      if (again) {
        again = false
        if (soft) window.setTimeout(invalidate, restAfter(a.ms))
        else invalidate()
      }
    } else if (a.t === 'lost') {
      // The graphics chip was reset, or the browser took the context for another page. It usually comes back, and is drawn
      // again as it was (serve.ts); if not, the view starts anew.
      ready = false
      awaiting = false
      stall()
      clearTimeout(goneTimer)
      goneTimer = window.setTimeout(gone, GIVE_UP_MS)
      listen()
    } else {
      console.warn('[m1] the live printer could not be drawn', a.why)
      gone(!!a.forGood)
    }
  }

  function invalidate () {
    loop.invalidate()
  }
  const loop = createFrameLoop(now => {
    try {
      draw(now)
    } catch (e) {
      // What is drawn would stand there as if it were now.
      console.error('[m1] the live printer\'s picture could not be worked out', e)
      gone()
    }
  })
  const gate = createRenderGate(canvas, open => loop.setOpen(open))

  // ---- its size
  const measure = () => {
    const [w, h] = [canvas.clientWidth, canvas.clientHeight]
    if (!w || !h || (w === width && h === height)) return
    width = w
    height = h
    invalidate()
  }
  const watch = new ResizeObserver(measure)
  watch.observe(canvas)

  function restyle () {
    const bg = getComputedStyle(canvas).getPropertyValue('--m3d-preview-bg').trim()
    const m = /^#([0-9a-f]{6})$/i.exec(bg)
    if (m) day = parseInt(m[1].slice(2, 4), 16) > 127
  }

  // ---- hands: a mouse drag turns the machine, a double click puts it back; a finger scrolls the page
  function onDown (e: PointerEvent) {
    if (!orbit || e.pointerType === 'touch' || e.button !== 0) return
    drag = { x: e.clientX, y: e.clientY }
    canvas.setPointerCapture(e.pointerId)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp, { once: true })
    canvas.addEventListener('pointercancel', onUp, { once: true })
  }
  function onMove (e: PointerEvent) {
    if (!drag) return
    touched = true
    view.toYaw -= (e.clientX - drag.x) * 0.0062
    view.toPitch = clamp(view.toPitch + (e.clientY - drag.y) * 0.0056, PITCH[0], PITCH[1])
    drag = { x: e.clientX, y: e.clientY }
    invalidate()
  }
  function onUp () {
    drag = null
    canvas.removeEventListener('pointermove', onMove)
    invalidate()
  }
  function onReset () {
    if (mode === 'top') return
    touched = false
    view.toYaw = home().yaw
    view.toPitch = home().pitch
    invalidate()
  }
  canvas.addEventListener('pointerdown', onDown)
  canvas.addEventListener('dblclick', onReset)

  // ---- what is under a point of the page
  const vec = (p: V3) => ({ x: p[0], y: p[1], z: p[2] })
  const ray = (x: number, y: number) => {
    if (!cam) return null
    const r = canvas.getBoundingClientRect()
    return sight(cam, ((x - r.left) / r.width) * width, ((y - r.top) / r.height) * height)
  }
  /** How far along the ray a box is met, or null. */
  function box (r: { from: V3, dir: V3 }, lo: V3, hi: V3): number | null {
    let [a, b] = [0, Infinity]
    for (let i = 0; i < 3; i++) {
      const [p, q] = [(lo[i] - r.from[i]) / r.dir[i], (hi[i] - r.from[i]) / r.dir[i]]
      a = Math.max(a, Math.min(p, q))
      b = Math.min(b, Math.max(p, q))
    }
    return a <= b ? a : null
  }
  const level = (r: { from: V3, dir: V3 }, y: number): V3 | null => {
    const t = (y - r.from[1]) / r.dir[1]
    return t > 0 ? [r.from[0] + r.dir[0] * t, y, r.from[2] + r.dir[2] * t] : null
  }
  function pick (x: number, y: number): PartId | null {
    const r = ray(x, y)
    if (!r) return null
    const hits: Array<[number, PartId]> = []
    const [hx, , hz] = nozzleAt
    const head = box(r, [hx - 19, -106, hz - 16], [hx + 53, -70, hz + 88])
    if (head !== null) hits.push([head, 'toolhead'])
    if (glassSeen > 0.5) {
      const t = plateLies > 0.5 ? (LYING[13] - r.from[1]) / r.dir[1] : 0
      // Where it lies: the point of the table, back in the plate's own place.
      const q = sub(along(r.from, r.dir, t), [LYING[12], LYING[13], LYING[14]])
      const g = plateLies > 0.5
        ? t > 0 && Math.abs(dot(q, [LYING[0], LYING[1], LYING[2]])) < GLASS.x && Math.abs(dot(q, [LYING[8], LYING[9], LYING[10]])) < GLASS.z ? t : null
        : box(r, [-GLASS.x, plateAt - GLASS.t, -GLASS.z], [GLASS.x, plateAt, GLASS.z])
      if (g !== null) hits.push([g, 'plate'])
    }
    const s = level(r, SCREEN.y)
    if (s && Math.hypot(s[0] - SCREEN.x, s[2] - SCREEN.z) < SCREEN.r) hits.push([(SCREEN.y - r.from[1]) / r.dir[1], 'screen'])
    if (mode === 'free') {
      const b = box(r, [-SPOOL.flange, SPOOL.y - SPOOL.flange, SPOOL.z - SPOOL.half], [SPOOL.flange, SPOOL.y + SPOOL.flange, SPOOL.z + SPOOL.half])
      if (b !== null && Math.hypot(r.from[0] + r.dir[0] * b - SPOOL.x, r.from[1] + r.dir[1] * b - SPOOL.y) < SPOOL.flange + 8) hits.push([b, 'filament'])
      const key = `${hx.toFixed(0)},${hz.toFixed(0)},${hoseOff.toFixed(2)}`
      if (key !== hoseFor) {
        hoseFor = key
        hoseLine = hosePath(hx - NOZZLE.x, hz - NOZZLE.z, 48, hoseOff)
      }
      const l = dot(r.dir, r.dir)
      for (const p of hoseLine) {
        const t = dot(sub(p, r.from), r.dir) / l
        const q: V3 = [r.from[0] + r.dir[0] * t - p[0], r.from[1] + r.dir[1] * t - p[1], r.from[2] + r.dir[2] * t - p[2]]
        if (Math.hypot(...q) < 12) hits.push([t, 'filament'])
      }
    }
    // What stands on the base in front of the glass wins over the glass; seen through it, the glass is what is pointed at.
    hits.sort((a, b) => a[0] - b[0])
    return hits[0]?.[1] ?? null
  }

  const viewer: M1Viewer = {
    onFrame: null,
    onDraw: null,
    onStall: null,
    onGone: null,
    alive: () => !lost && !disposed,
    follow (next) {
      sync = next
      traceVersion = traceCount = -1
      shown = false
      invalidate()
    },
    wake: invalidate,
    setPrint (path, colour) {
      colourShown = colour
      ink = linear(colour)
      const count = path?.count ?? 0
      printCount = count
      // The same print in another colour is only another colour.
      if (path === printPath) {
        invalidate()
        return
      }
      printPath = path
      printWhole = count ? path!.positions.subarray(0, count * 6) : null
      if (handed) sendPrint().catch(e => console.warn('[m1] the print is not shown', e))
      invalidate()
    },
    setScreen (next) {
      screen = { ...next }
      tell({ t: 'screen', screen })
      invalidate()
    },
    setArriving (on) {
      arriving = on
      hold()
    },
    setLeds (left: LedStrip, right: LedStrip) {
      // As the printer reports them; a white channel adds to all three. How bright they look is the shader's affair (glsl.ts led).
      const strip = (l: LedStrip) => (l ?? []).map(px => [0, 1, 2].map(i => Math.min(1, (px[i] ?? 0) + (px[3] ?? 0) * WHITE[i])) as V3)
      leds = left || right ? { left: strip(left), right: strip(right) } : null
      invalidate()
    },
    setTaps (next) {
      const now = performance.now()
      taps = next.slice(-256)
      const keys = new Set(taps.map(tapKey))
      for (const k of [...tapSeen.keys()]) if (!keys.has(k)) tapSeen.delete(k)
      for (const t of taps) if (!tapSeen.has(tapKey(t))) tapSeen.set(tapKey(t), now)
      invalidate()
    },
    setActive: on => gate.setActive(on),
    restyle () {
      restyle()
      measure()
      invalidate()
    },
    setShift (s) {
      shift = s
      invalidate()
    },
    pick,
    setFocus (part, how, leanIn) {
      focus = part ? { part, mode: how, lean: leanIn } : null
      invalidate()
    },
    anchor (part) {
      return cam && !(part === 'plate' && glassSeen <= 0 && mode === 'free') ? project(cam, partPoint(part)) : null
    },
    setView (next) {
      if (next === mode) return
      if (mode === 'free') free = { yaw: view.toYaw, pitch: view.toPitch }
      mode = next
      const to = next === 'free' ? free : { yaw: 0, pitch: Math.PI / 2 - 0.0015 }
      // The short way round.
      view.toYaw = view.yaw + Math.atan2(Math.sin(to.yaw - view.yaw), Math.cos(to.yaw - view.yaw))
      view.toPitch = to.pitch
      invalidate()
    },
    setOrbit (on) {
      orbit = on
    },
    holdPan () {},
    screenCircle () {
      if (!width || !height) return null
      return { x: width / 2 - shift * width, y: height / 2, r: SCREEN_FILL * Math.min(width, height) / 2 }
    },
    knobAt (x, y) {
      const r = ray(x, y)
      const p = r && level(r, -118)
      return !!p && Math.hypot(p[0] - KNOB.x, p[2] - KNOB.z) < 27 && pick(x, y) === null
    },
    turnKnob (detents) {
      knobTo = knobGoal(knobTo, detents)
      invalidate()
      return true
    },
    pressKnob () {
      pressed = 0
      presses++
      invalidate()
      return true
    },
    project: p => cam ? project(cam, [p.x, p.y, p.z]) : null,
    onLevel (x, y, planeY) {
      const r = ray(x, y)
      const p = r && level(r, planeY)
      return p ? vec(p) : null
    },
    onUpright (x, y, through) {
      const r = ray(x, y)
      if (!r || !cam) return null
      const n: V3 = [cam.back[0], 0, cam.back[2]]
      if (Math.hypot(n[0], n[2]) < 1e-3) return null
      const t = dot(sub([through.x, through.y, through.z], r.from), n) / dot(r.dir, n)
      return t > 0 ? vec([r.from[0] + r.dir[0] * t, r.from[1] + r.dir[1] * t, r.from[2] + r.dir[2] * t]) : null
    },
    dispose () {
      disposed = true
      loop.stop()
      gate.dispose()
      watch.disconnect()
      clearTimeout(calmTimer)
      clearTimeout(holdTimer)
      clearTimeout(goneTimer)
      clearTimeout(silentTimer)
      thinner?.terminate()
      clearTimeout(heldTimer)
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('dblclick', onReset)
      if (worker) {
        worker.postMessage({ t: 'stop' })
        const w = worker
        setTimeout(() => w.terminate(), 200)
      } else if (send) {
        send({ t: 'stop' })
      }
    }
  }
  restyle()
  listen()
  begin().catch(e => hear({ t: 'failed', why: String(e?.message ?? e) }))
  return viewer
}
