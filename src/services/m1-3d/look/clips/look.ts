import type { V3 } from '../rig'

/**
 * Everything a clip may change in the picture, on top of what is live (the axes, the print, the temperatures). It is plain
 * numbers, sent to whoever draws once a frame. The axes are not in it on purpose: where the head and the plate are comes
 * from the printer's reports, and no clip can move them. (Only a homing is drawn without a reported place: homing-glide.ts.)
 */
export type Part = 'base' | 'spine' | 'bed' | 'rail' | 'head' | 'knob' | 'belt' | 'connector' | 'button' | 'socket' | 'lever' | 'hose' | 'spool' | 'glass' | 'screen'

/** A light on one part, strongest along its outline as seen. Linear colour, 0 to 1; more than one clip may light a part. */
export interface Light { colour: V3, amount: number }
/** A ring on the underside of the glass, printer millimetres. `fill` 0 is a thin ring, 1 a disc. */
export interface Ring { x: number, y: number, size: number, colour: V3, amount: number, fill: number }
/**
 * Measured heights over the glass, in rows from the back left, stretched smoothly from (x0, y0) to (x1, y1): four bytes a cell,
 * the first how high (0 lowest, 128 in the middle, 255 highest), the last how much of it is seen. The colour is made of the
 * height for each point of the picture (glsl.ts heightsF), so that there is one gradient and no edge between cells.
 */
export interface Heights { across: number, deep: number, cells: Uint8Array, x0: number, y0: number, x1: number, y1: number, amount: number }

/** `amount` 0 to 1 of the way to it. `yaw`, `pitch`: the view to turn to; `at`, `closer`: what to come nearer to, and by how much; `keep`: points to ease back for. */
export interface Watch { amount: number, yaw?: number, pitch?: number, at?: V3, closer?: number, keep?: V3[] }

export interface Look {
  /** The glass: how far it is on its way off its dock (0 on, 1 lying beside the machine) and how much of it is seen. */
  plateOff: number;
  plateSeen: number;
  /** It is turned right over on that way, since something hangs from it. */
  plateOver: boolean;
  /** How much is seen of the print that hangs from it; and once it has let go, how long ago that was, ms (fall.ts). */
  partSeen: number;
  partFallen?: number;
  /** The spine with its rail and screw: 0 up, 1 folded forward onto the middle of the base; on the way it is lifted first (rig.ts spineAt). */
  spineFold: number;
  /** The toolhead is out of the spine's way at the side, and the plate's carriage at the top, 0 to 1 each. The one place where a clip moves them: README.md. */
  headAside: number;
  /** From there it has slid over, 0 to 1 lying against the folded spine. */
  headFlush: number;
  topAside: number;
  /** The lever at the back: 0 closed, 1 open. */
  leverOpen: number;
  /** The hose: 0 plugged in at both its ends, 1 lying beside the machine. */
  hoseOff: number;
  /** The tiny lamp in its connector on the toolhead, 0 or 1: on only while that is known to be plugged in. */
  plugged: number;
  /** The filament: how much there is of the strand from the spool to its hole, how far it has come up the hose, and of the end held in the spool's edge while none is loaded. The reel's turn, radians. */
  strand: number;
  /** How far in it is by its sensor's word alone, 0 to 1: what a change of spool in between comes back to. */
  loaded: number;
  /** Nobody can say whether there is any: the strand's way in grey dashes. */
  strandDoubt: boolean;
  /** How far the filament has come through the clear hose: 0 none in it, 1 up to the toolhead. */
  hoseFilled: number;
  tail: number;
  reel: number;
  spool: boolean;
  /** The spool on its way off its holder, 0 on it to 1 gone. */
  spoolOff: number;
  /** The filament's colour, and the one before it: `inkAt` is how far the new one has come from the reel to the nozzle, 0 to 1. */
  ink: V3;
  inkBefore: V3;
  inkAt: number;
  rings: Ring[];
  /** Rings that run out over the glass from above the nozzle, wherever that is; `size` as a ring's. */
  waves: Array<{ size: number, colour: V3, amount: number }>;
  /** The head is drawn so far from its place while the printer shakes it, mm to the right and to the front (resonance.ts). */
  shake: [number, number];
  heights: Heights | null;
  /** A light at the nozzle's tip, which goes where the toolhead goes: `spread` 0 to 1 is a ring running out from it. */
  tip: { colour: V3, amount: number, spread: number } | null;
  lights: Partial<Record<Part, Light>>;
  /** The nozzle's glow and the warm light in the glass's edge: from the temperatures, before any clip. */
  nozzle: number;
  edge: V3;
  /** How far the hot end's fan has turned, radians, behind the toolhead's grille. */
  headFan: number;
  /** The strips, pixel by pixel from the back, linear. */
  ledLeft: V3[];
  ledRight: V3[];
  /** The whole picture pale, 0 to 1: nothing in it is known any more. */
  pale: number;
  /** Where a clip asks the camera to look while something moves; the viewer heeds it only while nobody else holds the view. */
  watch: Watch | null;
  /** Nothing moves by itself: the axes and the print stay as they were drawn last, whatever is still reported. */
  hold: boolean;
}

/** The machine as it stands with everything fitted and nothing going on. */
export const plainLook = (): Look => ({
  plateOff: 0,
  plateSeen: 1,
  plateOver: false,
  partSeen: 1,
  spineFold: 0,
  headAside: 0,
  headFlush: 0,
  topAside: 0,
  leverOpen: 0,
  hoseOff: 0,
  plugged: 0,
  strand: 0,
  loaded: 0,
  strandDoubt: false,
  hoseFilled: 0,
  tail: 1,
  reel: 0,
  spool: true,
  spoolOff: 0,
  ink: [0.53, 0, 0.13],
  inkBefore: [0.53, 0, 0.13],
  inkAt: 1,
  rings: [],
  waves: [],
  shake: [0, 0],
  heights: null,
  tip: null,
  lights: {},
  nozzle: 0,
  edge: [0, 0, 0],
  headFan: 0,
  ledLeft: [],
  ledRight: [],
  pale: 0,
  watch: null,
  hold: false
})

/** Adds a light to a part, over what is there. */
export function light (look: Look, part: Part, colour: V3, amount: number): void {
  if (amount <= 0) return
  const there = look.lights[part]
  if (!there) {
    look.lights[part] = { colour, amount }
    return
  }
  const sum = there.amount + amount
  look.lights[part] = { colour: there.colour.map((v, i) => (v * there.amount + colour[i] * amount) / sum) as V3, amount: Math.min(1, sum) }
}

/** The colours the look uses, linear: the accent, warmth, and what needs a hand. */
export const TEAL: V3 = [0.30, 0.95, 0.90]
export const AMBER: V3 = [1, 0.42, 0.075]
export const RED: V3 = [1, 0.09, 0.05]
/** What nobody can say: never the colour of something known. */
export const GREY: V3 = [0.36, 0.44, 0.46]

/** The camera comes round to the side while the spool goes on or off: its way up into the clip and onto the wheel is behind the spine. */
export function besideSpool (look: Look, amount: number): void {
  const k = Math.min(1, Math.max(0, amount))
  if (k > 0) look.watch ??= { amount: k * k * (3 - 2 * k), yaw: -1.12, pitch: 0.24, keep: [[-80, 96, -250]] }
}
