/** Which computers draw WebGL without a graphics chip, and when the 3D view keeps still for an emergency stop. */

/** Renderer names that mean the processor draws the picture, not a graphics chip. */
const SOFTWARE_NAMES = /swiftshader|llvmpipe|softpipe|software|basic render/i

export function isSoftwareRenderer (name: string): boolean {
  return SOFTWARE_NAMES.test(name)
}

/** Who draws this context, in the browser's own words. */
export function rendererName (gl: WebGL2RenderingContext): string {
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '')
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
    // Refused only as slow, or no WebGL at all.
    if (!gl) return !!open()
    return isSoftwareRenderer(rendererName(gl))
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

/** The line under the Detail setting: what a computer without a graphics chip shows, whatever is chosen, else ''. */
export function detailNote (inSoftware: boolean): string {
  return inSoftware ? 'This computer has no graphics chip, so the 3D view is drawn more simply while you turn it. As soon as it stands still it is drawn in full.' : ''
}

/** Whether an emergency stop is being sent now (services/control/emergency-stop.ts stopState). */
export function stopUnderWay (state: { phase: string, trying: boolean }): boolean {
  return state.phase === 'sending' || (state.phase === 'failed' && state.trying)
}

/** How often a view that keeps still for a stop looks again. */
export const HOLD_MS = 100
