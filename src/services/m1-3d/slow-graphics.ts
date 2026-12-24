import Vue from 'vue'

/**
 * Keeping the page answering while the 3D printer is drawn on slow graphics
 * (KAN-13573): which computers get the simple model from the start, when a
 * slow frame sends the rest of the session there, and the pauses that loading
 * takes, and what Settings says about it. Pure of three.js so it is testable.
 */

/** Renderer names that mean the processor draws the picture, not a graphics chip. */
const SOFTWARE_NAMES = /swiftshader|llvmpipe|softpipe|software|basic render/i

export function isSoftwareRenderer (name: string): boolean {
  return SOFTWARE_NAMES.test(name)
}

/**
 * Whether WebGL here is drawn in software: the browser says the context would
 * be much slower than usual, or the renderer's name says so. Asked on canvases
 * of its own, whose contexts are given back on every way out: a browser keeps
 * only so many, and drops the oldest.
 */
export function probeSoftware (create: () => HTMLCanvasElement = () => document.createElement('canvas')): boolean {
  const opened: WebGL2RenderingContext[] = []
  const open = (attributes?: WebGLContextAttributes) => {
    const gl = create().getContext('webgl2', attributes) as WebGL2RenderingContext | null
    if (gl) opened.push(gl)
    return gl
  }
  try {
    const gl = open({ failIfMajorPerformanceCaveat: true })
    // Refused only as slow, or no WebGL at all (then there is no model to choose).
    if (!gl) return !!open()
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    return isSoftwareRenderer(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? ''))
  } catch {
    return false
  } finally {
    for (const gl of opened) {
      try {
        gl.getExtension('WEBGL_lose_context')?.loseContext()
      } catch {}
    }
  }
}

let software: boolean | null = null
/** probeSoftware, asked once a page. */
export function softwareGraphics (): boolean {
  if (software === null) software = probeSoftware()
  return software
}

/** ?m1model= or localStorage m1model: simple or accurate, to choose by hand (tests and measurements). */
export function modelOverride (): 'simple' | 'accurate' | null {
  try {
    const asked = [new URLSearchParams(location.search).get('m1model'), localStorage.getItem('m1model')]
    if (asked.includes('simple')) return 'simple'
    return asked.includes('accurate') ? 'accurate' : null
  } catch {
    return null
  }
}

/** A frame of the view's own this slow (ms) counts against it, once it happens SLOW_COUNT times in WINDOW frames. */
export const SLOW_MS = 100
export const SLOW_COUNT = 3
/** A frame this slow needs to happen only twice in the window. */
export const STALL_MS = 500
export const WINDOW = 5
/** A render call this long (ms) counts even while a new model warms up: twice within WINDOW frames is enough. */
export const VERY_SLOW_MS = 1000
/** Frames not counted after a model is built: they carry shader builds and uploads. */
export const SKIP_FRAMES = 3
/** Nothing is counted for this long (ms) after the page comes back into view. */
export const SETTLE_MS = 2000

/** Whether these frame times (ms, in the order drawn) are over budget. One slow frame alone never is. */
export function overBudget (frames: readonly number[]): boolean {
  return frames.some((_ms, i) => {
    const window = frames.slice(Math.max(0, i - WINDOW + 1), i + 1)
    return window.filter(ms => ms > SLOW_MS).length >= SLOW_COUNT || window.filter(ms => ms > STALL_MS).length >= 2
  })
}

export interface LongTask {
  startTime: number;
  duration: number;
}

/** Whether any of these long tasks holds 50 ms or more that is not the view's own drawing (from `start` to `end`). */
export function otherWork (tasks: readonly LongTask[], start: number, end: number): boolean {
  return tasks.some(t => t.duration - Math.max(0, Math.min(end, t.startTime + t.duration) - Math.max(start, t.startTime)) >= 50)
}

export interface Frame {
  /** When its drawing began (performance.now()). */
  at: number;
  /** How long the view's own render call took, ms. */
  renderMs: number;
  /** Since the frame before, where that one asked for this one; else 0. */
  gap: number;
  /** Whether something else kept the page busy in between, or the browser cannot say. */
  busy: boolean;
  hidden: boolean;
}

/**
 * Judges the 3D view by its own frames only. The render call's time is the
 * view's own; it returns before the graphics chip is done, so the time to the
 * next frame counts too, but only when nothing else was keeping the page busy.
 */
export class FrameBudget {
  private frames: number[] = []
  /** Which of the last WINDOW frames were very slow. */
  private verySlow: boolean[] = []
  private drawn = 0
  private quietUntil = 0

  /** A new model: start over. */
  reset () {
    this.frames = []
    this.verySlow = []
    this.drawn = 0
  }

  /** The page came back into view. */
  shown (now: number) {
    this.frames = []
    this.verySlow = []
    this.quietUntil = now + SETTLE_MS
  }

  /** Counts a frame; true once the view is over budget. */
  frame ({ at, renderMs, gap, busy, hidden }: Frame): boolean {
    if (hidden) return false
    const n = this.drawn++
    // A model's first frame carries all its uploads: it says nothing.
    if (n === 0) return false
    this.verySlow = [...this.verySlow, renderMs >= VERY_SLOW_MS].slice(-WINDOW)
    if (this.verySlow.filter(Boolean).length >= 2) return true
    if (n < SKIP_FRAMES || at < this.quietUntil) return false
    this.frames = [...this.frames, Math.max(renderMs, busy ? 0 : gap)].slice(-WINDOW)
    return overBudget(this.frames)
  }
}

