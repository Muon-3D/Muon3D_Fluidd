import { createEngine, type Engine, type Frame } from './engine'
import type { ScreenState } from '../live-state'
import type { ModelGlass } from '../render-options'
import { isSoftwareRenderer, rendererName } from '../slow-graphics'
import { beltRuns } from './belts'
import { SpoolRest } from './spool-rest'
import { upTo } from './thin'
import type { Part } from './clips/look'
import type { V3 } from './rig'

/**
 * Who draws: this runs in a worker (or, where a browser has no canvas for workers, on the page itself) and is told what
 * the printer looks like now. It draws the newest thing it was told, never a queue of them, and answers when it is done,
 * so the page asks for the next frame only when there is time for one. Every frame asked for gets an answer: 'drawn', or
 * 'lost' or 'failed' when there will be none; and work that takes long says 'busy' in between. The page counts on it.
 */
export type Ask =
  | { t: 'start', canvas: HTMLCanvasElement | OffscreenCanvas, model: ArrayBuffer, soft: boolean | null, low: boolean, glass: ModelGlass }
  | { t: 'frame', f: Frame, still: boolean }
  /** `before`: which lines of the whole print these are (thin.ts). */
  | { t: 'print', positions: Float32Array | null, before: Uint32Array | null }
  | { t: 'loose', positions: Float32Array, sizes: Float32Array }
  /** Without a graphics chip: build nothing for a while, the page needs the processor (look-viewer.ts hold). */
  | { t: 'hold', on: boolean }
  | { t: 'screen', screen: ScreenState | null }
  | { t: 'stop' }
export type Answer =
  | { t: 'ready', soft: boolean, renderer: string, ms: number }
  | { t: 'drawn', ms: number, how: How, whole: boolean }
  /** At work on something long: a picture will come. */
  | { t: 'busy' }
  /** `forGood`: whoever is made next could not draw either. */
  | { t: 'failed', why: string, forGood?: boolean }
  | { t: 'lost' }
/** How a frame was drawn: all of it, over the kept picture, only where the strips' light falls, or quickly while the camera moves. */
export type How = 'all' | 'over' | 'strips' | 'quick'

/** A strip of the kept picture should take about this long (ms), so nothing else that needs the processor waits longer. */
const STRIP_MS = 26
/** A shader that takes longer than this to build means a slow computer. */
const SLOW_MS = 180
/** While the shaders for the fine picture are being built, a picture that stands is drawn at most this often (ms). */
const CALM_MS = 500
/** What the small screen says is brought into the kept picture at most this often (ms). */
const SCREEN_MS = 4000
/** The plate has to move this many pixels before the kept picture is drawn afresh; and this many before it is no longer shown at all. */
const REDRAW_PX = 0.8
const STALE_PX = 5
/** While the drawing is held, what is still to be built asks this often whether it may go on. */
const HELD_AGAIN_MS = 100

/** The parts that stand still while a print runs: they are in the kept picture, and so are the lights on them. */
const STANDING: Part[] = ['base', 'spine', 'bed', 'knob', 'socket', 'lever', 'spool', 'screen']
const worker = typeof document === 'undefined'

