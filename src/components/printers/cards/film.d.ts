export interface Cell { left: number; top: number; width: number; height: number; unit: number; cx: number; cy: number; tablet: boolean; phone: boolean; copy?: { left: number, right: number, top: number, bottom: number }; ratio?: number }
export interface Travel { x: number; y: number; scale: number; copy: number; shift: number; form: 'solid' | 'sliced'; lift: number }
export interface Flight { from: number; to: number; p: number; form: 'solid' | 'sliced' }
export interface Pose { views: Array<Record<string, unknown>>; flight: Flight | null; emphasis: number[] }
export interface Film {
  /** Milliseconds: the journey, or card `solo`'s own scene. */
  duration (solo?: number): number
  pose (elapsed: number, solo?: number): Pose
  cell (rect: { left: number, top: number, width: number, height: number, copy?: Cell['copy'] }, device: number): Cell
  transfer (flight: Flight, cells: Cell[]): Travel
  paint (ctx: CanvasRenderingContext2D, card: number, cell: Cell, view: Pose['views'][number], travel: Travel | null, light: boolean): void
  prepare (ctx: CanvasRenderingContext2D, cells: Cell[]): void
  forget (): void
}
export function createFilm (atlas: CanvasImageSource, sprites: unknown, slicing: unknown, make?: (width: number, height: number) => HTMLCanvasElement): Film
