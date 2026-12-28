import type { M1Viewer } from './m1-viewer'
import { modelSettings } from './device-settings'
import { modelDetail, modelGlass } from './render-options'
import { workerDraws } from './look/choice'

/**
 * The live M1 between views. Building it takes a second or so (more on a
 * computer without a graphics chip), so it is built once and kept: built
 * ahead while the overview is still connecting to its printer, and parked
 * with its canvas when a view lets it go, for the next view to take up at
 * once. One is kept; its GPU memory is the one WebGL context's.
 */

export interface Held {
  viewer: M1Viewer;
  canvas: HTMLCanvasElement;
  /** What it was built with (viewerKey); a change of that needs a new one. */
  key: string;
}

/** What a viewer is built with: the detail and the glass. */
export function viewerKey (): string {
  return `${modelDetail(modelSettings.detail)}/${modelGlass(modelSettings.glass)}`
}

/** Whether this browser can draw WebGL at all, asked once. */
let webgl: boolean | null = null
export function canDrawWebgl (): boolean {
  // Its worker finds out, and says so if not (M1Viewer.onGone). Asking here would hold the page for it.
  if (workerDraws()) return true
  if (webgl === null) {
    let gl: WebGL2RenderingContext | null = null
    try {
      gl = document.createElement('canvas').getContext('webgl2')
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
/** What builds the live M1. Code that did not come is not kept as missing: the next view asks again. */
export function loadViewer () {
  if (!viewerModule) {
    const asked = viewerModule = load()
    asked.catch(() => { if (viewerModule === asked) viewerModule = null })
  }
  return viewerModule
}

async function load () {
  // The model is on its way while the code loads.
  const [{ loadModel }, viewer] = [await import('./look/model'), import('./look/look-viewer')]
  loadModel().catch(() => { /* asked again, and said, when a view is made */ })
  const { createLookViewer } = await viewer
  return { createViewer: (canvas: HTMLCanvasElement) => createLookViewer(canvas, loadModel()) }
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

/** The parked M1, unless it can draw no more or was built with other settings. */
export function takeParked (): Held | null {
  const held = parked
  parked = null
  if (!held) return null
  if (held.key !== viewerKey() || !held.viewer.alive()) {
    held.viewer.dispose()
    return null
  }
  return held
}