const SLOW_KEY = 'muon3d.model3d.slow'
function keptSlow (): boolean {
  try {
    return sessionStorage.getItem(SLOW_KEY) === '1'
  } catch {
    return false
  }
}
/** Observable, so Settings' line follows it. */
const session = Vue.observable({ slow: keptSlow(), clears: 0 })

/** Whether a frame has gone over budget in this session. */
export function isSlow (): boolean {
  return session.slow
}

export function markSlow () {
  session.slow = true
  try {
    sessionStorage.setItem(SLOW_KEY, '1')
  } catch {}
}

/** The person has asked for High again: the detailed model is tried until a frame next goes over budget. */
export function clearSlow () {
  if (!session.slow) return
  session.slow = false
  session.clears++
  try {
    sessionStorage.removeItem(SLOW_KEY)
  } catch {}
}

/** How often the mark has been cleared: a model kept from before a clear is not the one to show (parked.ts). */
export function slowClears (): number {
  return session.clears
}

/** The line under the Detail setting when the simple model is used against it, else ''. */
export function detailNote (detail: string, inSoftware: boolean, tooSlow: boolean): string {
  if (detail === 'low') return ''
  if (inSoftware) return 'This computer has no graphics support, so the simple model is used.'
  if (!tooSlow) return ''
  return `Switched to the simple model because the 3D view was slowing the page. Choose High${detail === 'high' ? ' again' : ''} to try the detailed model again.`
}

/** Whether the simple model is the one to build. */
export function wantsSimple (override: 'simple' | 'accurate' | null, inSoftware: boolean, tooSlow: boolean): boolean {
  if (override) return override === 'simple'
  return inSoftware || tooSlow
}

/** Whether an emergency stop is being sent now (services/control/emergency-stop.ts stopState). */
export function stopUnderWay (state: { phase: string, trying: boolean }): boolean {
  return state.phase === 'sending' || (state.phase === 'failed' && state.trying)
}

/** How often a held step looks again. */
export const HOLD_MS = 100

/** Lets the page do what is waiting (a press, a paint) before the next piece of work. */
export function yieldToPage (): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0))
}

/** Resolves once `busy` says no. */
export async function untilClear (busy: () => boolean): Promise<void> {
  while (busy()) await new Promise(resolve => setTimeout(resolve, HOLD_MS))
}

/** How often (ms) a background shader build is looked at. */
export const SHADER_POLL_MS = 250
/** After this long (ms) with the shaders still not ready, the simple model is taken instead of drawing this one. */
export const SHADER_GIVE_UP_MS = 30_000

/** What building shaders needs of three.js's renderer. */
export interface ShaderBuilder<O, C, S> {
  extensions: { has (name: string): boolean };
  compile (object: O, camera: C, scene: S): unknown;
  compileAsync (scene: S, camera: C): Promise<unknown>;
}

export interface ShaderWatch {
  /** The page's turn; false once the model is no longer wanted. */
  pause: () => Promise<boolean>;
  /** Every program built and linked, asked without waiting (three's WebGLProgram.isReady()). */
  allReady: () => boolean;
  /** The graphics context is gone. */
  lost: () => boolean;
  pollMs?: number;
  giveUpMs?: number;
}

/**
 * Builds a model's shaders without holding the page. Where the browser links them in the background
 * (KHR_parallel_shader_compile, on a graphics chip) that is all that runs. Drawn in software, or without that
 * extension, every link stops the page until it is done: then one mesh at a time, with the page's turn between them.
 * Nothing is drawn before the build is done: a first frame would finish it in one piece and hold the page. So it is
 * looked at now and then, never waited on:
 * - 'ready': compileAsync ended, or every program is ready though its promise has not ended, or compileAsync failed
 *   (then the first frame builds what is left);
 * - 'gone': the model was given up, or the graphics context was lost;
 * - 'slow': not ready after giveUpMs; the caller takes the simple model instead.
 */
export async function buildShaders<O, C, S> (
  renderer: ShaderBuilder<O, C, S>, meshes: Iterable<O>, scene: S, camera: C, inSoftware: boolean, watch: ShaderWatch
): Promise<'ready' | 'gone' | 'slow'> {
  const { pause, allReady, lost, pollMs = SHADER_POLL_MS, giveUpMs = SHADER_GIVE_UP_MS } = watch
  let inBackground = false
  try {
    inBackground = !inSoftware && renderer.extensions.has('KHR_parallel_shader_compile')
  } catch {}
  if (!inBackground) {
    for (const mesh of meshes) {
      if (!await pause()) return 'gone'
      if (lost()) return 'gone'
      try {
        renderer.compile(mesh, camera, scene)
      } catch (error) {
        console.warn('[m1] a shader could not be built ahead; the first frame builds it', error)
      }
    }
  }
  if (!await pause()) return 'gone'
  const began = Date.now()
  let state: 'building' | 'ended' | 'failed' = 'building'
  const building = Promise.resolve()
    .then(() => renderer.compileAsync(scene, camera))
    .then(() => { state = 'ended' }, error => {
      console.warn('[m1] the shaders could not be built ahead; the first frame builds them', error)
      state = 'failed'
    })
  for (;;) {
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([building, new Promise(resolve => { timer = setTimeout(resolve, pollMs) })])
    clearTimeout(timer)
    // Asked first: a lost context reports its programs as complete.
    if (lost()) return 'gone'
    if (state !== 'building') return 'ready'
    if (!await pause()) return 'gone'
    let ready = false
    try {
      ready = allReady()
    } catch {}
    if (ready) return 'ready'
    if (Date.now() - began >= giveUpMs) return 'slow'
  }
}
