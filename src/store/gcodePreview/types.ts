import type { MotionPath } from '@/services/m1-3d/motion'
import type { Toolpath } from '@/services/m1-3d/toolpath'
import type { AppFile } from '@/store/files/types'

export type LayerNr = number

export interface GcodePreviewState {
  moves: Move[];
  layers: Layer[],
  parts: Part[],
  file?: AppFile;
  /** The file's own melt limit, mm³/s, from the settings the slicer wrote into it (for Fast). */
  maxFlow: number | null;
  paths: PrintPaths | null;
  peakFlow: number | null;
  parserError: string;
  parserProgress: number;
  parserWorker: Worker | null;
  viewer: ViewerOptions;
}

export interface ViewerOptions {
  showCurrentLayer: boolean;
  showNextLayer: boolean;
  showPreviousLayer: boolean;
  showMoves: boolean;
  showExtrusions: boolean;
  showRetractions: boolean;
  showParts: boolean;
  followProgress: boolean;
}

export interface LinearMove {
  x?: number;
  y?: number;
  z?: number;
  e?: number;
  /** The feed rate this move runs at, mm/min: its own F, or the last one given. */
  f?: number;

  filePosition: number;
}

export interface ArcMove extends LinearMove {
  i?: number;
  j?: number;
  k?: number;
  r?: number;
  direction: Rotation;
}

export type Move = LinearMove | ArcMove;

export type Rotation = 'clockwise' | 'counter-clockwise'

export interface LayerPaths {
  moves: string;
  extrusions: string;
  retractions: Point[];
  extrusionStarts: Point[];
  toolhead: Point;
}

export interface Point {
  x: number;
  y: number;
}

export interface Point3D extends Point {
  z: number;
}

export type PositioningMode = 'relative' | 'absolute'

export interface Layer {
  move: number;
  z: number;
  filePosition: number;
}

export interface Part {
  polygon: Point[]
}

export interface MinMax {
  min: number;
  max: number;
}

export interface BBox {
  x: MinMax;
  y: MinMax;
}

export interface PrintPaths {
  print: Toolpath;
  motion: MotionPath | null;
}

export type ParseGcodeWorkerClientMessage =
  | { action: 'alive' }
  | { action: 'progress', filePosition: number }
  | { action: 'moves', data: Float64Array, start: number, total: number }
  | { action: 'layers', layers: Layer[] }
  | { action: 'outline', points: Point[], continuation: boolean }
  | { action: 'result', paths: PrintPaths, peakFlow: number | null, maxFlow: number | null }
  | { action: 'part', print: Toolpath }
  | { action: 'error' }

export type ParseGcodeWorkerServerMessage =
  | { action: 'parse', gcode: ArrayBuffer, diameter: number }
  | { action: 'part', gcode: ArrayBuffer }
  | { action: 'next' }
