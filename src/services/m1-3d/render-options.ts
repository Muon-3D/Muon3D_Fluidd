/** How much detail the printer's 3D model (Overview) draws with: Settings › G-code preview and 3D. */
export type ModelDetail = 'auto' | 'high' | 'low'
/** The glass on the model: with what shines in it (auto, real), or a plain pane. */
export type ModelGlass = 'auto' | 'real' | 'plain'

export const MODEL_DETAILS: ReadonlyArray<{ value: ModelDetail, label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 'high', label: 'High' },
  { value: 'low', label: 'Low' }
]

export const MODEL_GLASSES: ReadonlyArray<{ value: ModelGlass, label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 'real', label: 'Real' },
  { value: 'plain', label: 'Plain' }
]

export interface ModelRenderOptions {
  /** The canvas's pixels per CSS pixel. */
  pixelRatio: number;
  /** Turns, swells and the clips animate; off, they jump. */
  animate: boolean;
}

export interface ModelRenderInput {
  detail: ModelDetail | string | null | undefined;
  /** The setting: on, off, or null to follow the system's reduced-motion choice. */
  animations: boolean | null | undefined;
  reducedMotion: boolean;
  devicePixelRatio: number;
  /** The stage's width in CSS pixels. */
  width: number;
}

export function modelDetail (value: unknown): ModelDetail {
  return value === 'high' || value === 'low' ? value : 'auto'
}

export function modelGlass (value: unknown): ModelGlass {
  return value === 'real' || value === 'plain' ? value : 'auto'
}

/** Whether the model animates: the setting when set, else not under prefers-reduced-motion. */
export function modelAnimates (animations: boolean | null | undefined, reducedMotion: boolean): boolean {
  return typeof animations === 'boolean' ? animations : !reducedMotion
}

/**
 * What the live M1 is drawn with. Auto draws up to two pixels a pixel, and
 * fewer on a computer that can't keep up; High never fewer; Low one, with
 * simpler shadows (look/look-viewer.ts).
 */
export function modelRenderOptions (input: ModelRenderInput): ModelRenderOptions {
  const dpr = input.devicePixelRatio || 1
  return {
    pixelRatio: Math.min(dpr, modelDetail(input.detail) === 'low' ? 1 : input.width < 600 ? 1.5 : 2),
    animate: modelAnimates(input.animations, input.reducedMotion)
  }
}

/** The G-code preview's SVG: low draws for speed, else for precision (and for speed while panning). */
export function gcodeShapeRendering (detail: unknown, panning: boolean): 'optimizeSpeed' | 'geometricPrecision' {
  return panning || modelDetail(detail) === 'low' ? 'optimizeSpeed' : 'geometricPrecision'
}
