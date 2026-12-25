import type { M1Viewer } from './viewer'
import { modelSettings } from './device-settings'
import { modelDetail, modelGlass } from './render-options'
import { slowClears } from './slow-graphics'
import { newLook } from './look/choice'

/**
 * The live M1 between views. Building the model and its shaders takes a
 * second or more (several on a browser that has never drawn it), so it is
 * built once and kept: built ahead while the overview is still connecting
 * to its printer, and parked with its canvas when a view lets it go, for
 * the next view to take up at once. One is kept; its GPU memory is the one
 * WebGL context's.
 */

export interface Held {
  viewer: M1Viewer;
  canvas: HTMLCanvasElement;
  /** What it was built with (viewerKey); a change of that needs a new one. */
  key: string;
}

/** What a viewer is built with: the detail (the model, the pixels, the shadow), the glass, and whether High was asked for again. */
export function viewerKey (): string {
  return `${newLook() ? 'new/' : ''}${modelDetail(modelSettings.detail)}/${modelGlass(modelSettings.glass)}/${slowClears()}`
}

/** Whether this browser can draw WebGL at all, asked once. */
let webgl: boolean | null = null
export function canDrawWebgl (): boolean {
  if (webgl === null) {
    let gl: WebGLRenderingContext | WebGL2RenderingContext | null = null
    try {
      const c = document.createElement('canvas')
      gl = c.getContext('webgl2') || c.getContext('webgl')
      webgl = !!gl
    } catch {
      webgl = false
    } finally {
      // Given back at once: the browser keeps only a few contexts, and the 3D view's own must never be the one dropped.
      try { gl?.getExtension('WEBGL_lose_context')?.loseContext() } catch { /* nothing more to give back */ }
    }
  }
  return webgl
}

let viewerModule: Promise<{ createViewer: (canvas: HTMLCanvasElement) => M1Viewer }> | null = null
/** What draws the stage: today's viewer, or the new look when it is asked for (look/choice.ts). */
export const loadViewer = () => (viewerModule ??= newLook() ? loadLook() : import('./viewer'))

async function loadLook () {
  const url = await import('@/assets/m1/m1-look.bin?url')
  const model = fetch(url.default).then(r => {
    if (!r.ok || !r.body) throw new Error(`the model answered ${r.status}`)
    // The file is deflated; the browser unpacks it as it comes.
    return new Response(r.body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()
  })
  const { createLookViewer } = await import('./look/look-viewer')
  return { createViewer: (canvas: HTMLCanvasElement) => createLookViewer(canvas, model) }
}

let parked: Held | null = null
let building: Promise<void> | null = null

/** The canvas the live M1 draws on; made in code, so a view's scoped styles reach it by this class. */
export function newCanvas (): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.className = 'm1-live__canvas'
  return canvas
}

/** Builds the live M1 ahead and parks it, unless one is parked or building. */
export function prebuild (): Promise<void> {
  if (parked || !canDrawWebgl() || typeof IntersectionObserver === 'undefined') return Promise.resolve()
  building ??= loadViewer()
    .then(({ createViewer }) => {
      const canvas = newCanvas()
      const viewer = createViewer(canvas)
      viewer.setActive(false)
      park({ viewer, canvas, key: viewerKey() })
    })
    .catch(e => console.warn('[m1] the live M1 could not be built ahead; it is tried again when shown', e))
    .finally(() => {
      building = null
    })
  return building
}

/** Waits for a build under way, if there is one. */
export const built = (): Promise<void> => building ?? Promise.resolve()

/** Keeps a live M1 a view let go, for the next. */
export function park (held: Held) {
  held.viewer.setActive(false)
  held.viewer.onFrame = null
  held.canvas.remove()
  if (parked && parked !== held) parked.viewer.dispose()
  parked = held
}

/** Whether its graphics context is still there. The new look's canvas belongs to a worker, so its viewer knows. */
function drawable ({ viewer, canvas }: Held): boolean {
  if (viewer.alive) return viewer.alive()
  const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
  return !!gl && !gl.isContextLost()
}

/** The parked M1, unless the browser has taken its WebGL context back meanwhile. */
export function takeParked (): Held | null {
  const held = parked
  parked = null
  if (!held) return null
  if (held.key !== viewerKey() || !drawable(held)) {
    held.viewer.dispose()
    return null
  }
  return held
}