export function serve (answer: (a: Answer) => void): (ask: Ask) => void {
  let gl: WebGL2RenderingContext | null = null
  let canvas: HTMLCanvasElement | OffscreenCanvas | null = null
  let engine: Engine | null = null
  let soft = false
  let wanted: { f: Frame, still: boolean } | null = null
  let stopped = false
  let busy = false
  let nibKey = ''
  /** The share of the size a moving camera is drawn at, found by how long frames take; and what stands but isn't kept yet. */
  let share = 0.6
  let calmShare = 1
  let quickAt = 0
  /** The kept picture: what it was drawn for, and the one being drawn. */
  let kept: { key: string, plate: number, done: number, shade: string, screen: number } | null = null
  let keptAt = 0
  let screenTimer: ReturnType<typeof setTimeout> | undefined
  let making: { run: Generator<number, void, number>, key: string, plate: number, done: number, shade: string, screen: number, rows: number, begun: boolean } | null = null
  let lastKey = ''
  /** All of the last frame over a kept picture but its strips' light; empty: another picture, or something was told since. */
  let overKey = ''
  /** The same of the one that was put aside without that light (engine.ts drawStrips). */
  let calmKey = ''
  /** The same of the last quick picture, which stands there until the fine one is made. */
  let quickKey = ''
  /** What is still to be built of the shaders: for a moving camera first, then for the kept picture. */
  let warm: 0 | 1 | 2 = 0
  let warming = false
  let held = false
  /** Whether a piece of building has to wait; it is tried again a little later, and says meanwhile that it is at work. */
  function waits (go: () => void): boolean {
    if (!held || !soft) return false
    answer({ t: 'busy' })
    setTimeout(go, HELD_AGAIN_MS)
    return true
  }
  const rest = new SpoolRest()
  /** Counts the contexts: work begun for one that was lost is not gone on with. */
  let turn = 0
  /** The longest a shader has taken to build here (ms): how slow this computer is. */
  let slowest = 0
  let screenNo = 0
  /** Where the toolhead was in the picture before this one. */
  let headAt: [number, number] | null = null
  const waiting: Ask[] = []
  /** The last print, loose lines and screen, for an engine that has to be made again. */
  const told = new Map<Ask['t'], Ask>()
  /** For so many lines of the whole print, how many of the ones drawn. */
  let before: Uint32Array | null = null

  const size = (f: Frame) => [Math.max(2, Math.round(f.w * f.ratio)), Math.max(2, Math.round(f.h * f.ratio))]
  function fitCanvas (f: Frame) {
    const [w, h] = size(f)
    if (canvas!.width !== w || canvas!.height !== h) {
      canvas!.width = w
      canvas!.height = h
    }
    return [w, h]
  }

  /**
   * Everything the kept picture depends on, but the height of the plate, how much is printed and what the small screen says.
   * The strips' light isn't in it: on a real printer it breathes all the time, and is laid over the picture (engine.ts putBack).
   */
  function keyOf (f: Frame): string {
    const s = f.shot
    const n = (v: number) => v.toFixed(3)
    const { look } = f
    const lights = STANDING.map(p => look.lights[p]).map(l => l ? [...l.colour, l.amount].map(n) : '')
    return [f.w, f.h, f.ratio, f.day, n(f.dim), n(s.yaw), n(s.pitch), n(s.scale * 10), n(s.x), n(s.y), ...s.at.map(n), n(f.pose.off), n(f.pose.fold), n(f.pose.unplugged), n(f.pose.lever), n(f.pose.turn), n(f.pose.push),
      n(look.partSeen), n(look.plateSeen), look.plateOver, n(look.partFallen ?? 0), n(f.head) === '1.000', look.spool, n(look.spoolOff), n(look.strand), look.strandDoubt, look.tail > 0, f.reeling ? 'reels' : n(look.reel), ...look.ink.map(n), ...look.inkBefore.map(n),
      n(Math.min(0.36, look.inkAt)), n(look.pale), ...lights, ...(f.inks ?? []).flat(2)].join()
  }

  function tellNib (f: Frame) {
    const key = f.nib ? f.nib.flat().map(v => v.toFixed(2)).join() : ''
    if (key !== nibKey) {
      nibKey = key
      engine!.setNib(f.nib as [V3, V3] | null)
    }
  }

  /** Runs a piece of work; what goes wrong in it is answered, never swallowed. */
  function guarded (work: () => void) {
    if (stopped) return
    if (gl?.isContextLost()) {
      answer({ t: 'lost' })
      return
    }
    try {
      work()
    } catch (e) {
      failed(e)
    }
  }

  const draw = () => guarded(drawNow)
  function drawNow () {
    if (!engine || !gl || !wanted) return
    const { still } = wanted
    // The line still hot has a light of its own, whose shader is built with the second set.
    const f = rest.of(soft && warm < 2 ? { ...wanted.f, fresh: 0 } : wanted.f)
    const [x, z] = f.pose.head
    f.ran = beltRuns(x - (headAt?.[0] ?? x), z - (headAt?.[1] ?? z))
    headAt = [x, z]
    wanted = null
    const from = performance.now()
    tellNib(f)
    const [w, h] = fitCanvas(f)
    if (!soft) {
      // On the page's own thread the first picture comes in pieces, so that nothing on the page waits for all of it.
      if (!worker && warm < 2) {
        if (!warming) warmUp(engine.warm(f, 'page'), 2)
        wanted ??= { f, still }
        return
      }
      engine.draw(f, w, h)
      // On the page itself nothing waits for the chip.
      if (worker) engine.settle()
      answer({ t: 'drawn', ms: performance.now() - from, how: 'all', whole: true })
      return
    }
    if (warm === 0) {
      // Nothing can be drawn before the first of them are there; the page shows its still picture meanwhile.
      if (!warming) warmUp(engine.warm(f, 'first'), 1)
      wanted ??= { f, still }
      return
    }
    const key = keyOf(f)
    const turning = lastKey !== '' && key !== lastKey
    lastKey = key
    const px = (plate: number) => Math.abs(plate - f.pose.plate) * f.shot.scale
    const usable = kept && kept.key === key && px(kept.plate) < STALE_PX && kept.done <= f.done
    let how: How
    const [overWas, quickWas] = [overKey, quickKey]
    overKey = quickKey = ''
    // The strips of a real printer breathe all the time: all of the frame but their light.
    const unlit = f.reeling ? '' : [screenNo, JSON.stringify({ ...f, look: { ...f.look, ledLeft: 0, ledRight: 0 } })].join()
    if (usable) {
      // When nothing else is new, only their light is drawn anew.
      const now = unlit && [keptAt, kept!.shade, unlit].join()
      how = now !== '' && now === overWas ? 'strips' : 'over'
      if (how === 'strips') engine.drawStrips(f, kept!.done, !kept!.shade, now === calmKey)
      else engine.drawOver(f, kept!.done, !kept!.shade)
      overKey = now
      calmKey = how === 'strips' ? now : ''
      if (f.reeling) rest.took(engine.reelTook(), f)
    } else {
      // While the fine picture's shaders are being built, what stands is not drawn over and over: that would hold them up.
      // Nor is it for the strips' light alone while the fine picture itself is made: on a slow computer that never came then.
      // It has their light as it is by then.
      if (unlit && unlit === quickWas && (warming || making)) {
        // This may be the last report. Keep just the latest for when warmUp or stripNow finishes.
        wanted = { f, still }
        quickKey = unlit
        answer({ t: 'drawn', ms: 0, how: 'quick', whole: false })
        return
      }
      const wait = warming && !turning ? quickAt + CALM_MS - from : 0
      if (wait > 0) {
        wanted ??= { f, still }
        setTimeout(draw, wait)
        return
      }
      engine.drawQuick(f, turning ? share : calmShare)
      how = 'quick'
      quickKey = unlit
    }
    engine.settle()
    const ms = performance.now() - from
    if (how === 'quick') {
      quickAt = from + ms
      const next = (was: number, aim: number, least: number) => Math.min(1, Math.max(least, was * Math.sqrt(Math.min(1.15, Math.max(0.6, aim / Math.max(ms, 1))))))
      if (turning) share = next(share, 55, 0.3)
      else calmShare = next(calmShare, 160, 0.5)
    }
    // A new kept picture: not while the camera is on its way, only once it stands.
    // The head's shadow is in it only while the head stands still.
    const shade = still ? f.pose.head.map(v => v.toFixed(1)).join() : ''
    // The small screen may say something else for a while (a temperature climbs by the second): the picture is good without it.
    const old = usable && kept!.screen !== screenNo
    const fresh = usable && px(kept!.plate) < REDRAW_PX && kept!.shade === shade && (!old || from - keptAt < SCREEN_MS)
    if (old && fresh) {
      screenTimer ??= setTimeout(() => {
        screenTimer = undefined
        answer({ t: 'drawn', ms: 0, how: 'over', whole: false })
      }, keptAt + SCREEN_MS - from + 10)
    }
    if (making && (making.key !== key || making.shade !== shade || px(making.plate) >= STALE_PX)) making = null
    if (warm === 1 && !warming) warmUp(engine.warm(f, 'rest'), 2)
    if (warm === 2 && !fresh && !making && (still || !turning)) {
      making = { run: engine.keep({ ...f, fresh: 0, nib: null }, !!shade), key, plate: f.pose.plate, done: f.done, shade, screen: screenNo, rows: 24, begun: false }
      setTimeout(strip, 0)
    }
    answer({ t: 'drawn', ms, how, whole: how !== 'quick' })
  }

  /** Builds shaders one at a time, with the page's turn between them, then draws what has been asked for meanwhile. */
  function warmUp (run: Generator<void, void, void>, then: 1 | 2) {
    warming = true
    // A lost context ends it: what is built then is built anew.
    const mine = turn
    const next = () => guarded(() => {
      if (!engine || mine !== turn || waits(next)) return
      const from = performance.now()
      const { done } = run.next()
      engine.settle()
      overKey = ''
      if (!done) {
        answer({ t: 'busy' })
        // On a slow computer as long again for the page; the still picture stands there meanwhile.
        const ms = performance.now() - from
        slowest = Math.max(slowest, ms)
        setTimeout(next, Math.max(8, ms * (ms > SLOW_MS ? 1 : 0.4)))
        return
      }
      warming = false
      warm = then
      if (wanted) draw()
      // The last picture stands: it can be kept now.
      else answer({ t: 'drawn', ms: 0, how: 'over', whole: false })
    })
    setTimeout(next, 0)
  }

  const strip = () => guarded(stripNow)
  function stripNow () {
    const m = making
    if (!m || !engine || waits(strip)) return
    const from = performance.now()
    const r = m.begun ? m.run.next(m.rows) : m.run.next()
    m.begun = true
    engine.settle()
    const ms = performance.now() - from
    answer({ t: 'busy' })
    if (r.value) m.rows = Math.max(4, Math.min(128, Math.round(m.rows * Math.min(2, STRIP_MS / Math.max(ms, 1)))))
    if (r.done) {
      kept = { key: m.key, plate: m.plate, done: m.done, shade: m.shade, screen: m.screen }
      keptAt = performance.now()
      making = null
      // Use the latest report if we have it, otherwise ask the page for a frame.
      if (wanted) draw()
      else answer({ t: 'drawn', ms, how: 'over', whole: false })
      return
    }
    // As long again for everything else; on a slow computer, longer.
    setTimeout(strip, Math.max(4, ms * (slowest > SLOW_MS ? 2 : 0.8)))
  }

  /**
   * On the page: until the browser has shown a picture. What is asked of the graphics chip waits in one row with what the page
   * itself wants drawn; a press would wait behind all the shaders otherwise, however short each piece of work here is. A page
   * nobody sees shows no pictures, hence the time.
   */
  const aFrame = () => new Promise<void>(resolve => {
    const late = setTimeout(resolve, 100)
    requestAnimationFrame(() => setTimeout(() => {
      clearTimeout(late)
      resolve()
    }, 0))
  })

  async function start (ask: Extract<Ask, { t: 'start' }>) {
    const from = performance.now()
    canvas = ask.canvas
    const attributes: WebGLContextAttributes = { alpha: false, depth: false, stencil: false, antialias: false, powerPreference: 'default' }
    // Asked first without edges smoothed: only then is it known who draws. A chip gets a canvas of its own below.
    const probe = typeof OffscreenCanvas === 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(1, 1)
    const test = probe.getContext('webgl2') as WebGL2RenderingContext | null
    if (!test) throw new Error('no WebGL 2')
    const renderer = rendererName(test)
    test.getExtension('WEBGL_lose_context')?.loseContext()
    soft = ask.soft ?? isSoftwareRenderer(renderer)
    // Without a graphics chip a shader takes a tenth of a second or more to build, in one piece. In a worker nobody notices;
    // here the page would stand still for it, and the emergency stop with it: the still picture stays.
    if (soft && !worker) {
      answer({ t: 'failed', why: 'the page itself would have to draw without a graphics chip', forGood: true })
      return
    }
    gl = canvas.getContext('webgl2', soft ? attributes : { ...attributes, depth: true, antialias: true }) as WebGL2RenderingContext | null
    if (!gl) throw new Error('no WebGL 2')
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault()
      engine = null
      wanted = kept = making = null
      warm = 0
      warming = false
      turn++
      answer({ t: 'lost' })
    })
    canvas.addEventListener('webglcontextrestored', () => {
      answer({ t: 'busy' })
      build(performance.now()).catch(failed)
    })
    const build = async (from: number) => {
      engine = null
      const made = await createEngine(gl!, { quality: soft || ask.low ? 'plain' : 'fine', plainGlass: ask.glass === 'plain' || (ask.glass === 'auto' && soft), model: ask.model, gently: !worker, pause: worker ? () => new Promise(resolve => setTimeout(resolve, 0)) : aFrame })
      if (stopped || gl!.isContextLost()) return
      engine = made
      // What it was told before, when it is made a second time; then whatever came meanwhile.
      for (const a of [...told.values(), ...waiting.splice(0)]) take(a)
      answer({ t: 'ready', soft, renderer, ms: performance.now() - from })
    }
    await build(from)
  }

  function failed (e: any) {
    answer({ t: 'failed', why: String(e?.message ?? e) })
  }

  const take = (ask: Ask) => {
    if (ask.t === 'stop' || ask.t === 'start') takeNow(ask)
    else if (!stopped) {
      try {
        takeNow(ask)
      } catch (e) {
        failed(e)
      }
    }
  }
  function takeNow (ask: Ask) {
    if (ask.t !== 'frame' && ask.t !== 'screen') overKey = quickKey = ''
    switch (ask.t) {
      case 'start':
        start(ask).catch(failed)
        break
      case 'stop':
        stopped = true
        gl?.getExtension('WEBGL_lose_context')?.loseContext()
        break
      default:
        if (ask.t !== 'frame') told.set(ask.t, ask)
        if (!engine) {
          // The newest frame is enough; of the rest, only the last of each kind counts, and `told` has it.
          if (ask.t === 'frame') waiting.splice(0, waiting.length, ask)
          return
        }
        if (ask.t === 'frame') {
          // The colours' places are counted in the file's lines, like `done`.
          wanted = { f: { ...ask.f, done: upTo(before, ask.f.done), inks: ask.f.inks?.map(([n, c]) => [upTo(before, n), c]) }, still: ask.still }
          if (busy) return
          busy = true
          // After whatever else has been told meanwhile, so the newest is what is drawn.
          setTimeout(() => {
            busy = false
            draw()
          }, 0)
        } else if (ask.t === 'print') {
          before = ask.before
          engine.setPrint(ask.positions)
          kept = making = null
        } else if (ask.t === 'loose') {
          engine.setLoose(ask.positions, ask.sizes)
        } else if (ask.t === 'hold') {
          held = ask.on
        } else if (ask.t === 'screen') {
          if (engine.setScreen(ask.screen)) screenNo++
        }
    }
  }
  return take
}
