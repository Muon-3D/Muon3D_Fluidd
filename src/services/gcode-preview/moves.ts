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
