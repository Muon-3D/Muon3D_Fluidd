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
 * be much slower than usual, or the renderer's name says so. Asked on a canvas
 * of its own, which is let go of at once.
 */
export function probeSoftware (create: () => HTMLCanvasElement = () => document.createElement('canvas')): boolean {
  try {
    const gl = create().getContext('webgl2', { failIfMajorPerformanceCaveat: true }) as WebGL2RenderingContext | null
    // Refused only as slow, or no WebGL at all (then there is no model to choose).
    if (!gl) return !!create().getContext('webgl2')
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '')
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return isSoftwareRenderer(name)
  } catch {
    return false
  }
}

let software: boolean | null = null
/** probeSoftware, asked once. */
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

/** A frame this slow (ms), twice running, is over budget. */
export const SLOW_PAIR_MS = 100
/** So is a single frame this slow. */
export const STALL_MS = 500

/** Whether these frame times (ms, in the order drawn) are over budget. */
export function overBudget (frames: readonly number[]): boolean {
  return frames.some((ms, i) => ms > STALL_MS || (ms > SLOW_PAIR_MS && frames[i - 1] > SLOW_PAIR_MS))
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
